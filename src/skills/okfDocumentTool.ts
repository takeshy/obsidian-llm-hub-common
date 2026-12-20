import type { App } from "obsidian";
import type { ToolDefinition } from "../core/provider.js";
import { isBuiltinOkfBundleId, readOkfDocument, type OkfDocument } from "./okfLoader.js";
import { selectTextLines } from "../vault/textLines.js";

export const READ_OKF_DOCUMENT_TOOL_NAME = "read_okf_document";

export const READ_OKF_DOCUMENT_TOOL: ToolDefinition = {
  name: READ_OKF_DOCUMENT_TOOL_NAME,
  description: "Read a document from an active OKF bundle. This tool resolves the configured folder automatically. Prefer it over vault file tools for OKF links. Leading slashes are stripped and directory paths resolve to their index.md.",
  parameters: {
    type: "object",
    properties: {
      bundleId: { type: "string", description: 'Exact bundleId from the OKF heading. Use the empty string for bundleId="".' },
      path: { type: "string", description: "Bundle-relative document path, e.g. features/chat.md. Omit the Knowledge folder and bundleId." },
      startLine: { type: "integer", description: "1-based first body line to read (inclusive). Defaults to line 1." },
      endLine: { type: "integer", description: "1-based last body line to read (inclusive). Defaults to the final line." },
    },
    required: ["bundleId", "path"],
  },
};

/**
 * Read one document out of a bundle the conversation actually has open. A bundle that is
 * not active is refused rather than read, so a model cannot pull in knowledge the user
 * did not select.
 */
export async function executeReadOkfDocumentTool(
  app: App,
  root: string | null,
  activeBundleIds: readonly string[],
  bundleId: string,
  path: string,
  startLine?: number,
  endLine?: number,
): Promise<Record<string, unknown>> {
  if (!activeBundleIds.includes(bundleId)) return { error: `OKF bundle is not active: bundleId=${bundleId}` };
  let doc: OkfDocument | null;
  try {
    doc = await readOkfDocument(app, root, bundleId, path);
  } catch {
    return { error: "Could not read the OKF document. Check access to the configured folder." };
  }
  if (!doc) return { error: `Document not found for bundleId=${bundleId} path=${path}. Use a bundle-relative path without the Knowledge folder or bundleId.` };
  if ((startLine !== undefined && (!Number.isInteger(startLine) || startLine < 1))
    || (endLine !== undefined && (!Number.isInteger(endLine) || endLine < 1))) return { error: "startLine and endLine must be positive integers" };
  if (startLine !== undefined && endLine !== undefined && startLine > endLine) return { error: "startLine must be less than or equal to endLine" };
  // Return a reusable tool path. The loader includes the bundle directory for disk-backed bundles.
  const relativePath = bundleId && !isBuiltinOkfBundleId(bundleId) ? doc.path.slice(bundleId.length + 1) : doc.path;
  const metadata = { path: relativePath, title: doc.title, description: doc.description };
  if (startLine === undefined && endLine === undefined) return { ...metadata, body: doc.body };
  const selected = selectTextLines(doc.body, startLine, endLine);
  return { ...metadata, body: selected.content, startLine: selected.startLine, endLine: selected.endLine, totalLines: selected.totalLines };
}
