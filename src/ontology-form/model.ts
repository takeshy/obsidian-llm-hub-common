import { DecisionForm, formSubjects, renderDecisionReport,
  type FormAnswers, type Citation, type Schema } from "onto-ts";
import { outsideTaxPeriod, validateAnswers } from "./jpTax.js";
import { policies, type FormTest } from "./decisionTable.js";

export interface Judgement {
  concept: string;
  label: string;
  status: "entailed" | "refuted" | "unknown";
  explanation: string;
  citations: readonly Citation[];
  /** Fields whose answers would decide an unknown judgement. Keys are `group/property` or `property`. */
  missing: string[];
  /** Missing facts the form cannot ask (relations, closures, memberships). */
  otherNeeds: string[];
}

export function conceptLabel(schema: Schema, name: string, lang: string): string {
  const meta = schema.conceptMeta(name);
  return meta.label(lang) ?? meta.label() ?? name;
}

/** Decision rows are alternative outcomes for one subject, never independent questions. */
export function subjectConcepts(schema: Schema): string[] {
  const policy = policies.get(schema);
  const subjects = formSubjects(schema).filter(name => !policy?.table.rows.some(row => row.id === name));
  if (policy && !subjects.includes(policy.table.subject)) subjects.unshift(policy.table.subject);
  return subjects.filter(name => name === policy?.table.subject || ruleForm(schema, name).layout().fields.length > 0);
}

export function judgementsOf(schema: Schema, concept: string): string[] {
  const names = schema.conceptMeta(concept).axioms.length ? [concept]
    : schema.descendantsOf(concept).filter(name => schema.conceptMeta(name).axioms.length > 0);
  const policy = policies.get(schema);
  if (policy?.table.subject === concept) return [...new Set([...names, ...policy.table.rows.map(row => row.id)])];
  return names;
}

export function ruleForm(schema: Schema, concept: string, lang = "en"): DecisionForm {
  return new DecisionForm(schema, concept, { lang, judgements: judgementsOf(schema, concept) });
}

export function evaluateForm(form: DecisionForm, input: FormAnswers, emptyRows: readonly string[] = [],
  cached?: ReturnType<DecisionForm["evaluate"]>) {
  validateAnswers(form.schema, input, form.lang);
  const report = cached ?? form.evaluate(input);
  const layout = form.layout(input, emptyRows);
  const policy = policies.get(form.schema);
  const decision = policy?.table.subject === form.concept
    ? policy.evaluate(report.facts, form.individual, { lang: form.lang }) : undefined;
  const owners = new Map(layout.groups.map(group => [group.individual, group.key]));
  const results: Judgement[] = report.concepts.map(entry => {
    const missing = new Set<string>();
    const other = new Set<string>();
    for (const q of report.questions) {
      if (!q.concepts.includes(entry.concept)) continue;
      const parent = owners.get(q.individual);
      const key = (parent ? parent + "/" : "") + (q.kind === "membership" ? "@type/" + q.concept
        : q.kind === "closure" ? "@closed/" + q.property : q.property);
      if (layout.byKey.has(key)) {
        if (input[key] === undefined || q.multiple) missing.add(key);
      } else if (layout.groups.some(g => g.key === key)) {
        for (const field of report.missing) {
          if (field.startsWith(key + "/") || field.startsWith(key + "[") ||
            field === (parent ? parent + "/" : "") + "@closed/" + q.property) missing.add(field);
        }
      } else other.add(q.question);
    }
    return {
      concept: entry.concept, label: entry.label ?? entry.concept, status: entry.status,
      explanation: entry.explanation, citations: entry.citations, missing: [...missing], otherNeeds: [...other],
    };
  });
  // Use the same partition for presentation and export. Preserve raw classifications in tests.
  const outside = new Set(results.filter(r => outsideTaxPeriod(form.schema, r.concept, { values: input })).map(r => r.concept));
  const markdown = () => {
    const concepts = report.concepts.filter(c => !outside.has(c.concept));
    const summary = renderDecisionReport({ ...report, concepts }, { lang: form.lang, facts: report.facts, decision });
    if (!outside.size) return summary;
    const title = form.lang.startsWith("ja") ? "対象期間外（" + outside.size + "件）" : "Outside the selected period (" + outside.size + ")";
    const excluded = report.concepts.filter(c => outside.has(c.concept)).map(c => {
      const sources = c.citations.map(s => s.title || s.id).join(", ");
      return [c.label || c.concept, sources].filter(Boolean).join(" · ").replace(/[\r\n]+/g, " ");
    });
    return summary + "\n## " + title + "\n\n" + excluded.map(line => "    " + line).join("\n") + "\n";
  };
  return {
    results, decision, layout, outside, markdown,
    test: (): FormTest => ({
      ...report.facts,
      ...(decision && { expectedDecisions: { [form.individual]: { status: decision.status, outcome: decision.outcome } } }),
      expected: { [form.individual]: Object.fromEntries(results.map(r => [r.concept, r.status])) },
    }),
  };
}
