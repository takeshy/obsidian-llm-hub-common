import type { App } from "obsidian";
import { InconsistencyError, SchemaJSONError, worldFromFacts, type FactsJSON } from "onto-ts";
import { assertVaultToolFileAllowed, assertVaultToolPathAllowed, normalizeVaultScopePath } from "../../core/vaultScope.js";
import { getLocale } from "../../i18n/index.js";
import { decide, validateDocument } from "../../ontology-form/decisionTable.js";
import { ontologyConcepts } from "../ontologyOptions.js";
import type { ExecutionContext, WorkflowNode } from "../types.js";
import { replaceVariables } from "./utils.js";

function issuesText(issues: readonly { path: string; message: string }[]) {
  return issues.map(issue => `${issue.path}: ${issue.message}`).join("\n");
}

const PLACEHOLDER = /\{\{[\w.[\]]+(?::json)?\}\}/g;

function unresolved(variable: string) {
  return new Error(`Unresolved variable in ontology facts: ${variable}. `
    + "Use {{name}}, {{name.field}} or {{name[index]}} with letters, digits and underscores.");
}

// An unquoted placeholder must hold one complete JSON value. Reject fragments, even if
// they would fit into the template. Errors name the variable and never repeat its value.
function jsonValue(value: string, variable: string): string {
  if (!value.trim()) {
    throw new Error(`Variable ${variable} in ontology facts is empty. Omit the property when its value is unknown.`);
  }
  // LLM answers often wrap JSON in a code fence, which the json node accepts as well.
  for (const json of [value, /```(?:json)?\s*([\s\S]*?)```/.exec(value)?.[1]]) {
    if (json === undefined) continue;
    try { return JSON.stringify(JSON.parse(json)); } catch { /* try the fenced part, then report the variable */ }
  }
  throw new Error(`Variable ${variable} in ontology facts must hold one complete JSON value. `
    + "Put the placeholder in quotes to use it as text.");
}

// Interpolate strings as strings and unquoted placeholders as one complete JSON
// value. A quote or comma in a dialog response must never add another fact.
function expandFacts(template: string, context: ExecutionContext): FactsJSON {
  function resolve(token: string) {
    const variable = token.replace(":json}}", "}}");
    const value = replaceVariables(variable, context, 1);
    if (value === variable) throw unresolved(variable);
    return value;
  }
  try {
    const json = template.replace(/"(?:[^"\\]|\\.)*"|\{\{[\w.[\]]+(?::json)?\}\}|\{\{[^"]*?(?:\}\}|(?="|$))/g, token => {
      if (token.startsWith('"')) {
        const text = JSON.parse(token) as string;
        // Text left unexpanded would be compared as a fact and could refute a rule. Check the
        // template only, because braces inside a variable's value are ordinary text.
        if (text.replace(PLACEHOLDER, "").includes("{{")) throw unresolved(text.slice(text.indexOf("{{")));
        return JSON.stringify(text.replace(PLACEHOLDER, resolve));
      }
      if (token.replace(PLACEHOLDER, "")) throw unresolved(token);
      return jsonValue(resolve(token), token);
    });
    const input = JSON.parse(json) as unknown;
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new SyntaxError();
    return input as FactsJSON; // worldFromFacts validates the complete input.
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new Error("Ontology facts must be a JSON object with individuals");
  }
}

/** `record` receives the input for the log: first the facts template, then the facts that were judged. */
export async function handleOntologyNode(
  node: WorkflowNode, context: ExecutionContext, app: App, record?: (input: Record<string, unknown>) => void,
) {
  const props = node.properties;
  const path = replaceVariables(props.path, context).trim();
  const individual = replaceVariables(props.individual, context).trim();
  const input = { path, individual, concepts: props.concepts, facts: props.facts as unknown };
  record?.(input);
  const concepts = ontologyConcepts(props.concepts);
  if (!normalizeVaultScopePath(path) || !/\.(md|jsonld|json)$/i.test(path)) {
    throw new Error("Ontology path must point to a .md, .jsonld or .json file in the vault");
  }
  assertVaultToolPathAllowed(path, context.vaultToolAllowedFolders);
  const file = app.vault.getFileByPath(path);
  if (!file) throw new Error(`Ontology file not found: ${path}`);
  assertVaultToolFileAllowed(file, context.vaultToolAllowedFolders);

  const lang = getLocale();
  const doc = validateDocument(await app.vault.read(file), { lang, draft: true });
  if (!doc.ok) throw new Error(`Invalid ontology ${path}: ${issuesText(doc.issues)}`);
  for (const id of concepts) {
    if (!doc.schema.concepts.has(id)) throw new Error(`Unknown ontology concept: ${id}`);
  }

  // Always use the caller's facts. Embedded test cases belong to the document editor.
  const facts = expandFacts(props.facts, context);
  record?.({ ...input, facts });
  let snapshot;
  try {
    snapshot = worldFromFacts(doc.schema, facts).reason();
  } catch (error) {
    if (error instanceof SchemaJSONError) throw new Error(`Invalid ontology facts: ${issuesText(error.issuesFor({ lang }))}`);
    if (error instanceof InconsistencyError) {
      throw new Error("Inconsistent ontology facts: " + error.conflicts.map(c => c.toText({ lang })).join("\n"));
    }
    throw error;
  }
  if (!snapshot.hasRecord(individual)) throw new Error(`No ontology facts for individual: ${individual}`);

  const options = { concepts, lang, recursive: true };
  const rows = snapshot.report(individual, { ...options, evidence: false }).concepts;
  const matches = rows.filter(row => row.status === "entailed").map(row => row.concept);
  const selected = matches.length === 1 ? matches[0] : null;
  const status = matches.length ? "entailed" : rows.some(row => row.status === "unknown") ? "unknown" : "refuted";
  const route = concepts.length === 1 ? status : selected ?? (matches.length ? "ambiguous" : status);
  const result = {
    path, individual, status, route, selected, matches, concepts: rows,
    explanation: rows.map(row => row.explanation).join("\n"),
    missing: rows.flatMap(row => row.missing ?? []),
    citations: rows.flatMap(row => row.citations),
    nextQuestion: status === "unknown" ? snapshot.nextQuestion(individual, options) : null,
    ...(doc.policy ? { decision: decide(doc.policy, facts, individual, lang) } : {}),
  };
  if (props.saveTo) context.variables.set(props.saveTo, JSON.stringify(result));
  return result;
}
