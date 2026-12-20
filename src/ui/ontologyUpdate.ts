import type { TFile, Vault } from "obsidian";
import { extractOntologyJSON, updateOntologyDocument, validateOntology } from "onto-ts";
import { ontologyTestText, parseCases, inlineDecisions, separateDecisions } from "../skills/ontologyTests.js";
import { tableBlock } from "../skills/decisionTable.js";
import { t } from "../i18n/index.js";

export interface OntologyTarget {
  file: TFile;
  path: string;
  before: string;
  markdown: boolean;
}

function stale(): never {
  throw new Error(t("ontology.stale"));
}

function unsupported(): never {
  throw new Error(t("ontology.unsafeTarget"));
}

// A draft supplies the new contents only. The destination must be a real ontology
// the user picked. Capture both identity and bytes for the later vault.process.
export async function readTarget(vault: Vault, file: TFile): Promise<OntologyTarget> {
  const path = file.path;
  if (vault.getFileByPath(path) !== file) stale();
  const before = await vault.read(file);
  if (vault.getFileByPath(path) !== file) stale();
  return ontologyTarget(file, before);
}

export function ontologyTarget(file: TFile, before: string): OntologyTarget {
  const path = file.path;
  const markdown = /\.md$/i.test(path);
  if (!/\.(?:md|jsonld|json)$/i.test(path) || !validateOntology(before).ok) unsupported();
  if (markdown) definitionRange(before);
  else if (!/^\s*[\[{]/.test(before)) unsupported();
  return { file, path, before, markdown };
}

// Do not let a second example masquerade as the definition being edited.
function definitionRange(source: string) {
  const fence = /^(```+|~~~+)[ \t]*(?:jsonld|json-ld|application\/ld\+json|json)[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*(?=\r?$)/gim;
  let rule: { start: number; end: number; after: number } | undefined;
  for (const match of source.matchAll(fence)) {
    if (extractOntologyJSON(match[0]) === null) continue;
    if (rule) unsupported();
    const start = match.index! + match[0].indexOf("\n") + 1;
    rule = { start, end: start + match[2].length, after: match.index! + match[0].length };
  }
  if (!rule || source.slice(rule.start, rule.end) !== extractOntologyJSON(source)) unsupported();
  return rule;
}

export function updatedDocument(target: OntologyTarget, raw: string, tests?: string, document?: string): string {
  const { before, markdown } = target;
  const eol = before.includes("\r\n") ? "\r\n" : "\n";
  const normalize = (text: string) => text.trim().replace(/\r?\n/g, eol);
  const incoming = document && tableBlock(document);
  if (incoming && !markdown) throw new Error(t("ontology.tableMarkdown"));
  if (!markdown) return before.replace(/\S[\s\S]*?(?=\s*$)/, () => normalize(raw));
  let next = before;
  if (tests && normalize(tests) !== normalize(ontologyTestText(before) ?? "")) {
    const checked = validateOntology(raw);
    if (!checked.ok) unsupported();
    const cases = parseCases(tests);
    if (ontologyTestText(before)) next = updateOntologyDocument(inlineDecisions(before), checked.schema, cases);
    else {
      const { after } = definitionRange(before);
      const insert = cases.map(c => ["", "", "```json", normalize(JSON.stringify(c, null, 2)), "```"].join(eol)).join("");
      next = before.slice(0, after) + insert + before.slice(after);
    }
    next = separateDecisions(next);
  }
  if (incoming) {
    const existing = tableBlock(next);
    const table = normalize(incoming[0]);
    if (!existing) next += eol + table + eol;
    else if (normalize(existing[0]) !== table) {
      next = next.slice(0, existing.index) + table + next.slice(existing.index + existing[0].length);
    }
  }
  // Retain original JSON-LD spelling, annotations and context on test-only edits.
  const { start, end } = definitionRange(next);
  return next.slice(0, start) + normalize(raw) + next.slice(end);
}

export async function overwriteOntology(vault: Vault, target: OntologyTarget, after: string) {
  const { file, path, before } = target;
  const check = () => {
    if (file.path !== path || vault.getFileByPath(path) !== file) stale();
  };
  check();
  await vault.process(file, current => {
    check();
    if (current !== before) stale();
    return after;
  });
}
