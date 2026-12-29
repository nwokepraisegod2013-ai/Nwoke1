"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Check, FileUp, LoaderCircle, Sparkles, X } from "lucide-react";

type Kind = "INCOME" | "EXPENSE" | "TRANSFER" | "OTHER";
type Account = { id: string; name: string; currency: string };
type Category = { id: string; name: string; type: "INCOME" | "EXPENSE" };
type Project = { id: string; name: string; workspaceId: string };
type PreviewRow = {
  id: string;
  kind: Kind;
  amount: string;
  currency: string;
  occurredAt: string;
  description: string;
  reference: string | null;
  fingerprint: string;
  duplicate: boolean;
  selected: boolean;
  accountId: string;
  categoryId: string;
};

type Props = {
  workspaceId: string;
  accounts: Account[];
  categories: Category[];
  onClose: () => void;
  onImported: () => void;
};

function responseError(result: unknown, fallback: string) {
  if (result && typeof result === "object" && "error" in result && typeof result.error === "string") {
    return result.error;
  }
  return fallback;
}

export default function StatementImporter({
  workspaceId,
  accounts,
  categories,
  onClose,
  onImported,
}: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [fileName, setFileName] = useState("");
  const [projectId, setProjectId] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectCursor, setProjectCursor] = useState<string | null>(null);
  const [hasMoreProjects, setHasMoreProjects] = useState(false);
  const [loadingMoreProjects, setLoadingMoreProjects] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!workspaceId) return;
    let active = true;
    fetch(`/api/business/projects?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(responseError(result, "Unable to load projects."));
        return result;
      })
      .then((result) => {
        if (!active) return;
        setProjects((result.projects || [])
          .map((item: Project) => ({ id: item.id, name: item.name, workspaceId: item.workspaceId })));
        setProjectCursor(result.pagination?.nextCursor ?? null);
        setHasMoreProjects(Boolean(result.pagination?.hasMore));
      })
      .catch(() => {
        if (active) setProjects([]);
      });
    return () => { active = false; };
  }, [workspaceId]);

  const selectedCount = useMemo(() => rows.filter((row) => row.selected).length, [rows]);
  const nonImportableCount = useMemo(() => rows.filter((row) => row.kind === "TRANSFER" || row.kind === "OTHER").length, [rows]);

  async function loadMoreProjects() {
    if (!projectCursor || loadingMoreProjects) return;
    setLoadingMoreProjects(true);
    try {
      const params = new URLSearchParams({ workspaceId, cursor: projectCursor });
      const response = await fetch(`/api/business/projects?${params.toString()}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(responseError(result, "Unable to load more projects."));
      setProjects((current) => [...current, ...(result.projects || [])]);
      setProjectCursor(result.pagination?.nextCursor ?? null);
      setHasMoreProjects(Boolean(result.pagination?.hasMore));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load more projects.");
    } finally {
      setLoadingMoreProjects(false);
    }
  }

  async function analyze() {
    if (!file) {
      setError("Choose a bank statement first.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const body = new FormData();
      body.set("file", file);
      if (workspaceId) body.set("workspaceId", workspaceId);
      const response = await fetch("/api/finance/import", { method: "POST", body });
      const result = await response.json();
      if (!response.ok) throw new Error(responseError(result, "Unable to read this statement."));
      setRows((result.transactions || []).map((row: Omit<PreviewRow, "selected" | "accountId" | "categoryId">) => ({
        ...row,
        selected: (row.kind === "INCOME" || row.kind === "EXPENSE") && !row.duplicate,
        accountId: "",
        categoryId: "",
      })));
      setFileName(result.fileName || file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to read this statement.");
    } finally {
      setBusy(false);
    }
  }

  function updateRow(id: string, patch: Partial<PreviewRow>) {
    setRows((current) => current.map((row) => {
      if (row.id !== id) return row;
      const next = { ...row, ...patch };
      if (patch.kind && patch.kind !== row.kind && patch.kind !== "INCOME" && patch.kind !== "EXPENSE") {
        next.selected = false;
        next.categoryId = "";
      } else if (patch.kind && patch.kind !== row.kind && (patch.kind === "INCOME" || patch.kind === "EXPENSE")) {
        next.categoryId = "";
        next.selected = !next.duplicate;
      }
      return next;
    }));
  }

  async function importSelected() {
    const selected = rows.filter((row) => row.selected);
    if (!selected.length) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/finance/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId: workspaceId || null,
          transactions: selected.map((row) => ({
            type: row.kind,
            amount: row.amount,
            currency: row.currency,
            occurredAt: row.occurredAt,
            description: row.description,
            reference: row.reference,
            fingerprint: row.fingerprint,
            accountId: row.accountId || null,
            categoryId: row.categoryId || null,
            projectId: projectId || null,
          })),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(responseError(result, "Unable to import transactions."));
      setNotice(`${result.created} transaction${result.created === 1 ? "" : "s"} imported${result.duplicates ? ` · ${result.duplicates} duplicate${result.duplicates === 1 ? "" : "s"} skipped` : ""}.`);
      onImported();
      setRows([]);
      setFile(null);
      setFileName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to import transactions.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="finance-import-panel" aria-labelledby="finance-import-title">
      <div className="finance-import-heading">
        <div className="finance-import-title-wrap">
          <span className="finance-import-icon"><Sparkles size={17} /></span>
          <div>
            <h2 id="finance-import-title">Import bank transactions</h2>
            <p>AI reads a statement, then you review every row before it reaches Finance.</p>
          </div>
        </div>
        <button className="finance-icon-button" type="button" onClick={onClose} aria-label="Close statement import"><X size={18} /></button>
      </div>

      {rows.length === 0 ? (
        <div className="finance-import-upload">
          <label className="finance-import-file">
            <FileUp size={20} />
            <span>{file ? file.name : "Choose a PDF, CSV, or TSV bank statement"}</span>
            <input
              type="file"
              accept=".pdf,.csv,.tsv,application/pdf,text/csv,text/tab-separated-values"
              onChange={(event) => {
                setFile(event.target.files?.[0] || null);
                setError("");
                setNotice("");
              }}
              disabled={busy}
            />
          </label>
          <p className="finance-import-privacy">Up to 8 MB. Your statement is sent to Gemini for extraction and is not stored by Nwoke. Review the extracted transactions before importing.</p>
          {error && <div className="finance-error" role="alert"><AlertCircle size={16} /> {error}</div>}
          {notice && <div className="finance-success" role="status"><Check size={16} /> {notice}</div>}
          <button className="finance-primary-button" type="button" onClick={() => void analyze()} disabled={!file || busy}>
            {busy ? <LoaderCircle size={16} className="finance-spin" /> : <Sparkles size={16} />}
            {busy ? "Reading statement…" : "Extract transactions"}
          </button>
        </div>
      ) : (
        <>
          <div className="finance-import-summary">
            <div><strong>{fileName}</strong><span>{rows.length} rows found · {selectedCount} ready to import</span></div>
            {projects.length > 0 && <label className="finance-import-project"><span>Project for imported rows</span><select value={projectId} onChange={(event) => setProjectId(event.target.value)}><option value="">No project</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>}
            {hasMoreProjects && <button className="finance-secondary-button" type="button" onClick={() => void loadMoreProjects()} disabled={loadingMoreProjects}>{loadingMoreProjects ? "Loading projects…" : "Load more projects"}</button>}
          </div>
          {nonImportableCount > 0 && <div className="finance-import-warning"><AlertCircle size={16} /><span>{nonImportableCount} transfer or unclear row(s) need a type decision. Finance records income and expenses; transfers between your own accounts should not be counted as profit or loss.</span></div>}
          {error && <div className="finance-error" role="alert"><AlertCircle size={16} /> {error}</div>}
          {notice && <div className="finance-success" role="status"><Check size={16} /> {notice}</div>}
          <div className="finance-import-table-wrap">
            <table className="finance-import-table">
              <thead><tr><th>Import</th><th>Date</th><th>Type</th><th>Description</th><th>Account</th><th>Category</th><th className="align-right">Amount</th></tr></thead>
              <tbody>
                {rows.map((row) => {
                  const isImportable = row.kind === "INCOME" || row.kind === "EXPENSE";
                  const rowCategories = categories.filter((category) => category.type === row.kind);
                  const rowAccounts = accounts.filter((account) => account.currency === row.currency);
                  return (
                    <tr key={row.id} className={row.duplicate ? "is-duplicate" : ""}>
                      <td><input type="checkbox" checked={row.selected} disabled={row.duplicate || !isImportable} onChange={(event) => updateRow(row.id, { selected: event.target.checked })} aria-label={`Import ${row.description}`} />{row.duplicate && <small className="finance-import-duplicate">Already imported</small>}</td>
                      <td><input type="date" value={row.occurredAt} onChange={(event) => updateRow(row.id, { occurredAt: event.target.value })} /></td>
                      <td><select value={row.kind} onChange={(event) => updateRow(row.id, { kind: event.target.value as Kind })}><option value="INCOME">Income</option><option value="EXPENSE">Expense</option><option value="TRANSFER">Transfer · skip</option><option value="OTHER">Needs review · skip</option></select></td>
                      <td><input className="finance-import-description" value={row.description} maxLength={300} onChange={(event) => updateRow(row.id, { description: event.target.value })} aria-label="Transaction description" /></td>
                      <td><select value={row.accountId} onChange={(event) => updateRow(row.id, { accountId: event.target.value })}><option value="">No account</option>{rowAccounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}</select></td>
                      <td><select value={row.categoryId} onChange={(event) => updateRow(row.id, { categoryId: event.target.value })} disabled={!isImportable}><option value="">No category</option>{rowCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></td>
                      <td className="align-right"><label className="finance-import-amount"><input value={row.amount} inputMode="decimal" onChange={(event) => updateRow(row.id, { amount: event.target.value })} aria-label="Transaction amount" /><input className="finance-import-currency" value={row.currency} maxLength={3} onChange={(event) => updateRow(row.id, { currency: event.target.value.toUpperCase() })} aria-label="Transaction currency" /></label></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="finance-import-footer">
            <span>Rows marked “Already imported” are locked out to prevent duplicates.</span>
            <div>
              <button className="finance-secondary-button" type="button" onClick={() => { setRows([]); setFile(null); setFileName(""); setError(""); setNotice(""); }} disabled={busy}>Choose another file</button>
              <button className="finance-primary-button" type="button" onClick={() => void importSelected()} disabled={busy || selectedCount === 0}>
                {busy ? <LoaderCircle size={16} className="finance-spin" /> : <Check size={16} />}
                {busy ? "Importing…" : `Import ${selectedCount} transaction${selectedCount === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

