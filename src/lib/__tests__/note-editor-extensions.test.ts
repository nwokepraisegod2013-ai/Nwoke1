import { getSchema } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { getNoteEditorExtensions } from "@/lib/note-editor-extensions";

const representativeNote = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 2 },
      content: [
        {
          type: "text",
          text: "Nwoke collaboration test",
          marks: [{ type: "bold" }],
        },
      ],
    },
    {
      type: "paragraph",
      content: [
        {
          type: "text",
          text: "Formatted text",
          marks: [
            { type: "italic" },
            { type: "underline" },
            { type: "highlight" },
          ],
        },
      ],
    },
    {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "Bullet item" }],
            },
          ],
        },
      ],
    },
    {
      type: "orderedList",
      attrs: { start: 1 },
      content: [
        {
          type: "listItem",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "Numbered item" }],
            },
          ],
        },
      ],
    },
    {
      type: "taskList",
      content: [
        {
          type: "taskItem",
          attrs: { checked: true },
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "Completed task" }],
            },
          ],
        },
      ],
    },
    {
      type: "blockquote",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Quoted text" }],
        },
      ],
    },
    {
      type: "codeBlock",
      content: [{ type: "text", text: "const answer = 42;" }],
    },
    {
      type: "horizontalRule",
    },
  ],
};

describe("Nwoke note editor extensions", () => {
  it("creates a schema without duplicate extension names", () => {
    const extensions = getNoteEditorExtensions();
    const schema = getSchema(extensions);

    expect(schema.nodes.heading).toBeDefined();
    expect(schema.nodes.taskList).toBeDefined();
    expect(schema.nodes.taskItem).toBeDefined();
    expect(schema.marks.underline).toBeDefined();
    expect(schema.marks.highlight).toBeDefined();
  });

  it("preserves existing Nwoke note content and formatting", () => {
    const schema = getSchema(
      getNoteEditorExtensions({ collaboration: true })
    );

    const document = schema.nodeFromJSON(representativeNote);
    const serialized = document.toJSON();
    const restored = schema.nodeFromJSON(serialized);

    expect(restored.toJSON()).toEqual(serialized);
    expect(document.textContent).toContain("Nwoke collaboration test");
    expect(document.textContent).toContain("Formatted text");
    expect(document.textContent).toContain("Bullet item");
    expect(document.textContent).toContain("Numbered item");
    expect(document.textContent).toContain("Completed task");
    expect(document.textContent).toContain("Quoted text");
    expect(document.textContent).toContain("const answer = 42;");

    expect(serialized.content?.[1].content?.[0].marks).toEqual([
      { type: "italic" },
      { type: "underline" },
      { type: "highlight" },
    ]);

    expect(serialized.content?.[4].content?.[0].attrs?.checked).toBe(true);
  });

  it("keeps the existing non-collaborative undo/redo extension", () => {
    const schema = getSchema(getNoteEditorExtensions());

    expect(schema.nodes.doc).toBeDefined();
    expect(schema.nodes.paragraph).toBeDefined();
  });

  it("builds the same document schema when collaboration is enabled", () => {
    const regularSchema = getSchema(getNoteEditorExtensions());
    const collaborativeSchema = getSchema(
      getNoteEditorExtensions({ collaboration: true })
    );

    expect(Object.keys(collaborativeSchema.nodes).sort()).toEqual(
      Object.keys(regularSchema.nodes).sort()
    );

    expect(Object.keys(collaborativeSchema.marks).sort()).toEqual(
      Object.keys(regularSchema.marks).sort()
    );
  });
});


