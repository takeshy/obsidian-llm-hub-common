import { MarkdownView, type App } from "obsidian";
import { autoApprovesNoteWrite, isPathInAllowedVaultFolders, normalizeVaultScopePath, type ChatWriteApproval } from "../core/vaultScope.js";
import type { LiveNoteOperation } from "../core/liveNoteTools.js";
import { EditConfirmationModal } from "../ui/workflow/EditConfirmationModal.js";
import { openSavedNote } from "./notes.js";

interface LiveNoteWriteOptions {
  /** Re-read the host's scope after confirmation and when Vault.process commits. */
  getAllowedFolders: () => string[];
  approval: ChatWriteApproval;
  maxChars: number;
  signal: AbortSignal;
}

export async function writeLiveNote(
  app: App,
  operation: LiveNoteOperation,
  args: Record<string, unknown>,
  { getAllowedFolders, approval, maxChars, signal }: LiveNoteWriteOptions,
) {
  const { path, content, oldText } = args;
  const editing = operation === "edit_note";
  if (typeof content !== "string" || (!editing && !content.trim())) return { error: "Provide text to save." };
  if (editing && (typeof oldText !== "string" || !oldText.length)) return { error: "Provide the exact text to replace." };
  if (content.length > maxChars || (editing && typeof oldText === "string" && oldText.length > maxChars)) {
    return { error: `Text exceeds the ${maxChars} character limit.` };
  }

  const create = operation === "create_note";
  let notePath: string;
  if (path === undefined && !create) {
    const view = app.workspace.getMostRecentLeaf()?.view;
    const currentFile = view instanceof MarkdownView ? view.file : app.workspace.getActiveFile();
    if (!currentFile) return { error: "Open a Markdown note or specify its Vault-relative path." };
    notePath = currentFile.path;
  } else {
    const normalized = typeof path === "string" ? normalizeVaultScopePath(path) : null;
    if (!normalized || /[:\p{Cc}]/u.test(normalized)) return { error: "Provide a valid Vault-relative Markdown path." };
    notePath = /\.[^/]+$/.test(normalized) ? normalized : `${normalized}.md`;
  }
  if (!notePath.toLowerCase().endsWith(".md")) return { error: "Live can write Markdown notes only." };
  if (!isPathInAllowedVaultFolders(notePath, getAllowedFolders())) return { error: "Access denied: the note is outside the allowed Vault folders." };

  signal.throwIfAborted();
  const file = create ? null : app.vault.getFileByPath(notePath);
  if (!create && !file) return { error: "The Markdown note was not found at that path." };

  const findEditor = () => {
    const recent = app.workspace.getMostRecentLeaf()?.view;
    if (recent instanceof MarkdownView && recent.file === file) return recent.editor;
    for (const { view } of app.workspace.getLeavesOfType("markdown")) {
      if (view instanceof MarkdownView && view.file === file) return view.editor;
    }
  };
  function validateTarget() {
    signal.throwIfAborted();
    if (!isPathInAllowedVaultFolders(notePath, getAllowedFolders())) throw new Error("Access denied: the note is outside the allowed Vault folders.");
    if (file && (file.path !== notePath || app.vault.getFileByPath(notePath) !== file)) throw new Error("The target note changed. Review it again.");
  }
  // Recompute the range against the current text, including any unsaved edits.
  const changeFor = (text: string) => {
    if (editing && typeof oldText === "string") {
      const from = text.indexOf(oldText);
      if (from < 0 || text.indexOf(oldText, from + 1) >= 0) throw new Error("The original text must match exactly once. Check the note and include enough context.");
      return { from, to: from + oldText.length, insert: content };
    }
    const separator = text && !text.endsWith("\n") ? "\n" : "";
    return { from: text.length, to: text.length, insert: separator + content };
  };
  const updatedText = (text: string) => {
    const { from, to, insert } = changeFor(text);
    return text.slice(0, from) + insert + text.slice(to);
  };

  let reviewed: string | undefined;
  let openFile = false;
  if (!autoApprovesNoteWrite(notePath, approval)) {
    if (file) reviewed = findEditor()?.getValue() ?? await app.vault.read(file);
    validateTarget();
    const proposed = reviewed === undefined ? content : updatedText(reviewed);
    const mode = create ? "create" : editing ? "overwrite" : "append";
    const modal = new EditConfirmationModal(app, notePath, proposed, mode, reviewed);
    const close = () => modal.close();
    signal.addEventListener("abort", close, { once: true });
    try {
      const result = await modal.openAndWait();
      signal.throwIfAborted();
      if (result.action === "cancel") return { error: "User cancelled the write." };
      if (result.action === "edit") return { saved: false, path: notePath, additionalRequest: result.additionalRequest };
      openFile = result.openFile === true;
    } finally {
      signal.removeEventListener("abort", close);
    }
  }

  validateTarget();
  if (!file) {
    const created = await app.vault.create(notePath, content);
    if (openFile) await openSavedNote(app, created);
    return { success: true, path: created.path };
  }

  const checkReviewed = (current: string) => {
    if (reviewed !== undefined && current !== reviewed) throw new Error("The note changed during review. Read it again before retrying.");
  };
  const editor = findEditor();
  if (editor) {
    const current = editor.getValue();
    checkReviewed(current);
    const { from, to, insert } = changeFor(current);
    editor.replaceRange(insert, editor.offsetToPos(from), editor.offsetToPos(to));
  } else {
    await app.vault.process(file, current => {
      validateTarget();
      checkReviewed(current);
      return updatedText(current);
    });
  }
  if (openFile) await openSavedNote(app, file);
  return { success: true, path: file.path };
}
