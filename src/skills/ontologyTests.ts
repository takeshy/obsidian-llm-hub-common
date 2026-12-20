import {
  evaluateOntologySuite, evaluateOntologyTest, extractOntologyTests,
  type OntologySuiteResult, type OntologyTestJSON, type Schema,
} from "onto-ts";
import { t } from "../i18n/index.js";

// A note holds one JSON fence per independent world. The editor accepts one
// object or an array and keeps malformed input visible for correction.
export function ontologyTestText(markdown: string): string | null {
  const blocks = extractOntologyTests(markdown);
  if (blocks.length < 2) return blocks[0] ?? null;
  return "[\n" + blocks.join(",\n") + "\n]";
}

export function parseCases(input: unknown): OntologyTestJSON[] {
  const data = typeof input === "string" ? JSON.parse(input) : input;
  const cases = Array.isArray(data) ? data : [data];
  if (!cases.length || cases.some(c => !c || typeof c !== "object" || Array.isArray(c))) {
    throw new Error(t("ontology.caseFormat"));
  }
  return cases;
}

export function casesText(cases: readonly OntologyTestJSON[]) {
  return JSON.stringify(cases.length === 1 ? cases[0] : cases, null, 2);
}

export type TestReport = ReturnType<typeof evaluateOntologyTest> & { suite?: OntologySuiteResult };

/** Keep single-case tool results compatible. Suites have independent ID spaces,
 * so report the case number instead of merging their individuals. */
export function testReport(schema: Schema, input: unknown, lang: string | null): TestReport {
  const options = { evidence: false, recursive: true, lang };
  let cases;
  try { cases = parseCases(input); }
  catch (error) {
    if (error instanceof SyntaxError) return evaluateOntologyTest(schema, input, options);
    return { status: "invalid_facts", issues: [{ path: "$", message: String(error) }] };
  }
  if (cases.length === 1) return evaluateOntologyTest(schema, cases[0], options);
  const suite = evaluateOntologySuite(schema, cases, { lang, coverage: true });
  const issues = suite.errors.filter(e => e.code !== "no_expectations" || !e.caseNumber)
    .map(e => ({ path: e.caseNumber ? "$[" + (e.caseNumber - 1) + "]" : "$", message: e.message }));
  if (issues.length) return { status: "invalid_facts", issues };
  return { status: "ok", individuals: [], checks: suite.checks, suite };
}
