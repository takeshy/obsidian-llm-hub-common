import { useEffect, useMemo, useState } from "preact/hooks";
import {
  answerQuestion, evaluateOntologySuite, evaluateOntologyTest, generateBoundaryTests, worldFromFacts,
  type OntologyTestJSON, type Schema, type ClassificationStatus, type FactNeed,
} from "onto-ts";
import { t, getLocale } from "../i18n/index.js";
import { casesText, parseCases } from "../skills/ontologyTests.js";
import { OntologyCases } from "./OntologyCases.js";

type Row = { caseNumber: number; individual: string; concept: string; label: string;
  actual: ClassificationStatus; expected?: ClassificationStatus };
const keyOf = (row: Row) => JSON.stringify([row.caseNumber, row.individual, row.concept]);

function calculate(schema: Schema, text: string, lang: string) {
  try {
    const cases = text.trim() ? parseCases(text) : [];
    const suite = evaluateOntologySuite(schema, cases, { lang, coverage: true });
    const errors = suite.errors.filter(e => e.code !== "no_expectations");
    if (errors.length) return { error: errors.map(e => "#" + e.caseNumber + " " + e.message).join("\n") };
    const rows: Row[] = [...suite.checks];
    // Also let users inspect individuals without assertions, such as a related
    // customer. These rows have no expectation and do not count as passes.
    for (const [i, test] of cases.entries()) {
      const caseNumber = i + 1;
      if (Object.keys(test.individuals).every(id => test.expected?.[id])) continue;
      const result = evaluateOntologyTest(schema, test, { lang, evidence: false, missing: false });
      if (result.status !== "ok") continue;
      for (const item of result.individuals) {
        if (test.expected?.[item.individual]) continue;
        for (const c of item.concepts) {
          rows.push({ caseNumber, individual: item.individual, concept: c.concept, label: c.label || c.concept, actual: c.status });
        }
      }
    }
    return { cases, suite, rows: rows.sort((a, b) => a.caseNumber - b.caseNumber) };
  } catch (error) { return { error: String(error) }; }
}

export function OntologyNeeds({ needs }: { needs: readonly FactNeed[] }) {
  if (!needs.length) return null;
  return <ul>{needs.map((m, i) => <li key={i}>{m.message}
    {!!m.needs?.length && <OntologyNeeds needs={m.needs} />}
    {m.options?.map((group, n) => <OntologyNeeds key={n} needs={group} />)}
    {!!m.alternatives?.length && <OntologyNeeds needs={m.alternatives} />}
  </li>)}</ul>;
}

function Proof({ schema, test, row }: { schema: Schema; test: OntologyTestJSON; row: Row }) {
  const { individual, concept } = row;
  const lang = getLocale();
  const { snap, report, question } = useMemo(() => {
    const { expected, ...facts } = test;
    const snap = worldFromFacts(schema, facts).reason();
    const opts = { lang, concepts: [concept], recursive: true, evidence: false };
    return { snap, report: snap.report(individual, opts).concepts[0], question: snap.nextQuestion(individual, opts) };
  }, [schema, test, individual, concept, lang]);
  const [answer, setAnswer] = useState("");
  const [preview, setPreview] = useState("");
  useEffect(() => { setAnswer(""); setPreview(""); }, [snap]);
  const change = (v: string) => { setAnswer(v); setPreview(""); };
  function tryAnswer() {
    if (!question || !answer.trim()) return;
    try {
      const value = question.type === "integer" ? Number(answer) : question.type === "boolean" ? answer === "true" : answer;
      const status = answerQuestion(snap, question, value).status(individual, concept);
      setPreview(t("ontology." + status) + " · " + t("ontology.trialOnly"));
    } catch (error) { setPreview(String(error)); }
  }
  return <section className="ontology-proof">
    <strong>{t("ontology.details")} · {individual} / {row.label}</strong>
    {question && <div className="ontology-question">
      <label>{question.question}
        {question.choices ? <select value={answer} onChange={e => change(e.currentTarget.value)}>
          <option value="">—</option>
          {question.choices.map(v => <option key={String(v)} value={String(v)}>{String(v)}</option>)}
        </select> : <input type={question.type === "integer" ? "number" : question.type === "date" ? "date" : "text"}
          value={answer} onInput={e => change(e.currentTarget.value)} />}
      </label>
      <button disabled={!answer.trim()} onClick={tryAnswer}>{t("ontology.trial")}</button>
      {preview && <div role="status">{preview}</div>}
    </div>}
    <p>{report.explanation}</p>
    {!!report.missing?.length && <OntologyNeeds needs={report.missing.filter(m =>
      m.needs?.length || m.options?.length || m.alternatives?.length || !report.explanation.includes(m.message))} />}
    {report.factSources?.map(s => <div key={s.id}>{t("ontology.factSource")} · {s.name}</div>)}
    {report.citations.map(s => <div key={s.id}>{t("ontology.source")} · {s.title || s.id} {s.resource}</div>)}
  </section>;
}

interface Props {
  schema: Schema;
  text: string;
  initial: string;
  loaded: boolean;
  hint?: string;
  onChange(text: string): void;
  onEdit(): boolean;
  reset(): void;
  children: preact.ComponentChildren;
}

export function OntologyStudio({ schema, text, initial, loaded, hint, onChange, onEdit, reset, children }: Props) {
  const [tab, setTab] = useState<"diagram" | "cards" | "json">("diagram");
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");
  const [run, setRun] = useState(0);
  const lang = getLocale();
  const { error, cases, rows, suite } = useMemo(() => calculate(schema, text, lang), [schema, text, lang, run]);
  const current = Math.max(0, Math.min(index, (cases?.length ?? 1) - 1));
  const active = rows?.find(r => keyOf(r) === selected) ?? rows?.find(r => r.caseNumber === current + 1) ?? rows?.[0];
  const coverage = suite?.coverage;
  const pick = (n: number) => { setSelected(""); setIndex(n); };
  const edit = (next: OntologyTestJSON[], n: number) => {
    if (!onEdit()) return;
    pick(n);
    onChange(casesText(next));
  };
  const addBoundaries = () => {
    if (!cases) return;
    try {
      const seen = new Set(cases.map(c => JSON.stringify(c)));
      const extra = generateBoundaryTests(schema).filter(c => !seen.has(JSON.stringify(c)));
      if (extra.length) {
        edit([...cases, ...extra], cases.length);
        setTab("cards");
      }
      setMessage(t(extra.length ? "ontology.generated" : "ontology.noBoundaries", { count: extra.length }));
    } catch (e) { setMessage(String(e)); }
  };
  const json = tab === "json" || !!error;
  return <div className="ontology-studio">
    <div className="ontology-workspace">
      <div className="ontology-tabs">
        {(["diagram", "cards", "json"] as const).map(name => <button key={name} aria-pressed={tab === name}
          onClick={() => setTab(name)}>{t("ontology." + name)}</button>)}
      </div>
      <div hidden={tab !== "diagram"}>{children}</div>
      {tab === "cards" && cases && <div>
        <div className="ontology-toolbar">
          {!!cases.length && <select aria-label={t("ontology.case")} value={String(current)}
            onChange={e => pick(Number(e.currentTarget.value))}>
            {cases.map((c, i) => <option value={String(i)} key={i}>
              {t("ontology.case")} {i + 1} / {cases.length} · {Object.keys(c.individuals).slice(0, 2).join(", ")}
            </option>)}
          </select>}
          <button onClick={() => edit([...cases, { individuals: {} }], cases.length)}>＋ {t("ontology.case")}</button>
          {!!cases.length && <>
            <button onClick={() => edit([...cases, cases[current]], cases.length)}>{t("ontology.duplicate")}</button>
            {cases.length > 1 && <button onClick={() => edit(cases.filter((_, i) => i !== current), current - 1)}>{t("ontology.removeCase")}</button>}
          </>}
        </div>
        {cases[current] && <OntologyCases key={current} schema={schema} test={cases[current]}
          select={(id, concept) => setSelected(JSON.stringify([current + 1, id, concept]))}
          onSave={updated => edit(cases.map((c, i) => i === current ? updated : c), current)} />}
      </div>}
      <div hidden={!json}>
        <div className="ontology-fields">{[...schema.properties].map(([name, p]) => <code key={name}>{name} ({p.type}) </code>)}</div>
        <label>{t("ontology.facts")}
          <textarea rows={12} spellcheck={false} value={text} onInput={e => { setMessage(""); onChange(e.currentTarget.value); }} />
        </label>
      </div>
      {hint && <small>{hint}</small>}
    </div>
    <div className="ontology-results">
      <div className="ontology-toolbar">
        <strong>{t("ontology.result")}</strong>
        <button disabled={!cases} onClick={addBoundaries}>＋ {t("ontology.boundaries")}</button>
        <button className="mod-cta" onClick={() => setRun(n => n + 1)}>{t("ontology.run")}</button>
        {text !== initial && <button onClick={() => { reset(); setMessage(""); pick(0); }}>{t("ontology.reset")}</button>}
      </div>
      <small>{t(loaded ? "ontology.loaded" : "ontology.local")}</small>
      {message && <small role="status">{message}</small>}
      {error && <div className="ontology-issue" role="alert">{t("ontology.invalid_facts")} · {error}</div>}
      {suite && rows && coverage && <>
        <div className="ontology-metrics">
          {[[t("ontology.pass"), suite.passed, suite.checks.length], [t("ontology.ruleCoverage"), coverage.rules.covered, coverage.rules.total],
            [t("ontology.conceptCoverage"), coverage.concepts.covered, coverage.concepts.total]].map(([label, value, total]) =>
            <div key={label}><small>{label}</small><strong>{value} / {total}</strong>
              <progress aria-label={String(label)} max={Number(total) || 1} value={Number(value)} /></div>)}
        </div>
        {!!(coverage.rules.untested.length || coverage.concepts.untested.length) && <details>
          <summary>{t("ontology.untested")}</summary>
          {coverage.concepts.untested.map(c => <div key={c}>{schema.conceptMeta(c).label || c}</div>)}
          {coverage.rules.untested.map(r => <div key={r}><code>{r}</code></div>)}
        </details>}
        <div className="ontology-comparison">
          {suite.checks.length > 0 && <strong className={suite.passed === suite.checks.length ? "ontology-entailed" : "ontology-refuted"}>
            {t("ontology.matched", { passed: suite.passed, total: suite.checks.length })}</strong>}
          <div className="ontology-scroll"><table>
            <thead><tr><th>{t("ontology.target")}</th><th>{t("ontology.expected")}</th><th>{t("ontology.actual")}</th></tr></thead>
            <tbody>{rows.map(row => {
              const key = keyOf(row);
              const choose = () => { setSelected(key); setIndex(row.caseNumber - 1); };
              const match = row.expected === row.actual;
              return <tr key={key} aria-selected={active === row} onClick={choose}>
                <th scope="row"><button onClick={choose}>{suite.cases > 1 ? "#" + row.caseNumber + " " : ""}{row.individual}
                  <small>{row.label}</small></button></th>
                <td>{row.expected ? t("ontology." + row.expected) : "—"}</td>
                <td className={row.expected ? (match ? "ontology-entailed" : "ontology-refuted") : "ontology-" + row.actual}>
                  {row.expected ? (match ? "✓ " : "✗ ") : ""}{t("ontology." + row.actual)}</td>
              </tr>;
            })}</tbody>
          </table></div>
        </div>
        {!rows.length && <small>{t("ontology.empty")}</small>}
        {active && <Proof key={keyOf(active) + run} schema={schema} test={cases[active.caseNumber - 1]} row={active} />}
      </>}
    </div>
  </div>;
}
