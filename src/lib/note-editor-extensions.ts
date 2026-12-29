import type { Extensions } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import Highlight from "@tiptap/extension-highlight";
import Placeholder from "@tiptap/extension-placeholder";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";

export interface NoteEditorExtensionOptions {
  collaboration?: boolean;
}

export function getNoteEditorExtensions(
  options: NoteEditorExtensionOptions = {}
): Extensions {
  const collaboration = options.collaboration ?? false;

  return [
    StarterKit.configure({
      underline: false,
      undoRedo: collaboration ? false : {},
    }),
    Underline,
    Highlight,
    TaskList,
    TaskItem.configure({
      nested: true,
    }),
    Placeholder.configure({
      placeholder:
        "Start writing your thoughts... Select text to explore AI actions.",
    }),
  ];
}
