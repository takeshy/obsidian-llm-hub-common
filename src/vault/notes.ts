import { TFile, TFolder, type App } from "obsidian";
import { formatError } from "../core/error.js";
import { workflowHost } from "../workflow/host.js";
import { getEditHistoryManager } from "../core/editHistory.js";
import type { Attachment } from "../core/message.js";
import { findPdfSection } from "./pdfSelection.js";
import { extractPdfText, readPdfAttachment, MAX_NATIVE_PDF_BYTES } from "./pdfText.js";
import {
  compareFileLookupPriority,
  ensureMarkdownExtensionIfMissing,
  getPathExtension,
  getReadableVaultFiles,
  getVaultTextFiles,
  hasExplicitExtension,
  isMarkdownPath,
  isVaultTextFile,
  normalizeLookupTerm,
  splitFileName,
} from "./fileTypes.js";
import { findTextContexts, selectTextLines } from "./textLines.js";

/** How much of a note read_note returns before truncating; hosts pass their own setting. */
export const DEFAULT_MAX_NOTE_CHARS = 20000;

/**
 * How the model receives a PDF: as extracted text, or as the document itself. "auto" is a
 * host setting meaning "native when the model accepts PDFs"; a host that has not resolved
 * it by the time it calls readNote gets text, which every model can read.
 */
export type PdfInputMode = "auto" | "native" | "extract-text";

export interface NoteInfo {
  path: string;
  name: string;
  basename: string;
  extension: string;
  mtime: number;
  ctime: number;
  size: number;
}

/** Find a file by name (fuzzy matching) within an explicit candidate set. */
function findFileInList(files: TFile[], fileName: string): TFile | null {
  const explicitSearchTerm = fileName.toLowerCase().trim();
  const preferMarkdown = !hasExplicitExtension(fileName);
  const orderedFiles = [...files].sort((a, b) => compareFileLookupPriority(a, b, preferMarkdown));

  // Normalize the search term
  const searchTerm = normalizeLookupTerm(fileName);

  const explicitMatch = orderedFiles.find((f) => {
    const fullPath = f.path.toLowerCase();
    const fullName = f.name.toLowerCase();
    return fullPath === explicitSearchTerm || fullName === explicitSearchTerm;
  });

  if (explicitMatch) return explicitMatch;

  // Exact match first
  const exactMatch = orderedFiles.find((f) => {
    const baseName = normalizeLookupTerm(f.basename);
    const fullPath = normalizeLookupTerm(f.path);
    return baseName === searchTerm || fullPath === searchTerm;
  });

  if (exactMatch) return exactMatch;

  // Fuzzy match
  const fuzzyMatches = orderedFiles.filter((f) => {
    const baseName = normalizeLookupTerm(f.basename);
    const fullPath = f.path.toLowerCase();
    const normalizedPath = normalizeLookupTerm(f.path);
    return (
      baseName.includes(searchTerm) ||
      fullPath.includes(explicitSearchTerm) ||
      normalizedPath.includes(searchTerm)
    );
  });

  // Return the best match (shortest path that matches)
  if (fuzzyMatches.length > 0) {
    return fuzzyMatches.sort((a, b) => compareFileLookupPriority(a, b, preferMarkdown))[0];
  }

  return null;
}


/** Find a writable (text-based) vault file by name. */
export function findFileByName(app: App, fileName: string): TFile | null {
  return findFileInList(getVaultTextFiles(app), fileName);
}

/**
 * Resolve the file a read tool acts on: an exact path first, then the same fuzzy lookup
 * the writing tools use, but over PDFs as well.
 *
 * toolExecutor runs this same lookup for its folder-scope check, so both must stay on this
 * one function: a file the guard fails to resolve is treated as "not found" and silently
 * allowed.
 */
export function resolveNoteFile(app: App, fileName: string): TFile | null {
  const direct = app.vault.getAbstractFileByPath(fileName);
  if (direct instanceof TFile) return direct;
  return findFileInList(getReadableVaultFiles(app), fileName);
}

/** Resolve files accepted by read_note, including read-only formats such as PDF. */
export const findReadableFileByName = resolveNoteFile;

export function findFolderByPath(app: App, folderPath: string): TFolder | null {
  const folders = app.vault
    .getAllLoadedFiles()
    .filter((f): f is TFolder => f instanceof TFolder);

  const searchTerm = folderPath.toLowerCase().trim();

  // Exact match first
  const exactMatch = folders.find(
    (f) => f.path.toLowerCase() === searchTerm || f.name.toLowerCase() === searchTerm
  );

  if (exactMatch) return exactMatch;

  // Fuzzy match
  const fuzzyMatches = folders.filter(
    (f) =>
      f.path.toLowerCase().includes(searchTerm) ||
      f.name.toLowerCase().includes(searchTerm)
  );

  if (fuzzyMatches.length > 0) {
    return fuzzyMatches.sort((a, b) => a.path.length - b.path.length)[0];
  }

  return null;
}

// Read a note's content
export async function readNote(
  app: App,
  fileName?: string,
  activeNote?: boolean,
  maxChars: number = DEFAULT_MAX_NOTE_CHARS,
  pdfInputMode: PdfInputMode = "extract-text",
  startPage?: number,
  endPage?: number,
  startLine?: number,
  endLine?: number,
  section?: string,
): Promise<{ success: boolean; content?: string; path?: string; error?: string; truncated?: boolean; attachments?: Attachment[]; startPage?: number; endPage?: number; startLine?: number; endLine?: number; totalLines?: number }> {
  let file: TFile | null = null;

  if (activeNote) {
    file = app.workspace.getActiveFile();
    if (!file) {
      return {
        success: false,
        error: "No active note found. Please open a note first.",
      };
    }
  } else if (fileName) {
    file = resolveNoteFile(app, fileName);
    if (!file) {
      return {
        success: false,
        error: `Could not find note "${fileName}". Please check the name and try again.`,
      };
    }
  } else {
    return {
      success: false,
      error: "Please provide either a file name or set activeNote to true.",
    };
  }

  if ((startLine !== undefined && (!Number.isInteger(startLine) || startLine < 1))
    || (endLine !== undefined && (!Number.isInteger(endLine) || endLine < 1))) {
    return { success: false, path: file.path, error: "startLine and endLine must be positive integers" };
  }
  if (startLine !== undefined && endLine !== undefined && startLine > endLine) {
    return { success: false, path: file.path, error: "startLine must be less than or equal to endLine" };
  }

  const extension = file.extension.toLowerCase();
  if (!isVaultTextFile(file) && extension !== "pdf") {
    return {
      success: false,
      path: file.path,
      error: `"${file.path}" is not a readable note (unsupported file type "${extension || "none"}").`,
    };
  }

  if (section !== undefined) {
    if (extension !== "pdf" || !section.trim() || [startPage, endPage, startLine, endLine].some(value => value !== undefined)) {
      return { success: false, path: file.path, error: "Specify a PDF bookmark title without page or line ranges." };
    }
    try {
      ({ startPage, endPage } = await findPdfSection(app, file, section));
    } catch (error) {
      return { success: false, path: file.path, error: formatError(error) };
    }
  }

  if (extension === "pdf") {
    if (startLine !== undefined || endLine !== undefined) {
      return { success: false, path: file.path, error: "Line ranges are supported for text files only." };
    }
    if ((startPage !== undefined && (!Number.isInteger(startPage) || startPage < 1))
      || (endPage !== undefined && (!Number.isInteger(endPage) || endPage < 1))) {
      return { success: false, path: file.path, error: "startPage and endPage must be positive integers" };
    }
    if (startPage !== undefined && endPage !== undefined && startPage > endPage) {
      return { success: false, path: file.path, error: "startPage must be less than or equal to endPage" };
    }

    const hasPageRange = startPage !== undefined || endPage !== undefined;
    // Oversized PDFs fall back to text extraction rather than blowing the
    // provider request limit (and blocking the renderer on btoa).
    if (pdfInputMode === "native" && (hasPageRange || (file.stat?.size ?? 0) <= MAX_NATIVE_PDF_BYTES)) {
      let attached: Awaited<ReturnType<typeof readPdfAttachment>>;
      try {
        attached = await readPdfAttachment(app, file, startPage, endPage);
      } catch (error) {
        return { success: false, path: file.path, error: formatError(error) };
      }
      if (attached) {
        return {
          success: true,
          // Providers deliberately keep the base64 out of the replayed history,
          // so a later turn sees this line without the document behind it.
          content: `PDF${attached.pageRange ? ` pages ${attached.pageRange}` : ""} attached for this turn: ${file.path}. The attachment is not replayed in later turns — call read_note again if you still need it after this response.`,
          path: file.path,
          ...(attached.pageRange ? { startPage: attached.startPage, endPage: attached.endPage } : {}),
          attachments: [attached.attachment],
        };
      }
    }

    const extracted = await extractPdfText(app, file.path, startPage, endPage);
    if (!extracted?.trim()) {
      return {
        success: false,
        path: file.path,
        error: "The PDF has no extractable text. Use native PDF input with a PDF-capable model for scanned pages, images, charts, or diagrams.",
      };
    }
    let content = extracted;
    let truncated = false;
    if (content.length > maxChars) {
      content = content.slice(0, maxChars) + "\n\n... [Content truncated. PDF is too long to read fully.]";
      truncated = true;
    }
    return {
      success: true,
      content,
      path: file.path,
      truncated,
      ...(hasPageRange ? { startPage: startPage ?? 1, endPage } : {}),
    };
  }

  let content = await app.vault.read(file);
  const hasLineRange = startLine !== undefined || endLine !== undefined;
  let lineSelection;
  if (hasLineRange) {
    lineSelection = selectTextLines(content, startLine, endLine);
    content = lineSelection.content;
  }
  let truncated = false;

  // Truncate if too long to prevent token explosion
  if (content.length > maxChars) {
    content = content.slice(0, maxChars) + "\n\n... [Content truncated. Note is too long to read fully.]";
    truncated = true;
  }

  return {
    success: true, content, path: file.path, truncated,
    ...(lineSelection ? {
      startLine: lineSelection.startLine,
      endLine: lineSelection.endLine,
      totalLines: lineSelection.totalLines,
    } : {}),
  };
}

/** Find literal text and return the requested line context around every hit. */
export async function readNoteContext(
  app: App,
  fileName: string | undefined,
  activeNote: boolean | undefined,
  searchTerm: string,
  linesBefore = 2,
  linesAfter = 2,
): Promise<Record<string, unknown>> {
  const file = activeNote ? app.workspace.getActiveFile() : fileName ? resolveNoteFile(app, fileName) : null;
  if (!file) return { success: false, error: activeNote ? "No active note found. Please open a note first." : `Could not find note "${fileName ?? ""}". Please check the name and try again.` };
  if (!isVaultTextFile(file)) return { success: false, path: file.path, error: "read_note_context supports text files only." };
  const content = await app.vault.read(file);
  const matches = findTextContexts(content, searchTerm, linesBefore, linesAfter);
  return { success: true, path: file.path, searchTerm, matchCount: matches.length, matches };
}

export type BeforeNoteWrite = (path: string, content: string, original?: string) => Promise<string | undefined>;
export async function createNote(
  app: App,
  name: string,
  content: string,
  folder?: string,
  tags?: string,
  beforeWrite?: BeforeNoteWrite,
): Promise<{ success: boolean; path?: string; error?: string }> {
  name = ensureMarkdownExtensionIfMissing(name);
  // Models often put the whole path in `name` ("skills/x/SKILL.md"); treat its
  // directory part as (a subfolder of) the folder so missing parents get created.
  const nameSlash = name.lastIndexOf("/");
  if (nameSlash >= 0) {
    const nameFolder = name.slice(0, nameSlash).replace(/^\/+/, "");
    name = name.slice(nameSlash + 1);
    folder = [folder?.replace(/\/+$/, ""), nameFolder].filter(Boolean).join("/") || undefined;
  }

  // Obsidian keeps dot-folders (e.g. ".skills") out of its Vault index, so
  // ask the adapter too before deciding a folder or file does not exist.
  const existsOnDisk = async (path: string) => {
    try { return await app.vault.adapter?.exists(path) ?? false; } catch { return false; }
  };
  const isTaken = async (path: string) => !!app.vault.getAbstractFileByPath(path) || await existsOnDisk(path);

  // Build full path
  let folderToCreate: string | undefined;
  let fullPath = name;
  if (folder) {
    const targetFolder = findFolderByPath(app, folder);
    if (targetFolder) {
      folder = targetFolder.path;
      fullPath = `${folder}/${name}`;
    } else {
      // Create folder if it doesn't exist
      folderToCreate = folder;
      fullPath = `${folder}/${name}`;
    }
  }

  // Add tags if provided
  let finalContent = content;
  if (tags && isMarkdownPath(name)) {
    const tagList = tags
      .split(",")
      .map((t) => `#${t.trim().replace(/^#/, "")}`)
      .join(" ");
    finalContent = `${tagList}\n\n${content}`;
  }

  // Check if file already exists
  if (await isTaken(fullPath)) {
    // Generate unique name
    const { stem, extension } = splitFileName(name);
    let counter = 1;
    while (await isTaken(fullPath)) {
      fullPath = folder
        ? `${folder}/${stem} ${counter}${extension}`
        : `${stem} ${counter}${extension}`;
      counter++;
    }
  }

  try {
    const error = await beforeWrite?.(fullPath, finalContent);
    if (error) return { success: false, error };
    if (folderToCreate && !app.vault.getAbstractFileByPath(folderToCreate) && !await existsOnDisk(folderToCreate)) {
      await app.vault.createFolder(folderToCreate);
    }
    await app.vault.create(fullPath, finalContent);
    // Vault events do not fire inside dot-folders, so tell the host directly
    // when a skill was created (e.g. by the skill-creator skill).
    if (fullPath === "SKILL.md" || fullPath.endsWith("/SKILL.md")) workflowHost().notifySkillsChanged();
    return { success: true, path: fullPath };
  } catch (error) {
    return {
      success: false,
      error: `Failed to create note: ${formatError(error)}`,
    };
  }
}

// Update an existing note
export async function updateNote(
  app: App,
  fileName?: string,
  activeNote?: boolean,
  newContent?: string,
  mode: "replace" | "append" | "prepend" = "replace",
  beforeWrite?: BeforeNoteWrite,
): Promise<{ success: boolean; path?: string; error?: string }> {
  let file: TFile | null = null;

  if (activeNote) {
    file = app.workspace.getActiveFile();
    if (!file) {
      return {
        success: false,
        error: "No active note found. Please open a note first.",
      };
    }
  } else if (fileName) {
    file = findFileByName(app, fileName);
    if (!file) {
      return {
        success: false,
        error: `Could not find note "${fileName}". Please check the name and try again.`,
      };
    }
  } else {
    return {
      success: false,
      error: "Please provide either a file name or set activeNote to true.",
    };
  }

  if (!newContent) {
    return {
      success: false,
      error: "No content provided for update.",
    };
  }

  try {
    let finalContent = newContent;
    const existingContent = beforeWrite || mode !== "replace" ? await app.vault.read(file) : "";

    if (mode === "append" || mode === "prepend") {
      finalContent =
        mode === "append"
          ? `${existingContent}\n${newContent}`
          : `${newContent}\n${existingContent}`;
    }

    const originalPath = file.path;
    const error = await beforeWrite?.(originalPath, finalContent, existingContent);
    if (error) return { success: false, error };
    if (file.path !== originalPath) return { success: false, error: "The note moved before the edit could be applied." };
    await app.vault.modify(file, finalContent);
    return { success: true, path: file.path };
  } catch (error) {
    return {
      success: false,
      error: `Failed to update note: ${formatError(error)}`,
    };
  }
}

// Delete a note
export async function deleteNote(
  app: App,
  fileName: string
): Promise<{ success: boolean; path?: string; error?: string }> {
  const file = findFileByName(app, fileName);
  if (!file) {
    return {
      success: false,
      error: `Could not find note "${fileName}".`,
    };
  }

  try {
    await app.fileManager.trashFile(file);
    return { success: true, path: file.path };
  } catch (error) {
    return {
      success: false,
      error: `Failed to delete note: ${formatError(error)}`,
    };
  }
}

// Pending rename info stored globally
export interface PendingRename {
  originalPath: string;  // Resolved file path
  newPath: string;       // Target path
  createdAt: number;
}

let pendingRename: PendingRename | null = null;

// Get pending rename
export function getPendingRename(): PendingRename | null {
  return pendingRename;
}

// Propose a rename - stores proposed rename without executing
export function proposeRename(
  app: App,
  oldPath: string,
  newPath: string
): { success: boolean; originalPath?: string; newPath?: string; error?: string; message?: string } {
  const file = findFileByName(app, oldPath);
  if (!file) {
    return {
      success: false,
      error: `Could not find note "${oldPath}".`,
    };
  }

  newPath = ensureMarkdownExtensionIfMissing(newPath);

  // Check if target already exists
  const existing = app.vault.getAbstractFileByPath(newPath);
  if (existing) {
    return {
      success: false,
      error: `A file already exists at "${newPath}".`,
    };
  }

  // Store pending rename (do NOT rename yet)
  pendingRename = {
    originalPath: file.path,
    newPath,
    createdAt: Date.now(),
  };

  return {
    success: true,
    originalPath: file.path,
    newPath,
    message: `Proposed rename: "${file.path}" → "${newPath}". Click "Apply" to rename or "Discard" to cancel.`,
  };
}

// Apply the pending rename
export async function applyRename(
  app: App
): Promise<{ success: boolean; path?: string; error?: string; message?: string }> {
  const proposal = pendingRename;
  if (!proposal) {
    return {
      success: false,
      error: "No pending rename found.",
    };
  }

  try {
    const file = app.vault.getAbstractFileByPath(proposal.originalPath);

    if (!(file instanceof TFile)) {
      const path = proposal.originalPath;
      if (pendingRename === proposal) pendingRename = null;
      return {
        success: false,
        error: `File "${path}" no longer exists.`,
      };
    }

    const newPath = proposal.newPath;
    await app.fileManager.renameFile(file, newPath);

    if (pendingRename === proposal) pendingRename = null;

    return {
      success: true,
      path: newPath,
      message: `Renamed to "${newPath}".`,
    };
  } catch (error) {
    if (pendingRename === proposal) pendingRename = null;
    return {
      success: false,
      error: `Failed to rename: ${formatError(error)}`,
    };
  }
}

// Discard the pending rename
export function discardRename(
  _app: App
): { success: boolean; error?: string; message?: string } {
  if (!pendingRename) {
    return {
      success: false,
      error: "No pending rename found.",
    };
  }

  const discardedPath = pendingRename.originalPath;
  pendingRename = null;

  return {
    success: true,
    message: `Cancelled rename of "${discardedPath}".`,
  };
}

// Get info about the active note
export function getActiveNoteInfo(app: App): NoteInfo | null {
  const file = app.workspace.getActiveFile();
  if (!file) return null;

  return {
    path: file.path,
    name: file.name,
    basename: file.basename,
    extension: file.extension,
    mtime: file.stat.mtime,
    ctime: file.stat.ctime,
    size: file.stat.size,
  };
}

// Patch for search-and-replace editing
export interface EditPatch {
  search: string;
  replace: string;
}

// Pending edit info stored globally
export interface PendingEdit {
  originalPath: string;
  originalContent: string;  // 元の内容（復元用）
  newContent: string;       // 提案された新しい内容
  createdAt: number;
  model?: string;           // 使用したモデル（履歴用）
}

let pendingEdit: PendingEdit | null = null;

// Get pending edit
export function getPendingEdit(): PendingEdit | null {
  return pendingEdit;
}

// Propose an edit - stores proposed changes without writing to file
// User must confirm via applyEdit() to actually write
export async function proposeEdit(
  app: App,
  fileName?: string,
  activeNote?: boolean,
  newContent?: string,
  mode: "replace" | "append" | "prepend" | "patch" = "replace",
  model?: string,
  patches?: EditPatch[]
): Promise<{ success: boolean; originalPath?: string; error?: string; message?: string; warning?: string }> {
  let file: TFile | null = null;

  if (activeNote) {
    file = app.workspace.getActiveFile();
    if (!file) {
      return {
        success: false,
        error: "No active note found. Please open a note first.",
      };
    }
  } else if (fileName) {
    file = findFileByName(app, fileName);
    if (!file) {
      return {
        success: false,
        error: `Could not find note "${fileName}". Please check the name and try again.`,
      };
    }
  } else {
    return {
      success: false,
      error: "Please provide either a file name or set activeNote to true.",
    };
  }

  if (mode === "patch") {
    if (!patches || patches.length === 0) {
      return {
        success: false,
        error: "No patches provided for patch mode.",
      };
    }
  } else if (!newContent) {
    return {
      success: false,
      error: "No content provided for edit.",
    };
  }

  try {
    // Read original content
    const originalContent = await app.vault.read(file);

    // Calculate final content
    let finalContent: string;
    let warning: string | undefined;

    if (mode === "patch" && patches) {
      // Apply patches sequentially
      finalContent = originalContent;
      let appliedCount = 0;
      const failedPatches: number[] = [];

      for (let i = 0; i < patches.length; i++) {
        const patch = patches[i];
        if (finalContent.includes(patch.search)) {
          // Use function replacement to avoid special replacement patterns ($1, $&, etc.)
          finalContent = finalContent.replace(patch.search, () => patch.replace);
          appliedCount++;
        } else {
          failedPatches.push(i + 1);
        }
      }

      if (appliedCount === 0) {
        return {
          success: false,
          error: `None of the ${patches.length} patches matched. No changes were made.`,
        };
      }

      if (failedPatches.length > 0) {
        warning = `${appliedCount}/${patches.length} patches applied. Patches ${failedPatches.join(", ")} did not match.`;
      }
    } else if (mode === "append") {
      finalContent = `${originalContent}\n${newContent}`;
    } else if (mode === "prepend") {
      finalContent = `${newContent}\n${originalContent}`;
    } else {
      finalContent = newContent!;
    }

    // Store pending edit info (do NOT write to file yet)
    pendingEdit = {
      originalPath: file.path,
      originalContent,
      newContent: finalContent,
      createdAt: Date.now(),
      model,
    };

    return {
      success: true,
      originalPath: file.path,
      message: `Proposed changes to "${file.basename}". Click "Apply" to write or "Discard" to cancel.`,
      warning,
    };
  } catch (error) {
    return {
      success: false,
      error: `Failed to propose edit: ${formatError(error)}`,
    };
  }
}

// Whether to open/focus the file after applying an edit.
// Remembered per-vault via Obsidian's local storage so the confirm dialog's
// checkbox defaults to the user's last choice.
// The remembered "open file after applying" choice lives in the shared package.
export { getOpenFileAfterApplyPreference, setOpenFileAfterApplyPreference } from "../ui/preferences.js";

/** A display failure after saving must not cause the model to retry a successful write. */
export async function openSavedNote(app: App, file: TFile): Promise<void> {
  try {
    await app.workspace.getLeaf(false).openFile(file);
  } catch (error) {
    console.warn(`Could not open saved note "${file.path}"`, error);
  }
}

// Apply the pending edit - actually writes to file
// `options.openFile` defaults to true (preserving prior behavior for headless/automated
// callers like Discord and workflow automation). Interactive chat call sites pass the
// user's remembered checkbox preference explicitly via getOpenFileAfterApplyPreference().
export async function applyEdit(
  app: App,
  options?: { openFile?: boolean }
): Promise<{ success: boolean; path?: string; error?: string; message?: string }> {
  const proposal = pendingEdit;
  if (!proposal) {
    return {
      success: false,
      error: "No pending edit found.",
    };
  }

  try {
    const file = app.vault.getAbstractFileByPath(proposal.originalPath);

    if (!(file instanceof TFile)) {
      const path = proposal.originalPath;
      if (pendingEdit === proposal) pendingEdit = null;
      return {
        success: false,
        error: `File "${path}" no longer exists.`,
      };
    }

    // Save edit history before writing
    const historyManager = getEditHistoryManager();
    if (historyManager) {
      // ensureSnapshot reads the real file to detect external changes
      // between file-open and now, recording them as "auto" diffs.
      await historyManager.ensureSnapshot(proposal.originalPath);

      // Fallback: if ensureSnapshot still didn't establish a snapshot
      // (e.g. settings.enabled was temporarily false, non-.md path edge
      // case, or file read failed silently), seed it from the original
      // content we captured at proposeEdit time so saveEdit has a
      // baseline to diff against.
      if (historyManager.getSnapshot(proposal.originalPath) === null) {
        historyManager.setSnapshot(proposal.originalPath, proposal.originalContent);
      }

      historyManager.saveEdit({
        path: proposal.originalPath,
        modifiedContent: proposal.newContent,
        source: "propose_edit",
        model: proposal.model,
      });
    }

    // Write the new content to file
    await app.vault.modify(file, proposal.newContent);

    // Open the file to show changes, unless the caller opted out
    if (options?.openFile ?? true) {
      await openSavedNote(app, file);
    }

    const appliedPath = proposal.originalPath;
    if (pendingEdit === proposal) pendingEdit = null;

    return {
      success: true,
      path: appliedPath,
      message: `Changes to "${appliedPath}" applied.`,
    };
  } catch (error) {
    return {
      success: false,
      error: `Failed to apply edit: ${formatError(error)}`,
    };
  }
}

// Discard the pending edit (just clear without writing)
export function discardEdit(
  _app: App
): { success: boolean; error?: string; message?: string } {
  if (!pendingEdit) {
    return {
      success: false,
      error: "No pending edit found.",
    };
  }

  const discardedPath = pendingEdit.originalPath;
  pendingEdit = null;

  return {
    success: true,
    message: `Discarded proposed changes to "${discardedPath}".`,
  };
}

// Pending delete info stored globally
export interface PendingDelete {
  path: string;
  fileName: string;
  content: string;
  createdAt: number;
}

let pendingDelete: PendingDelete | null = null;

// Get pending delete
export function getPendingDelete(): PendingDelete | null {
  return pendingDelete;
}

// Propose a delete - stores proposed deletion without actually deleting
// User must confirm via applyDelete() to actually delete
export async function proposeDelete(
  app: App,
  fileName: string
): Promise<{ success: boolean; path?: string; error?: string; message?: string }> {
  const file = findFileByName(app, fileName);
  if (!file) {
    return {
      success: false,
      error: `Could not find note "${fileName}".`,
    };
  }

  // Read file content for preview
  const content = await app.vault.read(file);

  // Store pending delete info (do NOT delete yet)
  pendingDelete = {
    path: file.path,
    fileName: file.basename,
    content,
    createdAt: Date.now(),
  };

  return {
    success: true,
    path: file.path,
    message: `Proposed deletion of "${file.basename}". Click "Delete" to confirm or "Cancel" to keep the file.`,
  };
}

// Apply the pending delete - actually deletes the file
export async function applyDelete(
  app: App
): Promise<{ success: boolean; path?: string; error?: string; message?: string }> {
  const proposal = pendingDelete;
  if (!proposal) {
    return {
      success: false,
      error: "No pending delete found.",
    };
  }

  try {
    const file = app.vault.getAbstractFileByPath(proposal.path);

    if (!(file instanceof TFile)) {
      const path = proposal.path;
      if (pendingDelete === proposal) pendingDelete = null;
      return {
        success: false,
        error: `File "${path}" no longer exists.`,
      };
    }

    // Delete the file (move to trash)
    await app.fileManager.trashFile(file);

    const deletedPath = proposal.path;
    if (pendingDelete === proposal) pendingDelete = null;

    return {
      success: true,
      path: deletedPath,
      message: `Deleted "${deletedPath}".`,
    };
  } catch (error) {
    return {
      success: false,
      error: `Failed to delete: ${formatError(error)}`,
    };
  }
}

// Discard the pending delete (cancel without deleting)
export function discardDelete(
  _app: App
): { success: boolean; error?: string; message?: string } {
  if (!pendingDelete) {
    return {
      success: false,
      error: "No pending delete found.",
    };
  }

  const discardedPath = pendingDelete.path;
  pendingDelete = null;

  return {
    success: true,
    message: `Cancelled deletion of "${discardedPath}".`,
  };
}

// ============================================
// Bulk Edit Operations
// ============================================

export interface BulkEditItem {
  path: string;
  originalContent: string;
  newContent: string;
  mode: "replace" | "append" | "prepend";
  model?: string;
}

export interface PendingBulkEdit {
  items: BulkEditItem[];
  createdAt: number;
}

let pendingBulkEdit: PendingBulkEdit | null = null;

export function getPendingBulkEdit(): PendingBulkEdit | null {
  return pendingBulkEdit;
}

export function clearPendingBulkEdit(): void {
  pendingBulkEdit = null;
}

// Propose bulk edits - stores proposed changes without writing
export async function proposeBulkEdit(
  app: App,
  edits: Array<{ fileName: string; newContent: string; mode?: "replace" | "append" | "prepend" }>
): Promise<{ success: boolean; items?: BulkEditItem[]; errors?: string[]; message?: string }> {
  const items: BulkEditItem[] = [];
  const errors: string[] = [];

  for (const edit of edits) {
    const file = findFileByName(app, edit.fileName);
    if (!file) {
      errors.push(`Could not find note "${edit.fileName}"`);
      continue;
    }

    const originalContent = await app.vault.read(file);
    const mode = edit.mode || "replace";
    let finalContent = edit.newContent;

    if (mode === "append") {
      finalContent = `${originalContent}\n${edit.newContent}`;
    } else if (mode === "prepend") {
      finalContent = `${edit.newContent}\n${originalContent}`;
    }

    items.push({
      path: file.path,
      originalContent,
      newContent: finalContent,
      mode,
    });
  }

  if (items.length === 0) {
    return {
      success: false,
      errors,
      message: "No valid files found for bulk edit.",
    };
  }

  pendingBulkEdit = {
    items,
    createdAt: Date.now(),
  };

  return {
    success: true,
    items,
    errors: errors.length > 0 ? errors : undefined,
    message: `Proposed edits to ${items.length} file(s). Select files to apply changes.`,
  };
}

// Apply selected bulk edits
export async function applyBulkEdit(
  app: App,
  selectedPaths: string[]
): Promise<{ success: boolean; applied: string[]; failed: string[]; message?: string }> {
  const proposal = pendingBulkEdit;
  if (!proposal) {
    return {
      success: false,
      applied: [],
      failed: [],
      message: "No pending bulk edit found.",
    };
  }

  const applied: string[] = [];
  const failed: string[] = [];
  const historyManager = getEditHistoryManager();

  for (const item of proposal.items) {
    if (!selectedPaths.includes(item.path)) {
      continue;
    }

    try {
      const file = app.vault.getAbstractFileByPath(item.path);
      if (file instanceof TFile) {
        // Save edit history before writing
        if (historyManager) {
          await historyManager.ensureSnapshot(item.path);
          if (historyManager.getSnapshot(item.path) === null) {
            historyManager.setSnapshot(item.path, item.originalContent);
          }
          historyManager.saveEdit({
            path: item.path,
            modifiedContent: item.newContent,
            source: "propose_edit",
            model: item.model,
          });
        }

        await app.vault.modify(file, item.newContent);
        applied.push(item.path);
      } else {
        failed.push(item.path);
      }
    } catch {
      failed.push(item.path);
    }
  }

  if (pendingBulkEdit === proposal) pendingBulkEdit = null;

  return {
    success: applied.length > 0,
    applied,
    failed,
    message: `Applied ${applied.length} edit(s)${failed.length > 0 ? `, ${failed.length} failed` : ""}.`,
  };
}

// Discard bulk edit
export function discardBulkEdit(): { success: boolean; message: string } {
  pendingBulkEdit = null;
  return {
    success: true,
    message: "Discarded bulk edit.",
  };
}

// ============================================
// Bulk Delete Operations
// ============================================

export interface BulkDeleteItem {
  path: string;
  fileName: string;
  content: string;
}

export interface PendingBulkDelete {
  items: BulkDeleteItem[];
  createdAt: number;
}

let pendingBulkDelete: PendingBulkDelete | null = null;

export function getPendingBulkDelete(): PendingBulkDelete | null {
  return pendingBulkDelete;
}

export function clearPendingBulkDelete(): void {
  pendingBulkDelete = null;
}

// Propose bulk deletes - stores proposed deletions without deleting
export async function proposeBulkDelete(
  app: App,
  fileNames: string[]
): Promise<{ success: boolean; items?: BulkDeleteItem[]; errors?: string[]; message?: string }> {
  const items: BulkDeleteItem[] = [];
  const errors: string[] = [];

  for (const fileName of fileNames) {
    const file = findFileByName(app, fileName);
    if (!file) {
      errors.push(`Could not find note "${fileName}"`);
      continue;
    }

    const content = await app.vault.read(file);
    items.push({
      path: file.path,
      fileName: file.basename,
      content,
    });
  }

  if (items.length === 0) {
    return {
      success: false,
      errors,
      message: "No valid files found for bulk delete.",
    };
  }

  pendingBulkDelete = {
    items,
    createdAt: Date.now(),
  };

  return {
    success: true,
    items,
    errors: errors.length > 0 ? errors : undefined,
    message: `Proposed deletion of ${items.length} file(s). Select files to delete.`,
  };
}

// Apply selected bulk deletes
export async function applyBulkDelete(
  app: App,
  selectedPaths: string[]
): Promise<{ success: boolean; deleted: string[]; failed: string[]; message?: string }> {
  const proposal = pendingBulkDelete;
  if (!proposal) {
    return {
      success: false,
      deleted: [],
      failed: [],
      message: "No pending bulk delete found.",
    };
  }

  const deleted: string[] = [];
  const failed: string[] = [];

  for (const item of proposal.items) {
    if (!selectedPaths.includes(item.path)) {
      continue;
    }

    try {
      const file = app.vault.getAbstractFileByPath(item.path);
      if (file instanceof TFile) {
        await app.fileManager.trashFile(file);
        deleted.push(item.path);
      } else {
        failed.push(item.path);
      }
    } catch {
      failed.push(item.path);
    }
  }

  if (pendingBulkDelete === proposal) pendingBulkDelete = null;

  return {
    success: deleted.length > 0,
    deleted,
    failed,
    message: `Deleted ${deleted.length} file(s)${failed.length > 0 ? `, ${failed.length} failed` : ""}.`,
  };
}

// Discard bulk delete
export function discardBulkDelete(): { success: boolean; message: string } {
  pendingBulkDelete = null;
  return {
    success: true,
    message: "Discarded bulk delete.",
  };
}

// ============================================
// Bulk Rename Operations
// ============================================

export interface BulkRenameItem {
  originalPath: string;
  newPath: string;
}

export interface PendingBulkRename {
  items: BulkRenameItem[];
  createdAt: number;
}

let pendingBulkRename: PendingBulkRename | null = null;

export function getPendingBulkRename(): PendingBulkRename | null {
  return pendingBulkRename;
}

export function clearPendingBulkRename(): void {
  pendingBulkRename = null;
}

// Propose bulk renames - stores proposed renames without executing
export function proposeBulkRename(
  app: App,
  renames: Array<{ oldPath: string; newPath: string }>
): { success: boolean; items?: BulkRenameItem[]; errors?: string[]; message?: string } {
  const items: BulkRenameItem[] = [];
  const errors: string[] = [];

  for (const rename of renames) {
    const file = findFileByName(app, rename.oldPath);
    if (!file) {
      errors.push(`Could not find note "${rename.oldPath}"`);
      continue;
    }

    let newPath = rename.newPath;
    newPath = ensureMarkdownExtensionIfMissing(newPath);

    const existing = app.vault.getAbstractFileByPath(newPath);
    if (existing) {
      errors.push(`A file already exists at "${newPath}"`);
      continue;
    }

    items.push({
      originalPath: file.path,
      newPath,
    });
  }

  if (items.length === 0) {
    return {
      success: false,
      errors,
      message: "No valid files found for bulk rename.",
    };
  }

  pendingBulkRename = {
    items,
    createdAt: Date.now(),
  };

  return {
    success: true,
    items,
    errors: errors.length > 0 ? errors : undefined,
    message: `Proposed rename of ${items.length} file(s). Select files to rename.`,
  };
}

// Apply selected bulk renames
export async function applyBulkRename(
  app: App,
  selectedPaths: string[]
): Promise<{ success: boolean; applied: string[]; failed: string[]; message?: string }> {
  const proposal = pendingBulkRename;
  if (!proposal) {
    return {
      success: false,
      applied: [],
      failed: [],
      message: "No pending bulk rename found.",
    };
  }

  const applied: string[] = [];
  const failed: string[] = [];

  for (const item of proposal.items) {
    if (!selectedPaths.includes(item.originalPath)) {
      continue;
    }

    try {
      const file = app.vault.getAbstractFileByPath(item.originalPath);
      if (file instanceof TFile) {
        await app.fileManager.renameFile(file, item.newPath);
        applied.push(item.originalPath);
      } else {
        failed.push(item.originalPath);
      }
    } catch {
      failed.push(item.originalPath);
    }
  }

  if (pendingBulkRename === proposal) pendingBulkRename = null;

  return {
    success: applied.length > 0,
    applied,
    failed,
    message: `Renamed ${applied.length} file(s)${failed.length > 0 ? `, ${failed.length} failed` : ""}.`,
  };
}

// Discard bulk rename
export function discardBulkRename(): { success: boolean; message: string } {
  pendingBulkRename = null;
  return {
    success: true,
    message: "Discarded bulk rename.",
  };
}
