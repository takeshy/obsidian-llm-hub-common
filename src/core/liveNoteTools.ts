import type { ToolDefinition } from "./provider.js";

export type LiveNoteOperation = "create_note" | "append_to_note" | "edit_note";

export function isLiveNoteWrite(name: string): name is LiveNoteOperation {
  return LIVE_NOTE_WRITE_TOOLS.some(tool => tool.name === name);
}

export const LIVE_NOTE_WRITE_TOOLS: (ToolDefinition & { name: LiveNoteOperation })[] = [
  {
    name: "create_note",
    description: "Create a new Markdown note at an explicit Vault-relative path. Ask for the destination if unclear. Only use when the user asks to save a new note.",
    parameters: { type: "object", properties: {
      path: { type: "string", description: "Vault-relative Markdown path, including the existing folder if applicable." },
      content: { type: "string", description: "Text to save in the note." },
    }, required: ["path", "content"] },
  },
  {
    name: "append_to_note",
    description: "Append text to a Markdown note. Only use when the user asks to add text to a note.",
    parameters: { type: "object", properties: {
      path: { type: "string", description: "Vault-relative Markdown path. Omit only when the user asks to write to the current note." },
      content: { type: "string", description: "Text to append to the note." },
    }, required: ["content"] },
  },
  {
    name: "edit_note",
    description: "Edit an existing Markdown note in place when explicitly requested. Replace one exact passage, including enough context to match it uniquely.",
    parameters: { type: "object", properties: {
      path: { type: "string", description: "Vault-relative Markdown path. Omit for the current note." },
      oldText: { type: "string", description: "Exact existing passage to replace." },
      content: { type: "string", description: "Replacement for that passage. Use an empty string to remove it." },
    }, required: ["oldText", "content"] },
  },
];
