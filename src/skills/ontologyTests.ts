import {
  evaluateOntologySuite, evaluateOntologyTest, extractOntologyTests, ontologyDocument,
  type OntologySuiteResult, type Schema,
} from "onto-ts";
import { decide, engineCase, policies, type FormTest, type FinalDecision, type Decision, type DocumentPolicy } from "./decisionTable.js";
import { t } from "../i18n/index.js";

// A note holds one JSON fence per independent world. The editor accepts one
// object or an array and keeps malformed input visible for correction.
export function ontologyTestText(markdown: string): string | null {
  let blocks;
  try { blocks = extractOntologyTests(inlineDecisions(markdown)); }
  catch (error) { return String(error); }
  if (blocks.length < 2) return blocks[0] ?? null;
  return "[\n" + blocks.join(",\n") + "\n]";
}

export function parseCases(input: unknown): FormTest[] {
  const data = typeof input === "string" ? JSON.parse(input) : input;
  const cases = Array.isArray(data) ? data : [data];
  if (!cases.length || cases.some(c => !c || typeof c !== "object" || Array.isArray(c))) {
    throw new Error(t("ontology.caseFormat"));
  }
  return cases;
}

export function casesText(cases: readonly FormTest[]) {
  return JSON.stringify(cases.length === 1 ? cases[0] : cases, null, 2);
}

// Core onto-ts accepts only its standard test fields. Keep the extension adjacent
// to its own test so moving or duplicating a whole case preserves the association.
const jsonFence = /^(```+|~~~+)[ \t]*json[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*(?=\r?$)/gim;
const withDecision = /^(```+|~~~+)[ \t]*json[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*(?=\r?$)(?:(?:\r?\n[ \t]*)+(```+|~~~+)[ \t]*decision-expected[ \t]*\r?\n([\s\S]*?)\r?\n\3[ \t]*(?=\r?$))?/gim;
const decisionFence = /^(?:```+|~~~+)[ \t]*decision-expected[ \t]*\r?$/im;
const stringify = (value: unknown, eol: string) => JSON.stringify(value, null, 2).replace(/\n/g, eol);

export function inlineDecisions(markdown: string) {
  if (!decisionFence.test(markdown)) return markdown;
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const result = markdown.replace(withDecision, (full, fence, body, _meta, expectations) => {
    if (!_meta) return full;
    const test = JSON.parse(body);
    if (!test?.individuals || "expectedDecisions" in test) throw new Error(t("ontology.decisionBlockInvalid"));
    const data = { ...test, expectedDecisions: JSON.parse(expectations) };
    return [fence + "json", stringify(data, eol), fence].join(eol);
  });
  if (decisionFence.test(result)) throw new Error(t("ontology.decisionBlockInvalid"));
  return result;
}

export function separateDecisions(markdown: string) {
  if (!markdown.includes('"expectedDecisions"')) return markdown;
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  return markdown.replace(jsonFence, (full, fence, body) => {
    if (!body.includes('"expectedDecisions"') || !extractOntologyTests(full).length) return full;
    const { expectedDecisions, ...test } = JSON.parse(body);
    if (expectedDecisions === undefined) return full;
    return [fence + "json", stringify(test, eol), fence, "", fence + "decision-expected",
      stringify(expectedDecisions, eol), fence].join(eol);
  });
}

export function testDocument(...args: Parameters<typeof ontologyDocument>) {
  return separateDecisions(ontologyDocument(...args));
}

export interface DecisionCheck {
  caseNumber: number;
  individual: string;
  expected: FinalDecision;
  actual: FinalDecision;
  match: boolean;
}

function compareDecisions(cases: readonly FormTest[], policy: DocumentPolicy | undefined, lang: string | null) {
  const checks: DecisionCheck[] = [];
  for (const [index, test] of cases.entries()) {
    const entries = test.expectedDecisions;
    if (entries === undefined) continue;
    const invalid = () => new Error("#" + (index + 1) + " · " + t("ontology.decisionExpectedInvalid"));
    if (!policy || !entries || typeof entries !== "object" || Array.isArray(entries) || !Object.keys(entries).length) throw invalid();
    for (const [id, expected] of Object.entries(entries)) {
      if (!Object.prototype.hasOwnProperty.call(test.individuals ?? {}, id) || !expected ||
        !["decided", "unknown", "notApplicable", "conflict", "noMatch"].includes(expected.status) ||
        (expected.status === "decided" ? typeof expected.outcome !== "string" : expected.outcome !== null)) throw invalid();
      const { status, outcome } = decide(policy, test, id, lang);
      checks.push({ caseNumber: index + 1, individual: id, expected, actual: { status, outcome },
        match: status === expected.status && outcome === expected.outcome });
    }
  }
  return checks;
}

function totals(checks: readonly { expected: string; actual: string }[], decisionChecks: DecisionCheck[]) {
  const total = checks.length + decisionChecks.length;
  const passed = checks.filter(c => c.expected === c.actual).length + decisionChecks.filter(c => c.match).length;
  return { decisionChecks, total, passed, failed: total - passed };
}

export function evaluateCases(schema: Schema, cases: FormTest[], lang: string | null, policy = policies.get(schema)) {
  const suite = evaluateOntologySuite(schema, cases.map(engineCase), { lang, coverage: true });
  const decisions = compareDecisions(cases, policy, lang);
  const errors = suite.errors.filter(e => e.code !== "no_expectations" || !decisions.some(d => d.caseNumber === e.caseNumber));
  return { ...suite, errors, ...totals(suite.checks, decisions) };
}

export type TestReport = ReturnType<typeof evaluateOntologyTest> & {
  suite?: OntologySuiteResult & ReturnType<typeof totals>;
  decisions?: (Decision & { caseNumber?: number })[];
  decisionChecks?: DecisionCheck[];
  passed?: number;
  failed?: number;
  total?: number;
};

/** Single-case tool reports retain their full proof. Suites have independent ID spaces. */
export function testReport(schema: Schema, input: unknown, lang: string | null, policy = policies.get(schema)): TestReport {
  const options = { evidence: false, recursive: true, lang };
  let cases;
  try { cases = parseCases(input); }
  catch (error) {
    if (error instanceof SyntaxError) return evaluateOntologyTest(schema, input, options);
    return { status: "invalid_facts", issues: [{ path: "$", message: String(error) }] };
  }
  try {
    if (cases.length === 1) {
      const result = evaluateOntologyTest(schema, engineCase(cases[0]), options);
      if (result.status !== "ok") return result;
      const checks = compareDecisions(cases, policy, lang);
      if (!policy) return result;
      return { ...result, ...totals(result.checks ?? [], checks),
        decisions: result.individuals.map(item => decide(policy, cases[0], item.individual, lang)) };
    }
    const suite = evaluateCases(schema, cases, lang, policy);
    const issues = suite.errors.filter(e => e.code !== "no_expectations" || !e.caseNumber)
      .map(e => ({ path: e.caseNumber ? "$[" + (e.caseNumber - 1) + "]" : "$", message: e.message }));
    if (issues.length) return { status: "invalid_facts", issues };
    const report = { status: "ok" as const, individuals: [], checks: suite.checks, suite };
    if (!policy) return report;
    const decisions = cases.flatMap((test, i) => Object.keys(test.individuals).map(id =>
      ({ ...decide(policy, test, id, lang), caseNumber: i + 1 })));
    return { ...report, decisions };
  } catch (error) {
    return { status: "invalid_facts", issues: [{ path: "decision-table", message: String(error) }] };
  }
}
