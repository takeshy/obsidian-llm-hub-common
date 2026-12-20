import {
  evaluateFacts,
  type FactsJSON,
  summarizeOntology,
  type EvaluationResult,
  type OntologySummary,
  type Schema,
} from "onto-ts";
import { decide, validateDocument, type DocumentPolicy } from "./decisionTable.js";
import { ontologyTestText, parseCases, testReport, testDocument } from "./ontologyTests.js";
import type { ToolDefinition } from "../core/provider.js";

/** Both selected vault files and OKF bundles use the same reasoning engine. */
export const CLASSIFY_WITH_ONTOLOGY_TOOL_NAME = "classify_with_ontology";
export const DESCRIBE_ONTOLOGY_TOOL_NAME = "describe_ontology";
export const VALIDATE_ONTOLOGY_TOOL_NAME = "validate_ontology";

const FACTS_FORMAT =
  'JSON string. Start with {"individuals":{"i1":{"values":{}}}}. ' +
  'Use ASCII IDs matching ^[A-Za-z0-9_][A-Za-z0-9_-]*$ everywhere, including references and optional top-level same/different arrays of ID pairs. ' +
  'Use only concept and property names from this ontology. Put known properties under values (or notValues), with a scalar or array. ' +
  'Object properties reference another individual by ID. Dates use YYYY-MM-DD. ' +
  'Omit closed unless all links are known. It is an array of object property names only. Never close data properties. ' +
  'types and notTypes are arrays of known facts. Never assert the conclusion being tested.';

export const DESCRIBE_ONTOLOGY_TOOL: ToolDefinition = {
  name: DESCRIBE_ONTOLOGY_TOOL_NAME,
  description:
    "List the concepts and properties (with types and labels) of a selected ontology (provide ontologyId for a standalone file or bundleId for OKF), so you can write facts for classify_with_ontology.",
  parameters: {
    type: "object",
    properties: {
      bundleId: { type: "string", description: "For OKF only, use the active bundleId" },
      ontologyId: { type: "string", description: "For standalone ontologies only, copy a selected ontologyId exactly" },
    },
  },
};

export const CLASSIFY_WITH_ONTOLOGY_TOOL: ToolDefinition = {
  name: CLASSIFY_WITH_ONTOLOGY_TOOL_NAME,
  description:
    "Judge facts against a selected ontology (provide ontologyId for a standalone file or bundleId for OKF). Returns, per individual and concept, entailed / refuted / unknown with an explanation, the cited sources, and for unknown results the missing facts that would decide them. Use the final decisions when a decision table is present. A matching row can be overridden by another row. Ask for missing facts when the outcome is unknown.",
  parameters: {
    type: "object",
    properties: {
      bundleId: { type: "string", description: "For OKF only, use the active bundleId" },
      ontologyId: { type: "string", description: "For standalone ontologies only, copy a selected ontologyId exactly" },
      facts: { type: "string", description: FACTS_FORMAT },
      individuals: { type: "array", items: { type: "string" }, description: "Target IDs from facts.individuals. Keep related individuals in facts. Defaults to all IDs." },
      concepts: { type: "array", items: { type: "string" }, description: "Concept names to test for the target IDs. Defaults to all concepts in this ontology." },
    },
    required: ["facts"],
  },
};

export const VALIDATE_ONTOLOGY_TOOL: ToolDefinition = {
  name: VALIDATE_ONTOLOGY_TOOL_NAME,
  description:
    "Validate a compact ontology draft or JSON-LD and optionally test facts. Returns issues, warnings and a ready-to-save Markdown document containing OWL in JSON-LD. Save the returned document verbatim.",
  parameters: {
    type: "object",
    properties: {
      facts: { type: "string", description: "Optional test object or array of independent test objects saved in separate blocks. " + FACTS_FORMAT +
        ' Include expected results as a separate top-level map, e.g. "expected":{"i1":{"ConceptName":"unknown"}}. Use entailed, refuted or unknown. For decision tables preserve expectedDecisions keyed by individual, e.g. "expectedDecisions":{"i1":{"status":"decided","outcome":"express"}}. For unknown, conflict, notApplicable or noMatch, use a null outcome.' },
      ontology: { type: "string", description: "Use a compact onto-schema/1 JSON string for a new draft. Existing definitions can be JSON-LD or Markdown with a jsonld block." },
      bundleId: { type: "string", description: "Bundle the ontology is for; used to suggest where to save it" },
    },
    required: ["ontology"],
  },
};

export const ONTOLOGY_TOOLS: readonly ToolDefinition[] = [DESCRIBE_ONTOLOGY_TOOL, CLASSIFY_WITH_ONTOLOGY_TOOL, VALIDATE_ONTOLOGY_TOOL];

export function isOntologyToolName(name: string): boolean {
  return ONTOLOGY_TOOLS.some(tool => tool.name === name);
}

export interface OntologyToolContext {
  /** Bundles the conversation has open; others are refused. */
  activeBundleIds: readonly string[];
  /** Resolves only an explicitly selected file, never an arbitrary model-supplied path. */
  loadSelectedFile?(id: string): Promise<{ path: string; content: string } | null>;
  /** Read a bundle's ontology document. Null when the bundle has none. */
  loadOntology(bundleId: string): Promise<{ path: string; content: string } | null>;
  /** Vault path where a bundle's ontology belongs, when vault tools can write it. */
  ontologyPath?(bundleId: string): string | null;
  /** Language for concept labels in results. */
  lang?: string | null;
}

// Compiling an ontology is cheap but not free; chats call the tool repeatedly with the same document.
type Compiled = { schema: Schema; policy?: DocumentPolicy };
const compiled = new Map<string, Compiled>();
const MAX_CACHED = 8;

function compile(content: string, lang: string | null) {
  const cached = compiled.get(content);
  if (cached) return cached;
  const result = validateDocument(content, { lang });
  if (!result.ok) return { issues: result.issues };
  const entry = { schema: result.schema, policy: result.policy };
  if (compiled.size >= MAX_CACHED) compiled.delete(compiled.keys().next().value as string);
  compiled.set(content, entry);
  return entry;
}

function parseFacts(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch (error) {
    return { __error: `facts is not valid JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
}

function strings(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every(v => typeof v === "string") && value.length > 0 ? value : undefined;
}

function allowedClosedProperties(properties: OntologySummary["properties"]): string[] {
  return properties.filter(p => p.type === "object").map(p => p.name);
}

// Preserve the engine's errors. Dropping an unfamiliar property or assertion can change the verdict.
function withFactGuidance(schema: Schema, result: EvaluationResult) {
  if (result.status !== "invalid_facts") return result;
  const { concepts, properties } = summarizeOntology(schema);
  return {
    ...result,
    retry: {
      instruction: "Fix the reported fields for this ontology only. Do not repeat unchanged input or invent missing facts.",
      factsFormat: FACTS_FORMAT,
      concepts: concepts.map(c => c.name),
      properties: Object.fromEntries(properties.map(p => [p.name, p.type])),
      allowedClosedProperties: allowedClosedProperties(properties),
    },
  };
}

async function loadSchema(ctx: OntologyToolContext, bundleId: unknown, ontologyId: unknown): Promise<(Compiled & { path: string }) | { error: string; issues?: unknown }> {
  let doc;
  if (ontologyId != null) {
    if (bundleId != null) return { error: "Specify either ontologyId or bundleId, not both." };
    if (typeof ontologyId !== "string" || !(doc = await ctx.loadSelectedFile?.(ontologyId))) {
      return { error: "Ontology is not selected or no longer available." };
    }
  } else {
    if (typeof bundleId !== "string") return { error: "ontologyId or bundleId is required" };
    if (!ctx.activeBundleIds.includes(bundleId)) return { error: `OKF bundle is not active: bundleId=${bundleId}` };
    doc = await ctx.loadOntology(bundleId);
    if (!doc) return { error: `OKF bundle has no ontology (ontology.md): bundleId=${bundleId}. Answer from the bundle documents, or compile one with the okf-ontology skill.` };
  }
  try {
    const parsed = compile(doc.content, ctx.lang ?? null);
    if ("issues" in parsed) return { error: `Invalid ontology: ${doc.path}`, issues: parsed.issues };
    return { ...parsed, path: doc.path };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/** Run one of the ontology tools. Errors come back as `{ error }` results, never as exceptions. */
export async function executeOntologyTool(
  name: string,
  args: Record<string, unknown>,
  ctx: OntologyToolContext,
): Promise<Record<string, unknown>> {
  const lang = ctx.lang ?? null;
  if (name === VALIDATE_ONTOLOGY_TOOL_NAME) {
    if (typeof args.ontology !== "string" || !args.ontology.trim()) return { error: "ontology is required" };
    const result = validateDocument(args.ontology, { draft: true, lang });
    if (!result.ok) return { valid: false, issues: result.issues };
    const bundleId = typeof args.bundleId === "string" ? args.bundleId : null;
    const suggestedPath = bundleId !== null && ctx.activeBundleIds.includes(bundleId) ? ctx.ontologyPath?.(bundleId) ?? null : null;
    const input = args.facts ?? ontologyTestText(args.ontology);
    const facts = parseFacts(input);
    const test: ReturnType<typeof testReport> | undefined = facts && typeof facts === "object" && "__error" in facts
      ? { status: "invalid_facts", issues: [{ path: "$", message: String(facts.__error) }] }
      : input != null ? testReport(result.schema, facts, lang, result.policy) : undefined;
    return {
      valid: true,
      ...(test ? { test: withFactGuidance(result.schema, test) } : {}),
      warnings: result.lint,
      summary: result.summary,
      document: testDocument(result.schema, test && test.status !== "invalid_facts" ? { facts: parseCases(facts) } : {}),
      ...(suggestedPath ? { suggestedPath } : {}),
    };
  }

  const loaded = await loadSchema(ctx, args.bundleId, args.ontologyId)
    .catch(() => ({ error: "Cannot read the selected ontology. Check the file and select it again." }));
  if ("error" in loaded) return loaded;
  if (name === DESCRIBE_ONTOLOGY_TOOL_NAME) {
    const summary = summarizeOntology(loaded.schema, lang);
    return {
      ontology: loaded.path, ...summary,
      ...(loaded.policy ? { decisionTable: loaded.policy.table } : {}),
      factsFormat: FACTS_FORMAT, allowedClosedProperties: allowedClosedProperties(summary.properties),
    };
  }
  if (name === CLASSIFY_WITH_ONTOLOGY_TOOL_NAME) {
    const facts = parseFacts(args.facts);
    if (facts && typeof facts === "object" && "__error" in facts) return { error: (facts as { __error: string }).__error };
    const individuals = strings(args.individuals);
    const concepts = strings(args.concepts);
    const unknownConcepts = concepts?.filter(c => !loaded.schema.concepts.has(c)) ?? [];
    if (unknownConcepts.length > 0) {
      return { error: `Unknown concepts: ${unknownConcepts.join(", ")}`, concepts: [...loaded.schema.concepts.keys()] };
    }
    const result = evaluateFacts(loaded.schema, facts, {
      evidence: false, recursive: true,
      lang,
      ...(individuals ? { individuals } : {}),
      ...(concepts ? { concepts } : {}),
    });
    const policy = loaded.policy;
    if (policy && result.status === "ok") {
      try {
        const decisions = result.individuals.map(item => decide(policy, facts as FactsJSON, item.individual, lang));
        return { ontology: loaded.path, ...result, decisions };
      } catch (error) {
        return { error: String(error) };
      }
    }
    return { ontology: loaded.path, ...withFactGuidance(loaded.schema, result) };
  }
  return { error: `Unknown ontology tool: ${name}` };
}
