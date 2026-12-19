import {
  evaluateFacts,
  extractOntologyJSON,
  ontologyDocument,
  schemaFromJSON,
  SchemaJSONError,
  summarizeOntology,
  validateOntology,
  type Schema,
} from "onto-ts";
import type { ToolDefinition } from "../core/provider.js";

/**
 * Tools that let a model judge facts against an OKF bundle's ontology instead of reasoning out
 * the rules itself. The ontology is a Markdown document in the bundle (ontology.md) holding an
 * onto-schema JSON block; onto-ts runs it, so the same facts always get the same answer, and
 * every answer cites the bundle's sources.
 */
export const CLASSIFY_WITH_ONTOLOGY_TOOL_NAME = "classify_with_ontology";
export const DESCRIBE_ONTOLOGY_TOOL_NAME = "describe_ontology";
export const VALIDATE_ONTOLOGY_TOOL_NAME = "validate_ontology";

const FACTS_FORMAT =
  'JSON object: {"individuals": {"<id>": {"types": ["Concept"], "notTypes": ["Concept"], "values": {"property": value or [values]}, "notValues": {...}, "closed": ["property"]}}, "same": [["a","b"]], "different": [["a","b"]]}. Object properties take the id of another individual. Dates are "YYYY-MM-DD".';

export const DESCRIBE_ONTOLOGY_TOOL: ToolDefinition = {
  name: DESCRIBE_ONTOLOGY_TOOL_NAME,
  description:
    "List the concepts and properties (with types and labels) of an active OKF bundle's ontology, so you can write facts for classify_with_ontology.",
  parameters: {
    type: "object",
    properties: {
      bundleId: { type: "string", description: "bundleId shown next to the OKF bundle heading in the system prompt" },
    },
    required: ["bundleId"],
  },
};

export const CLASSIFY_WITH_ONTOLOGY_TOOL: ToolDefinition = {
  name: CLASSIFY_WITH_ONTOLOGY_TOOL_NAME,
  description:
    "Judge facts against an active OKF bundle's ontology. Returns, per individual and concept, entailed / refuted / unknown with an explanation, the cited sources, and for unknown results the missing facts that would decide them. Use it instead of applying the bundle's rules yourself; ask the user for the missing facts it reports.",
  parameters: {
    type: "object",
    properties: {
      bundleId: { type: "string", description: "bundleId shown next to the OKF bundle heading in the system prompt" },
      facts: { type: "string", description: FACTS_FORMAT },
      individuals: { type: "array", items: { type: "string" }, description: "Individuals to report. Defaults to every individual in facts." },
      concepts: { type: "array", items: { type: "string" }, description: "Concepts to report. Defaults to every concept." },
    },
    required: ["bundleId", "facts"],
  },
};

export const VALIDATE_ONTOLOGY_TOOL: ToolDefinition = {
  name: VALIDATE_ONTOLOGY_TOOL_NAME,
  description:
    "Check an onto-schema JSON ontology (or a Markdown document containing it). Returns every error with its JSON path, lint warnings, and when valid the Markdown document to save as the bundle's ontology.md.",
  parameters: {
    type: "object",
    properties: {
      ontology: { type: "string", description: "The onto-schema/1 JSON, or Markdown containing it in a ```json block" },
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
  /** Read a bundle's ontology document. Null when the bundle has none. */
  loadOntology(bundleId: string): Promise<{ path: string; content: string } | null>;
  /** Vault path where a bundle's ontology belongs, when vault tools can write it. */
  ontologyPath?(bundleId: string): string | null;
  /** Language for concept labels in results. */
  lang?: string | null;
}

// Compiling an ontology is cheap but not free; chats call the tool repeatedly with the same document.
const compiled = new Map<string, Schema>();
const MAX_CACHED = 8;

function compile(content: string): Schema {
  const cached = compiled.get(content);
  if (cached) return cached;
  const json = content.trimStart().startsWith("{") ? content : extractOntologyJSON(content);
  if (json === null) throw new SchemaJSONError([{ path: "$", message: "No onto-schema/1 JSON block found in the ontology document" }]);
  const schema = schemaFromJSON(json);
  if (compiled.size >= MAX_CACHED) compiled.delete(compiled.keys().next().value as string);
  compiled.set(content, schema);
  return schema;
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

async function loadSchema(ctx: OntologyToolContext, bundleId: unknown): Promise<{ schema: Schema; path: string } | { error: string; issues?: unknown }> {
  if (typeof bundleId !== "string") return { error: "bundleId is required" };
  if (!ctx.activeBundleIds.includes(bundleId)) return { error: `OKF bundle is not active: bundleId=${bundleId}` };
  const doc = await ctx.loadOntology(bundleId);
  if (!doc) {
    return { error: `OKF bundle has no ontology (ontology.md): bundleId=${bundleId}. Answer from the bundle documents, or compile one with the okf-ontology skill.` };
  }
  try {
    return { schema: compile(doc.content), path: doc.path };
  } catch (error) {
    if (error instanceof SchemaJSONError) return { error: `The bundle's ontology is invalid: ${doc.path}`, issues: error.issues };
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
    const result = validateOntology(args.ontology);
    if (!result.ok) return { valid: false, issues: result.issues };
    const json = args.ontology.trimStart().startsWith("{") ? args.ontology : extractOntologyJSON(args.ontology)!;
    const bundleId = typeof args.bundleId === "string" ? args.bundleId : null;
    const suggestedPath = bundleId !== null ? ctx.ontologyPath?.(bundleId) ?? null : null;
    return {
      valid: true,
      warnings: result.lint,
      summary: summarizeOntology(result.schema, lang),
      document: ontologyDocument(JSON.parse(json)),
      ...(suggestedPath ? { suggestedPath } : {}),
    };
  }

  const loaded = await loadSchema(ctx, args.bundleId);
  if ("error" in loaded) return loaded;
  if (name === DESCRIBE_ONTOLOGY_TOOL_NAME) {
    return { ontology: loaded.path, ...summarizeOntology(loaded.schema, lang), factsFormat: FACTS_FORMAT };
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
      evidence: false,
      lang,
      ...(individuals ? { individuals } : {}),
      ...(concepts ? { concepts } : {}),
    });
    return { ontology: loaded.path, ...result };
  }
  return { error: `Unknown ontology tool: ${name}` };
}
