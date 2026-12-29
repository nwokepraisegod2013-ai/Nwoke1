"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { FileText, MessageSquare, RefreshCw, Send } from "lucide-react";

type Comment = { id: string; content: string; createdAt: string; author: { id: string; name: string | null; email: string | null } };
type History = { id: string; action: string; createdAt: string; actor: { name: string | null; email: string | null } | null; before: unknown; after: unknown };
type Attachment = { id: string; fileName: string; contentType: string; size: number; createdAt: string };

export default function TransactionActivity({ transactionId }: { transactionId: string }) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [history, setHistory] = useState<History[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [activityResponse, attachmentResponse] = await Promise.all([
        fetch(`/api/finance/transactions/${transactionId}/comments`, { cache: "no-store" }),
        fetch(`/api/finance/transactions/${transactionId}/attachments`, { cache: "no-store" }),
      ]);
      const [activity, receiptData] = await Promise.all([activityResponse.json(), attachmentResponse.json()]);
      if (!activityResponse.ok || !attachmentResponse.ok) throw new Error(activity.error || receiptData.error || "Unable to load transaction activity.");
      setComments(activity.comments || []); setHistory(activity.history || []); setAttachments(receiptData.attachments || []); setError("");
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to load transaction activity."); }
    finally { setLoading(false); }
  }, [transactionId]);
  useEffect(() => { void load(); }, [load]);
  async function addComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!content.trim()) return;
    setSaving(true); setError("");
    try {
      const response = await fetch(`/api/finance/transactions/${transactionId}/comments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Unable to add comment.");
      setContent(""); await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to add comment."); }
    finally { setSaving(false); }
  }
  return <section className="finance-section" aria-label="Transaction activity">
    <div className="finance-section-heading"><div><h2>Comments and history</h2><p>Discussion and recorded changes to this financial record.</p></div><button type="button" className="finance-secondary-button" onClick={() => void load()} disabled={loading}><RefreshCw size={15}/> Refresh</button></div>
    {error && <div className="finance-error" role="alert">{error}</div>}
    {loading ? <div className="finance-loading"><RefreshCw size={18} className="finance-spin"/> Loading activity...</div> : <div className="finance-form-grid">
      <div className="finance-form-card"><h3><MessageSquare size={16}/> Comments</h3>{comments.length ? comments.map((comment) => <article key={comment.id} className="finance-activity-item"><strong>{comment.author.name || comment.author.email || "Workspace member"}</strong><time>{new Date(comment.createdAt).toLocaleString("en-NG")}</time><p>{comment.content}</p></article>) : <p className="muted">No comments yet.</p>}<form onSubmit={addComment}><label className="finance-form-field"><span>Add a comment</span><textarea maxLength={5000} required value={content} onChange={(event) => setContent(event.target.value)} /></label><button className="finance-primary-button" disabled={saving || !content.trim()}><Send size={15}/>{saving ? "Posting..." : "Post comment"}</button></form></div>
      <div className="finance-form-card"><h3>Receipts</h3>{attachments.length ? attachments.map((file) => <p key={file.id}><a href={`/api/finance/transactions/${transactionId}/attachments/${file.id}`}><FileText size={15}/> {file.fileName}</a> <small>({Math.ceil(file.size / 1024)} KB)</small></p>) : <p className="muted">No receipt files uploaded.</p>}<h3>Change history</h3>{history.length ? history.map((entry) => <article key={entry.id} className="finance-activity-item"><strong>{entry.action}</strong><span>{entry.actor?.name || entry.actor?.email || "User"}</span><time>{new Date(entry.createdAt).toLocaleString("en-NG")}</time>{Boolean(entry.before) && <small>Before: {JSON.stringify(entry.before)}</small>}{Boolean(entry.after) && <small>After: {JSON.stringify(entry.after)}</small>}</article>) : <p className="muted">No changes recorded.</p>}</div>
    </div>}
  </section>;
}
