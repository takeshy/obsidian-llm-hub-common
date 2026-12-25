import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import {
  answerQuestion, evaluateOntologyTest, generateBoundaryTests, generateCombinationTests, worldFromFacts,
  type OntologyTestJSON, type Schema, type SchemaJSON, type ClassificationStatus, type FactNeed,
} from "onto-ts";
import { t, getLocale } from "../i18n/index.js";
import { casesText, parseCases, evaluateCases, type DecisionCheck } from "../skills/ontologyTests.js";
import { decide, engineCase, type Decision, type DocumentPolicy } from "../skills/decisionTable.js";
import { OntologyForm, type OntologyFormProps } from "../ontology-form/index.js";
import { OntologyCases } from "./OntologyCases.js";
import { OntologyGraph } from "./OntologyGraph.js";
import { OntologyOverview } from "./OntologyOverview.js";

type Row = { caseNumber: number; individual: string; concept: string; label: string;
  actual: ClassificationStatus; expected?: ClassificationStatus };
const keyOf = (row: Row) => JSON.stringify([row.caseNumber, row.individual, row.concept]);

function calculate(schema: Schema, text: string, lang: string) {
  try {
    const cases = text.trim() ? parseCases(text) : [];
    const suite = evaluateCases(schema, cases, lang);
    const errors = suite.errors.filter(e => e.code !== "no_expectations");
    if (errors.length) return { error: errors.map(e => "#" + e.caseNumber + " " + e.message).join("\n") };
    const rows: Row[] = [...suite.checks];
    // Also let users inspect individuals without assertions, such as a related
    // customer. These rows have no expectation and do not count as passes.
    for (const [i, test] of cases.entries()) {
      const caseNumber = i + 1;
      if (Object.keys(test.individuals).every(id => test.expected?.[id])) continue;
      const result = evaluateOntologyTest(schema, engineCase(test), { lang, evidence: false, missing: false });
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
    const { expected, ...facts } = engineCase(test);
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

export function DecisionRows({ checks }: { checks?: readonly DecisionCheck[] }) {
  return <>{checks?.map(({ caseNumber, individual, expected, actual, match }) =>
    <tr key={"decision:" + caseNumber + ":" + individual}>
      <th scope="row">#{caseNumber} {individual}<small>{t("ontology.decision")}</small></th>
      <td>{expected.outcome ?? t("ontology." + expected.status)}</td>
      <td className={match ? "ontology-entailed" : "ontology-refuted"}>
        {match ? "✓ " : "✗ "}{actual.outcome ?? t("ontology." + actual.status)}
      </td>
    </tr>)}</>;
}

export function DecisionResult({ decision }: { decision: Decision }) {
  const { status, outcome, selected, pending } = decision;
  return <div className={status === "conflict" ? "ontology-issue" : "ontology-proof"}>
    <strong>{t("ontology.decision")} · {outcome ?? t("ontology." + status)}</strong>
    {!!selected?.length && <div>✓ {selected.join(", ")}</div>}
    {!!pending?.length && <div>{t("ontology.unknown")} · {pending.join(", ")}</div>}
  </div>;
}

interface Props {
  model: SchemaJSON;
  initialOverview: boolean;
  onApply(jsonld: string): void;
  onExport(json: string): Promise<string>;
  formHost: Pick<OntologyFormProps, "storage" | "sourcePath" | "openSource">;
  allowTest: boolean;
  policy?: DocumentPolicy;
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

const tabs = ["diagram", "overview", "tryForm", "cards", "json"] as const;

export function OntologyStudio({ model, initialOverview, onApply, onExport, formHost, allowTest, schema, policy, text, initial, loaded, hint, onChange, onEdit, reset, children }: Props) {
  const [tab, setTab] = useState<typeof tabs[number]>(initialOverview ? "overview" : "diagram");
  const [mapOpened, setMapOpened] = useState(initialOverview);
  const [trail, setTrail] = useState<{ name: string; fromMap: boolean }[]>([]);
  const focus = trail[trail.length - 1];
  const diagram = useRef<HTMLDetailsElement>(null);
  const jump = (name: string) => {
    if (diagram.current) diagram.current.open = true;
    setTrail([...trail, { name, fromMap: tab === "overview" }]);
    setTab("diagram");
  };
  const [opened, setOpened] = useState(false);
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");
  const [run, setRun] = useState(0);
  const lang = getLocale();
  const { error, cases, rows, suite } = useMemo(() => calculate(schema, text, lang), [schema, text, lang, run]);
  const current = Math.max(0, Math.min(index, (cases?.length ?? 1) - 1));
  const chosen = rows?.find(r => keyOf(r) === selected);
  const active = chosen ?? rows?.find(r => r.caseNumber === current + 1) ?? rows?.[0];
  const coverage = suite?.coverage;
  const decision = useMemo(() => {
    if (!policy || !active || !cases) return;
    try { return decide(policy, cases[active.caseNumber - 1], active.individual, lang); }
    catch (error) { return String(error); }
  }, [policy, active, cases, lang]);
  const pick = (n: number) => { setSelected(""); setIndex(n); };
  const edit = (next: OntologyTestJSON[], n: number) => {
    if (!onEdit()) return;
    pick(n);
    onChange(casesText(next));
  };
  const generate = (combinations: boolean) => {
    if (!cases) return;
    try {
      const seen = new Set(cases.map(c => JSON.stringify(c)));
      const batch = combinations ? generateCombinationTests(schema, { concept: active?.concept, limit: 24 }) : undefined;
      const extra = (batch?.tests ?? generateBoundaryTests(schema)).filter(c => {
        const id = JSON.stringify(c);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      if (extra.length) {
        edit([...cases, ...extra], cases.length);
        setTab("cards");
      }
      const empty = combinations ? "ontology.noCombinations" : "ontology.noBoundaries";
      setMessage(t(extra.length ? "ontology.generated" : empty, { count: extra.length }) +
        (batch?.truncated ? " " + t("ontology.combinationLimit") : ""));
    } catch (e) { setMessage(String(e)); }
  };
  const trial = tab === "tryForm";
  const wide = trial || tab === "overview";
  const json = tab === "json" || (!!error && !wide);
  const addTest = (test: OntologyTestJSON) => {
    if (!cases) throw new Error(t("ontology.fixTests"));
    if (!onEdit()) return;
    pick(cases.length);
    onChange(casesText([...cases, test]));
    setMessage(t("ontology.trialAdded"));
    setTab("cards");
  };
  return <div className={"ontology-studio" + (wide ? " is-wide" : "")}>
    <div className="ontology-workspace">
      <div className="ontology-tabs">
        {tabs.map(name => <button key={name} aria-pressed={tab === name} onClick={() => {
          if (name === "tryForm") setOpened(true);
          if (name === "overview") setMapOpened(true);
          setTab(name);
        }}>{t("ontology." + name)}</button>)}
      </div>
      {mapOpened && <div hidden={tab !== "overview"}>
        {error && <div className="ontology-issue" role="alert">{t("ontology.invalid_facts")} · {error}</div>}
        <OntologyOverview model={model} schema={schema} onOpen={jump} onExport={onExport}
          result={chosen && cases ? { ...chosen, test: cases[chosen.caseNumber - 1] } : undefined}>
          {!!rows?.length && <select aria-label={t("ontology.colorBy")} value={chosen ? selected : ""}
            onChange={e => {
              const n = e.currentTarget.selectedIndex - 1;
              if (n >= 0) setIndex(rows[n].caseNumber - 1);
              setSelected(e.currentTarget.value);
            }}>
            <option value="">{t("ontology.noColors")}</option>
            {rows.map(row => <option key={keyOf(row)} value={keyOf(row)}>
              #{row.caseNumber} {row.individual} / {row.label} · {t("ontology." + row.actual)}
            </option>)}
          </select>}
        </OntologyOverview>
      </div>}
      {opened && <div hidden={!trial}>
        {allowTest && <small>{t("ontology.trialHint")}</small>}
        <OntologyForm key={schema.fingerprint} schema={schema} lang={lang} {...formHost}
          onAddTest={allowTest ? addTest : undefined} />
      </div>}
      <div hidden={tab !== "diagram"}>
        <details ref={diagram} open><summary>{t("ontology.graph")} ({Object.keys(model.concepts).length})</summary>
          {focus && <button type="button" onClick={() => {
            setTrail(trail.slice(0, -1));
            if (focus.fromMap) setTab("overview");
          }}>← {t("ontology.goBack")}</button>}
          <OntologyGraph model={model} schema={schema} focus={focus?.name ?? ""} onFocus={jump} onApply={onApply} />
          {children}
        </details>
        <small>{t("ontology.diagramHint")}</small>
      </div>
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
      {!trial && hint && <small>{hint}</small>}
    </div>
    <div className="ontology-results" hidden={wide}>
      <div className="ontology-toolbar">
        <strong>{t("ontology.result")}</strong>
        <button disabled={!cases} onClick={() => generate(false)}>＋ {t("ontology.boundaries")}</button>
        <button disabled={!cases} onClick={() => generate(true)}>＋ {t("ontology.combinations")}</button>
        <button className="mod-cta" onClick={() => setRun(n => n + 1)}>{t("ontology.run")}</button>
        {text !== initial && <button onClick={() => { reset(); setMessage(""); pick(0); }}>{t("ontology.reset")}</button>}
      </div>
      <small>{t(loaded ? "ontology.loaded" : "ontology.local")}</small>
      {message && <small role="status">{message}</small>}
      {error && <div className="ontology-issue" role="alert">{t("ontology.invalid_facts")} · {error}</div>}
      {suite && rows && coverage && <>
        <div className="ontology-metrics">
          {[[t("ontology.pass"), suite.passed, suite.total], [t("ontology.ruleCoverage"), coverage.rules.covered, coverage.rules.total],
            [t("ontology.conceptCoverage"), coverage.concepts.covered, coverage.concepts.total],
            [t("ontology.conditionCoverage"), coverage.conditions.covered, coverage.conditions.total],
            [t("ontology.independence"), coverage.mcdc.covered, coverage.mcdc.total]].map(([label, value, total]) =>
            <div key={label}><small>{label}</small><strong>{value} / {total}</strong>
              <progress aria-label={String(label)} max={Number(total) || 1} value={Number(value)} /></div>)}
        </div>
        {!!(coverage.rules.untested.length || coverage.concepts.untested.length || coverage.conditions.untested.length || coverage.mcdc.untested.length) && <details>
          <summary>{t("ontology.untested")}</summary>
          {coverage.concepts.untested.map(c => <div key={c}>{schema.conceptMeta(c).label(lang) ?? schema.conceptMeta(c).label() ?? c}</div>)}
          {coverage.conditions.untested.map(k => <div key={"condition:" + k}>{t("ontology.conditionCoverage")} · <code>{k}</code></div>)}
          {coverage.mcdc.untested.map(k => <div key={"mcdc:" + k}>MC/DC · <code>{k}</code></div>)}
          {coverage.rules.untested.map(r => <div key={r}><code>{r}</code></div>)}
        </details>}
        <div className="ontology-comparison">
          {suite.total > 0 && <strong className={suite.passed === suite.total ? "ontology-entailed" : "ontology-refuted"}>
            {t("ontology.matched", { passed: suite.passed, total: suite.total })}</strong>}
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
            })}<DecisionRows checks={suite.decisionChecks} /></tbody>
          </table></div>
        </div>
        {!rows.length && !suite.total && <small>{t("ontology.empty")}</small>}
        {typeof decision === "string" ? <div className="ontology-issue">{decision}</div> :
          decision && <DecisionResult decision={decision} />}
        {active && <Proof key={keyOf(active) + run} schema={schema} test={cases[active.caseNumber - 1]} row={active} />}
      </>}
    </div>
  </div>;
}
