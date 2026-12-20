import type { App, TFile, TFolder } from "obsidian";
import { isUnsafePath, normalizePathSeparators } from "./pathAccess.js";

export const DEFAULT_KNOWLEDGE_FOLDER = "Knowledge";

export function vaultKnowledgePath(root: string): string | null {
  const path = normalizePathSeparators(root.trim());
  return path && !isUnsafePath(path) && !/[:*?"<>|]/.test(path) ? path : null;
}

/** Traverse the configured subtree only. Never fall back to enumerating the vault. */
export function knowledgeFiles(app: App, root: string): TFile[] {
  const path = vaultKnowledgePath(root);
  const folder = path && app.vault.getFolderByPath(path);
  if (!folder) return [];
  const files: TFile[] = [];
  const walk = (dir: TFolder) => {
    for (const entry of dir.children) {
      if ("children" in entry) walk(entry as TFolder);
      else if ("extension" in entry) files.push(entry as TFile);
    }
  };
  walk(folder);
  return files;
}
