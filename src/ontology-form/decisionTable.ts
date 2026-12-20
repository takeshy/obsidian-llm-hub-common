import { compileDecisionTable, schemaFromJSON, schemaToJSON, type DecisionStatus, type DecisionTable, type Schema, validateOntology, summarizeOntology, type OntologyTestJSON } from "onto-ts";

export const policies = new WeakMap<Schema, DocumentPolicy>();

export function tableBlock(markdown: string) {
  return /^(```+|~~~+)[ \t]*decision-table[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*\r?$/im.exec(markdown);
}

/**
 * Call only after validating the complete Markdown document. onto-ts 1.0 validates
 * embedded tables but exposes evaluate() only on the public compiler. Studio exports
 * the row predicates as well, so remove those validated predicates before compiling.
 */
export function documentPolicy(markdown: string, schema: Schema) {
  const block = tableBlock(markdown);
  if (!block) return;
  const table = JSON.parse(block[2]) as DecisionTable;
  const ids = new Set(table.rows.map(row => row.id));
  const base = schemaToJSON(schema);
  const concepts = Object.fromEntries(Object.entries(base.concepts).filter(([name]) => !ids.has(name)));
  const policy = { table, ...compileDecisionTable(schemaFromJSON({ ...base, concepts }), table) };
  policies.set(policy.schema, policy);
  return policy;
}

export type DocumentPolicy = NonNullable<ReturnType<typeof documentPolicy>>;

export type FinalDecision = { status: DecisionStatus; outcome: string | null };
export type FormTest = OntologyTestJSON & { expectedDecisions?: Record<string, FinalDecision> };

/** Keep application-level assertions out of the engine's strict facts format. */
export function engineCase({ expectedDecisions, ...test }: FormTest): OntologyTestJSON {
  return test;
}

export function decide(policy: DocumentPolicy, input: FormTest, id: string, lang: string | null) {
  const { expected, ...facts } = engineCase(input);
  const { status, outcome, selected, pending } = policy.evaluate(facts, id, { lang });
  return { individual: id, status, outcome, selected, pending };
}

export type Decision = ReturnType<typeof decide>;

export function validateDocument(content: string, options: Parameters<typeof validateOntology>[1] = {}) {
  const result = validateOntology(content, options);
  if (!result.ok) return result;
  try {
    const policy = documentPolicy(content, result.schema);
    if (!policy) return { ...result, policy };
    return { ...result, schema: policy.schema, policy, summary: summarizeOntology(policy.schema, options.lang) };
  } catch (e) {
    return { ok: false as const, issues: [{ path: "decision-table", message: String(e) }] };
  }
}
