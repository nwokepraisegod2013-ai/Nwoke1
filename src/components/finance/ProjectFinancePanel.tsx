"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, ArrowDownRight, Plus, RefreshCw } from "lucide-react";

type Report = {
  project: { id: string; name: string; workspaceId: string };
  financials: { currency: string; income: string; expenses: string; net: string }[];
  progress: { tasks: number; completedTasks: number; taskPercent: number; milestones: number; completedMilestones: number; milestonePercent: number };
  transactionCount: number;
  canManageFinance: boolean;
  transactions: { id: string; type: "INCOME" | "EXPENSE"; amount: string; currency: string; description: string; occurredAt: string; category: { name: string } | null }[];
};

export default function ProjectFinancePanel({ projectId }: { projectId: string }) {
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/business/projects/${projectId}/finance`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load project report.");
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load project report.");
    } finally { setLoading(false); }
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);
  const money = (amount: string, currency: string) => {
    try { return new Intl.NumberFormat("en-NG", { style: "currency", currency }).format(Number(amount)); }
    catch { return `${currency} ${amount}`; }
  };
  const transactionUrl = report ? `/workspace/finance/transactions/new?workspaceId=${encodeURIComponent(report.project.workspaceId)}&projectId=${encodeURIComponent(projectId)}` : "#";
  return <main className="finance-page">
    <header className="finance-header"><div><div className="finance-eyebrow">PROJECT PERFORMANCE</div><h1>{report?.project.name || "Project finance"}</h1><p>Cash-basis income, costs, net movement and delivery progress.</p></div><div className="finance-header-actions"><button className="finance-secondary-button" type="button" onClick={() => void load()} disabled={loading}><RefreshCw size={16}/> Refresh</button><Link className="finance-secondary-button" href="/workspace/business"><ArrowLeft size={16}/> Business hub</Link></div></header>
    {error && <div className="finance-error" role="alert">{error}</div>}
    {loading ? <div className="finance-loading"><RefreshCw size={20} className="finance-spin"/> Loading project report...</div> : report && <>
      <div className="finance-metric-grid"><article className="finance-metric-card"><span>Task progress</span><strong>{report.progress.taskPercent}%</strong><small>{report.progress.completedTasks} of {report.progress.tasks} tasks complete</small></article><article className="finance-metric-card"><span>Milestones complete</span><strong>{report.progress.milestonePercent}%</strong><small>{report.progress.completedMilestones} of {report.progress.milestones} milestones</small></article><article className="finance-metric-card"><span>Financial records</span><strong>{report.transactionCount}</strong><small>Project income and expenses</small></article></div>
      <section className="finance-section"><div className="finance-section-heading"><div><h2>Project financial performance</h2><p>Totals remain separated by currency. Net is income less expenses.</p></div>{report.canManageFinance && <Link className="finance-primary-button" href={transactionUrl}><Plus size={16}/> Record project transaction</Link>}</div>{report.financials.length ? <div className="finance-table-wrap"><table className="finance-table"><thead><tr><th>Currency</th><th>Income</th><th>Expenses</th><th>Net</th></tr></thead><tbody>{report.financials.map((row) => <tr key={row.currency}><td>{row.currency}</td><td>{money(row.income, row.currency)}</td><td>{money(row.expenses, row.currency)}</td><td>{money(row.net, row.currency)}</td></tr>)}</tbody></table></div> : <div className="finance-empty"><h2>No project financial records yet</h2><p>{report.canManageFinance ? "Record a transaction and assign it to this project to start its report." : "No financial records have been assigned to this project."}</p></div>}</section>
      <section className="finance-section"><div className="finance-section-heading"><div><h2>Project transactions</h2><p>Latest 50 records</p></div></div>{report.transactions.length ? <div className="finance-table-wrap"><table className="finance-table"><thead><tr><th>Description</th><th>Category</th><th>Date</th><th>Amount</th></tr></thead><tbody>{report.transactions.map((item) => <tr key={item.id}><td>{item.type === "INCOME" ? <ArrowDownRight size={15}/> : <ArrowUpRight size={15}/>} {item.description}</td><td>{item.category?.name || "Uncategorised"}</td><td>{new Date(item.occurredAt).toLocaleDateString("en-NG")}</td><td>{item.type === "EXPENSE" ? "−" : "+"}{money(item.amount, item.currency)}</td></tr>)}</tbody></table></div> : <div className="finance-empty"><p>No transactions assigned to this project.</p></div>}</section>
    </>}
  </main>;
}
