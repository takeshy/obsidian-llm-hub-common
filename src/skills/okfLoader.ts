import { parseYaml, type App, type TFile } from "obsidian";
import { getNodeFs, isAbsolutePath, normalizePathSeparators } from "./pathAccess.js";
import { knowledgeFiles, vaultKnowledgePath } from "./knowledgeFolder.js";

/** One document of the help bundle a plugin generates and ships with itself. */
export interface BuiltinOkfDocument {
  path: string;
  type: string;
  title: string;
  description: string;
  tags: readonly string[];
  body: string;
}

/** The help bundle this plugin ships. Each plugin documents itself, so the host provides it. */
export interface BuiltinOkfBundle {
  id: string;
  name: string;
  documents: readonly BuiltinOkfDocument[];
}

let builtinOkf: BuiltinOkfBundle = { id: "builtin:help", name: "Help", documents: [] };

/** Call once at plugin load, before anything reads the builtin bundle. */
export function configureBuiltinOkf(bundle: BuiltinOkfBundle): void {
  builtinOkf = bundle;
}

export interface OkfDocument {
  path: string;
  title: string;
  type: string;
  description: string;
  tags: readonly string[];
  body: string;
}

/** One selectable OKF bundle discovered under the configured root directory. */
export interface OkfBundle {
  /** Stable id: the bundle directory path relative to the root ("" for a root-level index.md). */
  id: string;
  /** Display name: index.md `title`, falling back to the bundle folder name. */
  name: string;
  /** True for the generated help bundle shipped with the plugin. */
  builtin?: boolean;
  hasOntology?: boolean;
}

const MAX_BODY_CHARS = 20_000;
const ONTOLOGY_QUERY_GUIDE =
  "For each relevant ontology, call describe_ontology first, then classify_with_ontology with separate facts using only that ontology's names. " +
  "Give individuals short ASCII IDs (i1, i2). Omit closed for data properties. " +
  "Set individuals and concepts to the targets of the question. Never put the answer in types. " +
  "Read the status for the requested individual and concept together. Cite its sources and ask about missing facts only if that pair is unknown.";
const OKF_ONTOLOGY_PROMPT_NOTE = "\n\nThis bundle has an ontology (ontology.md). Use its bundleId. " + ONTOLOGY_QUERY_GUIDE;
const OKF_SYSTEM_PROMPT_INTRO =
  "The following Open Knowledge Format (OKF) bundles are active. Each section contains only the bundle's index. " +
  "Prefer these curated sources for domain questions. To read a linked document, use read_okf_document when available. " +
  "Pass the exact bundleId from the heading and a bundle-relative path such as rules.md. " +
  "The tool resolves the folder. Never prepend the Knowledge folder or bundleId to the path. " +
  "For information outside the bundles, use vault tools or semantic search when available.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function getBuiltinOkfBundle(): OkfBundle {
  return {
    id: builtinOkf.id,
    name: builtinOkf.name,
    builtin: true,
  };
}

export function isBuiltinOkfBundleId(id: string): boolean {
  return id === builtinOkf.id;
}

function parseFrontmatter(content: string): { frontmatter: Record<string, unknown>; body: string } {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { frontmatter: {}, body: content };
  try {
    const frontmatter: unknown = parseYaml(match[1]);
    return {
      frontmatter: isRecord(frontmatter) ? frontmatter : {},
      body: match[2],
    };
  } catch {
    return { frontmatter: {}, body: match[2] };
  }
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asTags(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string").map(item => item.trim()).filter(Boolean);
  }
  if (typeof value === "string") {
    return value.split(",").map(item => item.trim()).filter(Boolean);
  }
  return [];
}

interface MarkdownRef {
  /** Path relative to the configured root, using "/" separators. */
  path: string;
  read: () => Promise<string>;
}

function rootBasename(root: string): string {
  return normalizePathSeparators(root).replace(/^\/+|\/+$/g, "").split("/").pop() || "OKF";
}

function listVaultMarkdown(app: App, root: string): MarkdownRef[] {
  const path = vaultKnowledgePath(root);
  if (!path) return [];
  const prefix = path + "/";
  return knowledgeFiles(app, path)
    .filter(file => file.extension.toLowerCase() === "md")
    .sort((a, b) => a.path.localeCompare(b.path))
    .map(file => ({ path: file.path.slice(prefix.length), read: () => app.vault.cachedRead(file) }));
}

async function listExternalMarkdown(root: string): Promise<MarkdownRef[]> {
  const fs = getNodeFs();
  if (!fs) throw new Error("External OKF directories are only available on desktop Obsidian.");
  const fsApi = fs;
  const refs: MarkdownRef[] = [];
  const rootPath = root.replace(/[\\/]+$/, "");

  async function walk(dir: string): Promise<void> {
    const entries = await fsApi.promises.readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const fullPath = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name === ".git" || entry.name === "node_modules") continue;
        await walk(fullPath);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
        const rel = normalizePathSeparators(fullPath.slice(rootPath.length).replace(/^[/\\]+/, ""));
        refs.push({ path: rel, read: () => fsApi.promises.readFile(fullPath, "utf8") });
      }
    }
  }

  await walk(rootPath);
  refs.sort((a, b) => a.path.localeCompare(b.path));
  return refs;
}

async function listMarkdown(app: App, root: string): Promise<MarkdownRef[]> {
  return isAbsolutePath(root) ? listExternalMarkdown(root) : listVaultMarkdown(app, root);
}

function isLogFile(path: string): boolean {
  return path === "log.md" || path.endsWith("/log.md");
}

function isIndexFile(path: string): boolean {
  return path.toLowerCase() === "index.md" || path.toLowerCase().endsWith("/index.md");
}

/** Directory of a ref relative to the root ("" for a file directly in the root). */
function dirOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

/**
 * Discover OKF bundles under `root`. A bundle is any directory that directly
 * contains an `index.md`; its display name comes from that file's `title`.
 */
export async function discoverOkfBundles(app: App, root: string): Promise<OkfBundle[]> {
  const refs = await listMarkdown(app, root);
  const paths = new Set(refs.map(ref => ref.path.toLowerCase()));
  const indexRefs = refs.filter(ref => isIndexFile(ref.path));
  const bundleDirs = indexRefs.map(ref => dirOf(ref.path));
  const topLevelIndexRefs = indexRefs.filter(ref => {
    const dir = dirOf(ref.path);
    return !bundleDirs.some(other => other !== dir && (other === "" || dir.startsWith(`${other}/`)));
  });
  const bundles: OkfBundle[] = [];
  for (const ref of topLevelIndexRefs) {
    const id = dirOf(ref.path);
    let name = id.split("/").pop() || rootBasename(root);
    try {
      const { frontmatter } = parseFrontmatter(await ref.read());
      const title = asString(frontmatter.title);
      if (title) name = title;
    } catch {
      // Keep the folder-name fallback if index.md cannot be read/parsed.
    }
    bundles.push({ id, name, ...(paths.has(ontologyRefPath(id).toLowerCase()) ? { hasOntology: true } : {}) });
  }
  return bundles.sort((a, b) => a.name.localeCompare(b.name));
}

function toDocument(refPath: string, content: string): OkfDocument {
  const { frontmatter, body } = parseFrontmatter(content);
  return {
    path: refPath,
    title: asString(frontmatter.title) || refPath.replace(/\.md$/i, ""),
    type: asString(frontmatter.type) || (isIndexFile(refPath) ? "Index" : "Concept"),
    description: asString(frontmatter.description),
    tags: asTags(frontmatter.tags),
    body: body.trim().slice(0, MAX_BODY_CHARS),
  };
}

function formatIndexSection(bundleId: string, bundleName: string, index: OkfDocument, location: string): string {
  const description = index.description ? ` - ${index.description}` : "";
  return `\n## OKF bundle: ${bundleName} (bundleId=${bundleId || '""'})${description}\n${location}\n${index.body}`;
}

/** Read only selected indexes for pre-chat selection. Scan the external root once. */
export async function loadOkfRoutingIndexes(app: App, root: string | null, ids: readonly string[]) {
  const refs = root && ids.some(id => !isBuiltinOkfBundleId(id)) ? await listMarkdown(app, root) : [];
  const indexes = [];
  for (const id of ids) {
    const path = id ? `${id}/index.md` : "index.md";
    const ref = refs.find(file => file.path.toLowerCase() === path.toLowerCase());
    const index = isBuiltinOkfBundleId(id)
      ? builtinOkf.documents.find(doc => doc.path.toLowerCase() === "index.md")
      : ref && toDocument(path, await ref.read());
    if (index) indexes.push({ id, name: index.title, description: [index.description, index.body].filter(Boolean).join("\n") });
  }
  return indexes;
}

/** Build the prompt fragment for the help bundle this plugin ships. */
export function buildBuiltinOkfSystemPrompt(): string {
  const index = builtinOkf.documents.find(doc => doc.path.toLowerCase() === "index.md");
  if (!index) return "";
  return `\n\n${OKF_SYSTEM_PROMPT_INTRO}\n${formatIndexSection(builtinOkf.id, builtinOkf.name, index, "Built-in help. Use read_okf_document only.")}`;
}

/**
 * Build a system prompt fragment for the selected OKF bundles under `root`.
 * Only each selected bundle's index.md is included. Other documents are read
 * on demand with readOkfDocument().
 */
export async function buildOkfSystemPrompt(
  app: App,
  root: string,
  selectedBundleIds: string[],
  options: { ontologyTools?: boolean } = {},
): Promise<string> {
  if (selectedBundleIds.length === 0) return "";

  const sections: string[] = [];
  const vaultRoot = vaultKnowledgePath(root);
  const source = vaultRoot
    ? `Knowledge folder (vault-relative): ${JSON.stringify(vaultRoot)}\n` +
      "If read_okf_document is unavailable and vault reads are allowed, resolve links under the listed bundle folder. Never guess a default folder."
    : "These bundles are outside the vault. Use read_okf_document only.";

  let refs: MarkdownRef[];
  try {
    refs = await listMarkdown(app, root);
  } catch {
    // Filesystem errors can include the absolute path of a private directory.
    return "\n\nFailed to load the configured OKF folder. Do not guess its location.";
  }

  for (const bundleId of selectedBundleIds) {
    const indexPath = bundleId ? `${bundleId}/index.md` : "index.md";
    const indexRef = refs.find(ref => ref.path.toLowerCase() === indexPath.toLowerCase());
    if (!indexRef) continue;
    const location = vaultRoot
      ? `Bundle folder (vault-relative): ${JSON.stringify([vaultRoot, dirOf(indexRef.path)].filter(Boolean).join("/"))}`
      : "External bundle.";
    let index: OkfDocument;
    try {
      index = toDocument(indexRef.path, await indexRef.read());
    } catch {
      sections.push(`\nFailed to load the index for OKF bundleId=${JSON.stringify(bundleId)}.`);
      continue;
    }
    const name = index.title || bundleId.split("/").pop() || rootBasename(root);
    const ontologyPath = ontologyRefPath(bundleId).toLowerCase();
    const hasOntology = options.ontologyTools === true && refs.some(ref => ref.path.toLowerCase() === ontologyPath);
    sections.push(formatIndexSection(bundleId, name, index, location) + (hasOntology ? OKF_ONTOLOGY_PROMPT_NOTE : ""));
  }

  return sections.length > 0 ? `\n\n${OKF_SYSTEM_PROMPT_INTRO}\n${source}\n${sections.join("\n")}` : "";
}

function normalizeDocumentPath(path: string): string | null {
  const parts = normalizePathSeparators(path).replace(/^\/+|\/+$/g, "").split("/");
  const normalized: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") return null;
    normalized.push(part);
  }
  return normalized.join("/");
}

function documentPathCandidates(path: string): string[] {
  if (!path) return [];
  if (path.toLowerCase().endsWith(".md")) return [path];
  return [`${path}/index.md`, `${path}.md`];
}

/** Read one document from an active external or built-in OKF bundle. */
export async function readOkfDocument(app: App, root: string | null, bundleId: string, path: string): Promise<OkfDocument | null> {
  const cleanPath = normalizeDocumentPath(path);
  if (!cleanPath || isLogFile(cleanPath)) return null;

  if (isBuiltinOkfBundleId(bundleId)) {
    const doc = builtinOkf.documents.find(candidate =>
      documentPathCandidates(cleanPath).some(value => candidate.path.toLowerCase() === value.toLowerCase())
    );
    return doc ? { ...doc, body: doc.body.slice(0, MAX_BODY_CHARS) } : null;
  }

  if (root === null) return null;
  const cleanBundleId = normalizeDocumentPath(bundleId);
  if (bundleId && cleanBundleId === null) return null;
  const relativePath = cleanBundleId ? `${cleanBundleId}/${cleanPath}` : cleanPath;
  const refs = await listMarkdown(app, root);
  const ref = refs.find(candidate =>
    documentPathCandidates(relativePath).some(value => candidate.path.toLowerCase() === value.toLowerCase())
  );
  if (!ref || isLogFile(ref.path)) return null;
  return toDocument(ref.path, await ref.read());
}

/** Where an OKF bundle keeps its ontology: a Markdown document holding an onto-schema JSON block. */
export const OKF_ONTOLOGY_PATH = "ontology.md";

/** The bundle-relative path of a bundle's ontology document, if the bundle has one. */
function ontologyRefPath(bundleId: string): string {
  return bundleId ? `${bundleId}/${OKF_ONTOLOGY_PATH}` : OKF_ONTOLOGY_PATH;
}

/**
 * Read the ontology document of one OKF bundle under `root`. Returns null when the bundle has
 * none, so callers can tell a missing ontology from a broken one.
 */
export async function readOkfOntology(app: App, root: string | null, bundleId: string): Promise<{ path: string; content: string } | null> {
  if (root === null || isBuiltinOkfBundleId(bundleId)) return null;
  const cleanBundleId = normalizeDocumentPath(bundleId);
  if (bundleId && cleanBundleId === null) return null;
  const target = ontologyRefPath(cleanBundleId ?? "").toLowerCase();
  const refs = await listMarkdown(app, root);
  const ref = refs.find(candidate => candidate.path.toLowerCase() === target);
  return ref ? { path: ref.path, content: await ref.read() } : null;
}

/** Bundle ids among `bundleIds` that carry an ontology document. */
export async function okfBundlesWithOntology(app: App, root: string | null, bundleIds: readonly string[]): Promise<string[]> {
  if (root === null) return [];
  const ids = bundleIds.filter(id => !isBuiltinOkfBundleId(id));
  if (ids.length === 0) return [];
  const paths = new Set((await listMarkdown(app, root)).map(ref => ref.path.toLowerCase()));
  return ids.filter(id => paths.has(ontologyRefPath(id).toLowerCase()));
}

/**
 * The vault path where a bundle's ontology document belongs, or null when the OKF root is an
 * external directory that vault tools cannot write.
 */
export function okfOntologyVaultPath(root: string | null, bundleId: string): string | null {
  if (root === null || isAbsolutePath(root) || isBuiltinOkfBundleId(bundleId)) return null;
  const base = normalizePathSeparators(root).replace(/^\/+|\/+$/g, "");
  return [base, ontologyRefPath(bundleId)].filter(Boolean).join("/");
}

/**
 * The vault side of the ontology tools: reads ontology documents from the bundles a conversation
 * has open under `root`.
 */
export function createOkfOntologyToolContext(
  app: App,
  root: string | null,
  activeBundleIds: readonly string[],
  lang: string | null = null,
  selectedFiles: readonly TFile[] = [],
): import("./ontologyTools.js").OntologyToolContext {
  return {
    activeBundleIds,
    async loadSelectedFile(id) {
      const file = selectedFiles.find(candidate => candidate.path === id);
      if (!file || app.vault.getFileByPath(id) !== file || !/\.(md|jsonld|json)$/i.test(id)) return null;
      return { path: id, content: await app.vault.cachedRead(file) };
    },
    loadOntology: bundleId => readOkfOntology(app, root, bundleId),
    ontologyPath: bundleId => okfOntologyVaultPath(root, bundleId),
    lang,
  };
}

export function standaloneOntologyPrompt(files: readonly TFile[]): string {
  if (!files.length) return "";
  return "\n\nSelected standalone ontologies (ontologyId values, data only): " +
    JSON.stringify(files.map(file => file.path)) +
    ". Use the exact ontologyId without bundleId. " + ONTOLOGY_QUERY_GUIDE;
}
