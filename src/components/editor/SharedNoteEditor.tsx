"use client";

import { useEffect, useRef, useState } from "react";
import { useLiveblocksExtension } from "@liveblocks/react-tiptap";
import { useStatus } from "@liveblocks/react";
import type { Extension } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { getNoteEditorExtensions } from "@/lib/note-editor-extensions";
import LiveblocksRoom from "@/components/editor/LiveblocksRoom";
import {
  Bold,
  Heading1,
  Heading2,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  LoaderCircle,
  Quote,
  Redo,
  Save,
  Undo,
  Underline as UnderlineIcon,
} from "lucide-react";

type SharedNoteData = {
  title: string;
  content: Record<string, unknown>;
  plainText: string;
};

export default function SharedNoteEditor({
  noteId,
  token,
  initialNote,
}: {
  noteId: string;
  token: string;
  initialNote: SharedNoteData;
}) {
  const [collaborationChecked, setCollaborationChecked] = useState(false);
  const [collaborationEnabled, setCollaborationEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/liveblocks/status", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => { if (active) setCollaborationEnabled(data.enabled === true); })
      .catch(() => { if (active) setCollaborationEnabled(false); })
      .finally(() => { if (active) setCollaborationChecked(true); });
    return () => { active = false; };
  }, []);

  if (!collaborationChecked) return <div className="shared-document-card">Preparing shared editor...</div>;
  if (!collaborationEnabled) return <SharedNoteEditorContent token={token} initialNote={initialNote} />;
  return <LiveblocksRoom noteId={noteId} context="share" shareToken={token}><CollaborativeSharedNoteEditorContent token={token} initialNote={initialNote} /></LiveblocksRoom>;
}

function CollaborativeSharedNoteEditorContent({ token, initialNote }: { token: string; initialNote: SharedNoteData }) {
  const collaborationExtension = useLiveblocksExtension({ initialContent: initialNote.content });
  const status = useStatus();
  return <SharedNoteEditorContent token={token} initialNote={initialNote} collaborationExtension={collaborationExtension} collaborationStatus={String(status)} />;
}

function SharedNoteEditorContent({
  token,
  initialNote,
  collaborationExtension,
  collaborationStatus,
}: {
  token: string;
  initialNote: SharedNoteData;
  collaborationExtension?: Extension;
  collaborationStatus?: string;
}) {
  const collaborative = Boolean(collaborationExtension);
  const [title, setTitle] = useState(initialNote.title);
  const [saveState, setSaveState] = useState("All changes saved");
  const [revision, setRevision] = useState(0);
  const revisionRef = useRef(0);
  const dirtyRef = useRef(false);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [...getNoteEditorExtensions({ collaboration: collaborative }), ...(collaborationExtension ? [collaborationExtension] : [])],
    ...(collaborative ? {} : { content: initialNote.content }),
    editorProps: {
      attributes: {
        class: "tiptap shared-editor-content",
      },
    },
    onUpdate: () => {
      if (collaborative) return;
      dirtyRef.current = true;
      revisionRef.current += 1;
      setRevision(revisionRef.current);
      setSaveState("Unsaved changes");
    },
  });

  const markTitleChanged = (value: string) => {
    setTitle(value);
    dirtyRef.current = true;
    revisionRef.current += 1;
    setRevision(revisionRef.current);
    setSaveState("Unsaved changes");
  };

  useEffect(() => {
    if (!editor || !dirtyRef.current) return;

    const revisionToSave = revision;
    const titleToSave = title;
    const contentToSave = editor.getJSON();
    const plainTextToSave = editor.getText();

    const timeout = window.setTimeout(() => {
      setSaveState("Saving...");

      const saveTask = saveQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          const response = await fetch(`/api/share/${token}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(collaborative
              ? { title: titleToSave.trim() || "Untitled note" }
              : {
                  title: titleToSave.trim() || "Untitled note",
                  content: contentToSave,
                  plainText: plainTextToSave,
                }),
          });

          const data = await response.json().catch(() => ({}));

          if (!response.ok) {
            throw new Error(
              typeof data.error === "string"
                ? data.error
                : "Could not save shared changes."
            );
          }

          if (revisionRef.current === revisionToSave) {
            dirtyRef.current = false;
            setSaveState("All changes saved");
          }
        })
        .catch((error: unknown) => {
          if (revisionRef.current === revisionToSave) {
            setSaveState(
              error instanceof Error
                ? error.message
                : "Save failed. Please make another change to retry."
            );
          }
        });

      saveQueueRef.current = saveTask;
    }, 850);

    return () => window.clearTimeout(timeout);
  }, [editor, revision, title, token, collaborative]);

  const toolbar = [
    {
      label: "Heading 1",
      icon: <Heading1 size={16} />,
      action: () => editor?.chain().focus().toggleHeading({ level: 1 }).run(),
    },
    {
      label: "Heading 2",
      icon: <Heading2 size={16} />,
      action: () => editor?.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      label: "Bold",
      icon: <Bold size={16} />,
      action: () => editor?.chain().focus().toggleBold().run(),
    },
    {
      label: "Italic",
      icon: <Italic size={16} />,
      action: () => editor?.chain().focus().toggleItalic().run(),
    },
    {
      label: "Underline",
      icon: <UnderlineIcon size={16} />,
      action: () => editor?.chain().focus().toggleUnderline().run(),
    },
    {
      label: "Bullet list",
      icon: <List size={16} />,
      action: () => editor?.chain().focus().toggleBulletList().run(),
    },
    {
      label: "Numbered list",
      icon: <ListOrdered size={16} />,
      action: () => editor?.chain().focus().toggleOrderedList().run(),
    },
    {
      label: "Quote",
      icon: <Quote size={16} />,
      action: () => editor?.chain().focus().toggleBlockquote().run(),
    },
  ];

  return (
    <article className="shared-document-card">
      <div className="shared-editor-heading">
        <div>
          <span className="shared-permission-pill">EDIT ACCESS</span>
          <p>Changes are saved automatically.</p>
        </div>

        <div className="shared-save-state" role="status" aria-live="polite">
          {collaborative ? (
            <span>Live sync: {collaborationStatus || "connecting"} · {saveState}</span>
          ) : saveState === "Saving..." ? (
            <LoaderCircle className="spin" size={14} />
          ) : (
            <Save size={14} />
          )}
          <span>{saveState}</span>
        </div>
      </div>

      <input
        className="shared-note-title"
        value={title}
        onChange={(event) => markTitleChanged(event.target.value)}
        aria-label="Shared note title"
        maxLength={180}
      />

      <div className="format-toolbar shared-format-toolbar">
        {toolbar.map((item) => (
          <button
            key={item.label}
            type="button"
            title={item.label}
            aria-label={item.label}
            onClick={item.action}
          >
            {item.icon}
          </button>
        ))}

        <span className="toolbar-divider" />

        <button
          type="button"
          title="Highlight"
          aria-label="Highlight"
          onClick={() => editor?.chain().focus().toggleHighlight().run()}
        >
          <Highlighter size={16} />
        </button>

        <button
          type="button"
          title="Undo"
          aria-label="Undo"
          onClick={() => editor?.chain().focus().undo().run()}
        >
          <Undo size={16} />
        </button>

        <button
          type="button"
          title="Redo"
          aria-label="Redo"
          onClick={() => editor?.chain().focus().redo().run()}
        >
          <Redo size={16} />
        </button>
      </div>

      <EditorContent editor={editor} />

      <div className="shared-editor-footer">
        <span>{editor?.getText().length ?? 0} characters</span>
        <span>
          {editor?.getText().trim()
            ? editor.getText().trim().split(/\s+/).length
            : 0} words
        </span>
        <span>Shared document</span>
      </div>
    </article>
  );
}
