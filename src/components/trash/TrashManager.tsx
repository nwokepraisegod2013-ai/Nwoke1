"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Trash2,
  RotateCcw,
  FileText,
  LoaderCircle,
  AlertTriangle,
} from "lucide-react";
import type { PaginationMetadata } from "@/lib/pagination";

type TrashNote = {
  id: string;
  title: string;
  plainText: string;
  updatedAt: string;
  createdAt: string;
  isFavorite: boolean;
  folder: { name: string } | null;
};

export default function TrashManager() {
  const [notes, setNotes] = useState<TrashNote[]>([]);
  const [pagination, setPagination] = useState<PaginationMetadata | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [emptying, setEmptying] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadTrash = useCallback(async (requestedPage: number) => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `/api/trash?page=${requestedPage}&pageSize=20`,
        { cache: "no-store" }
      );
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to load Trash.");
      }

      setNotes(data.notes ?? []);
      setPagination(data.pagination ?? null);

      if (data.pagination?.page && data.pagination.page !== requestedPage) {
        setPage(data.pagination.page);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load Trash.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTrash(page);
  }, [loadTrash, page]);

  async function restoreNote(note: TrashNote) {
    setBusyId(note.id);
    setError("");
    setMessage("");

    try {
      const response = await fetch(`/api/trash/${note.id}`, {
        method: "PATCH",
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to restore note.");
      }

      await loadTrash(page);
      setMessage(`"${note.title}" was restored successfully.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to restore note.");
    } finally {
      setBusyId(null);
    }
  }

  async function permanentlyDelete(note: TrashNote) {
    const confirmed = window.confirm(
      `Permanently delete "${note.title}"? This cannot be undone.`
    );

    if (!confirmed) return;

    setBusyId(note.id);
    setError("");
    setMessage("");

    try {
      const response = await fetch(`/api/trash/${note.id}`, {
        method: "DELETE",
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to permanently delete note.");
      }

      await loadTrash(page);
      setMessage(`"${note.title}" was permanently deleted.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to permanently delete note."
      );
    } finally {
      setBusyId(null);
    }
  }

  async function emptyTrash() {
    const totalItems = pagination?.totalItems ?? 0;

    if (totalItems === 0) return;

    const confirmed = window.confirm(
      `Permanently delete all ${totalItems} notes in Trash? This cannot be undone.`
    );

    if (!confirmed) return;

    setEmptying(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/trash", {
        method: "DELETE",
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to empty Trash.");
      }

      setPage(1);
      await loadTrash(1);
      setMessage(`${data.deletedCount} notes permanently deleted.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to empty Trash.");
    } finally {
      setEmptying(false);
    }
  }

  function formatDate(value: string) {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  }

  const totalItems = pagination?.totalItems ?? 0;
  const pageSize = pagination?.pageSize ?? 20;
  const currentPage = pagination?.page ?? page;
  const firstItem = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const lastItem = Math.min(currentPage * pageSize, totalItems);

  return (
    <div className="page-wrap">
      <header className="page-header">
        <div>
          <div className="eyebrow">RECENTLY DELETED</div>
          <h1>Trash</h1>
          <p className="muted">
            Restore notes or permanently remove the ones you no longer need.
          </p>
          {pagination && totalItems > 0 && (
            <p className="muted">
              Showing {firstItem}–{lastItem} of {totalItems} deleted notes
            </p>
          )}
        </div>

        <button
          className="button danger-button"
          type="button"
          onClick={() => void emptyTrash()}
          disabled={totalItems === 0 || emptying || loading}
        >
          {emptying ? (
            <LoaderCircle className="spin" size={16} />
          ) : (
            <Trash2 size={16} />
          )}
          Empty Trash
        </button>
      </header>

      {error && (
        <div className="trash-message trash-error" role="alert">
          <AlertTriangle size={17} />
          {error}
        </div>
      )}

      {message && (
        <p className="trash-message trash-success" role="status">
          {message}
        </p>
      )}

      {loading ? (
        <div className="empty-state">
          <LoaderCircle className="spin" size={25} />
          <p>Loading deleted notes...</p>
        </div>
      ) : notes.length === 0 ? (
        <div className="empty-state">
          <Trash2 size={34} />
          <h2>Your Trash is empty</h2>
          <p>Notes you delete will appear here. You can restore them later.</p>
        </div>
      ) : (
        <>
          <div className="trash-list">
            {notes.map((note) => {
              const busy = busyId === note.id || emptying;

              return (
                <article className="trash-item" key={note.id}>
                  <div className="trash-item-icon">
                    <FileText size={21} />
                  </div>

                  <div className="trash-item-content">
                    <h3>{note.title || "Untitled note"}</h3>
                    <p>
                      {note.plainText.slice(0, 180) ||
                        "No text preview available."}
                    </p>
                    <div className="trash-item-meta">
                      <span>Deleted: {formatDate(note.updatedAt)}</span>
                      {note.folder && <span>Folder: {note.folder.name}</span>}
                    </div>
                  </div>

                  <div className="trash-item-actions">
                    <button
                      className="button secondary-button"
                      type="button"
                      onClick={() => void restoreNote(note)}
                      disabled={busy}
                    >
                      {busy ? (
                        <LoaderCircle className="spin" size={15} />
                      ) : (
                        <RotateCcw size={15} />
                      )}
                      Restore
                    </button>

                    <button
                      className="button danger-button"
                      type="button"
                      onClick={() => void permanentlyDelete(note)}
                      disabled={busy}
                    >
                      <Trash2 size={15} />
                      Delete forever
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 py-5">
              <p className="text-sm text-slate-500">
                Page {pagination.page} of {pagination.totalPages}
              </p>

              <div className="flex items-center gap-2">
                <button
                  className="button secondary-button"
                  type="button"
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={!pagination.hasPreviousPage || loading || emptying}
                >
                  Previous
                </button>

                <button
                  className="button secondary-button"
                  type="button"
                  onClick={() =>
                    setPage((current) =>
                      Math.min(pagination.totalPages, current + 1)
                    )
                  }
                  disabled={!pagination.hasNextPage || loading || emptying}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
