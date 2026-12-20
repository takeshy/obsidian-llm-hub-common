import type { ComponentChildren } from "preact";
import { useMemo, useRef, useState } from "preact/hooks";
import type { DecisionSession, FormAnswers, FormField, Schema, SessionData } from "onto-ts";
import { FieldInput, Labels, Sources, STATUS, type InputValidation } from "./fields.js";
import { numericField, validateAnswers, JP_TAX_PREFIX } from "./jpTax.js";
import type { FormTest } from "./decisionTable.js";
export { JP_TAX_PREFIX, outsideTaxPeriod, percentToBasisPoints } from "./jpTax.js";
import { conceptLabel, evaluateForm, ruleForm, subjectConcepts } from "./model.js";

export { documentPolicy } from "./decisionTable.js";
export { conceptLabel, evaluateForm, ruleForm, subjectConcepts, judgementsOf, type Judgement } from "./model.js";

/** The host controls navigation, initial values and any effects. No vault or chat imports here. */
export interface OntologyFormProps {
  schema: Schema;
  lang: string;
  openSource(resource: string): void;
  initialSubject?: string;
  initialAnswers?(subject: string): FormAnswers;
  subjectLabel?(subject: string): string | undefined;
  notice?(subject: string): ComponentChildren;
  bundle?: { topic: string; subjects: readonly string[]; switchTo(subject: string): Promise<void> };
  storage?: {
    loadLocalStorage(key: string): unknown;
    saveLocalStorage(key: string, value: unknown): void;
  };
  sourcePath?: string;
  onAddTest?(test: FormTest): void;
}

interface Draft {
  session: DecisionSession;
  report?: DecisionSession["result"];
  // Empty rows have no facts yet. Track them alongside the engine's undo cursor.
  rows: string[][];
}

export function OntologyForm(props: OntologyFormProps) {
  const { schema, lang, bundle } = props;
  const label = (en: string, ja: string) => lang.startsWith("ja") ? ja : en;
  const drafts = useRef(new Map<string, Draft>());
  const [selected, select] = useState(props.initialSubject);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState("");
  const options = useMemo(() => {
    try { return { subjects: bundle?.subjects ?? subjectConcepts(schema) }; }
    catch (e) { return { error: String(e) }; }
  }, [schema, bundle]);
  const subjects = options.subjects ?? [];
  const subject = bundle?.topic ?? (selected && subjects.includes(selected) ? selected : subjects[0]);
  const current = useMemo(() => {
    if (!subject) return;
    try {
      const form = ruleForm(schema, subject, lang);
      let draft = drafts.current.get(subject);
      if (!draft || draft.session.form.schema.fingerprint !== schema.fingerprint) {
        draft = { session: form.session(props.initialAnswers?.(subject)), rows: [[]] };
      } else if (draft.session.form.schema !== schema || draft.session.form.lang !== lang) {
        draft = { session: form.resume(draft.session.toJSON()), rows: draft.rows };
      }
      drafts.current.set(subject, draft);
      return { draft };
    } catch (e) { return { error: String(e) }; }
  }, [schema, subject, lang]);

  const switchTo = async (next: string) => {
    setError("");
    if (!bundle) { select(next); return; }
    setSwitching(true);
    try { await bundle.switchTo(next); }
    catch (e) { setError(String(e)); }
    finally { setSwitching(false); }
  };
  return <Labels.Provider value={label}>
    <div className="onto-form">
      {subjects.length > 1 && <div className="onto-form-field">
        <label for="onto-form-subject">{label("What to check", "判定する対象")}</label>
        <select id="onto-form-subject" value={subject} disabled={switching} onChange={e => void switchTo(e.currentTarget.value)}>
          {subjects.map(name => <option key={name} value={name}>{props.subjectLabel?.(name) ?? conceptLabel(schema, name, lang)}</option>)}
        </select>
      </div>}
      {!subject && <p>{options.error || label("No rules with supported questions.", "入力フォームで判定できるルールがありません。")}</p>}
      {(error || current?.error) && <div className="onto-form-error" role="alert">{error || current?.error}</div>}
      {subject && props.notice?.(subject)}
      {current?.draft && <Questionnaire key={subject} {...props} draft={current.draft} label={label} />}
    </div>
  </Labels.Provider>;
}

function Questionnaire({ draft, label, schema, lang, storage, sourcePath, openSource, onAddTest }: OntologyFormProps & { draft: Draft; label(en: string, ja: string): string }) {
  const { session } = draft;
  const { form, answers } = session;
  const rows = draft.rows[session.index];
  const [invalid, setInvalid] = useState(new Map<string, string>());
  const validation: InputValidation = {
    invalid,
    mark(field, text) {
      setMessage("");
      setInvalid(prev => {
        const next = new Map(prev);
        if (text === null) next.delete(field);
        else next.set(field, text);
        return next;
      });
    },
  };
  const [showAll, setShowAll] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [, refresh] = useState(0);
  const [resetKey, remount] = useState(0);
  const key = "ontology-form:" + JSON.stringify([sourcePath, form.concept]);
  const [saved, setSaved] = useState(() => Boolean(sourcePath && storage?.loadLocalStorage?.(key)));
  const outcome = useMemo(() => {
    try { return evaluateForm(form, answers, rows, draft.report); }
    catch (e) { return { error: String(e), results: [], outside: new Set<string>(), decision: undefined, markdown: undefined, test: undefined, layout: form.layout(answers, rows) }; }
  }, [form, answers, rows]);
  const { layout, results, decision } = outcome;
  const blocked = invalid.size > 0 || "error" in outcome;
  const outside = results.filter(r => outcome.outside.has(r.concept));
  const active = results.filter(r => !outside.includes(r));
  const missing = new Set(active.flatMap(r => r.missing));
  const fields = layout.fields.filter(f => !f.group || f.property !== "@type/" + layout.groups.find(g => g.key === f.group)?.concept);
  const matchedRows = new Set(decision?.trace.filter(row => row.status === "entailed").map(row => row.id));

  const run = (action: () => void, reset = false) => {
    setMessage(""); setError("");
    try {
      action();
      refresh(n => n + 1);
      if (reset) { setInvalid(new Map()); remount(resetKey + 1); }
    } catch (e) { setError(String(e)); }
  };
  const replace = (next: FormAnswers, paths = rows) => {
    validateAnswers(schema, next, lang);
    draft.report = session.replace(next);
    draft.rows.splice(session.index, Infinity, paths);
  };
  const addRow = (key: string) => run(() => {
    let n = 1;
    while (layout.groups.some(g => g.key === key + "[" + n + "]")) n++;
    replace(answers, [...rows, key + "[" + n + "]"]);
  });
  const removeRow = (key: string) => run(() => {
    const keep = (path: string) => path !== key && !path.startsWith(key + "/");
    replace(Object.fromEntries(Object.entries(answers).filter(([path]) => keep(path))), rows.filter(keep));
    setInvalid(prev => new Map([...prev].filter(([path]) => keep(path))));
  });
  const fieldInput = (field: FormField) => <FieldInput key={field.key} field={field}
    validation={validation} numeric={numericField(schema, field, label)} value={answers[field.key] ?? undefined} missing={missing.has(field.key)}
    onChange={value => run(() => replace({ ...answers, [field.key]: value }))} />;

  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setMessage(label("Copied", "コピーしました")); }
    catch (e) { setError(String(e)); }
  };
  const save = () => run(() => {
    validateAnswers(schema, answers, lang);
    // A local snapshot contains only the current answers, never the user's edit history.
    storage!.saveLocalStorage(key, form.session(answers).toJSON());
    setSaved(true);
    setMessage(label("Saved on this device", "この端末に保存しました"));
  });
  const restore = () => run(() => {
    const snapshot = storage!.loadLocalStorage(key) as SessionData;
    const input = form.resume(snapshot).answers;
    validateAnswers(schema, input, lang);
    const extra = form.layout(input).groups.filter(g => /\[\d+\]$/.test(g.key)).map(g => g.key);
    replace(input, extra);
    setMessage(label("Restored saved answers", "保存した回答を復元しました"));
  }, true);
  const forget = () => run(() => {
    storage!.saveLocalStorage(key, null);
    setSaved(false);
    setMessage(label("Saved answers deleted", "保存した回答を削除しました"));
  });
  // Present a repeated item together with its descendants, in the order shown to the user.
  const groupLabels = new Map<string, string>();
  const siblings = new Map<string, number>();
  for (const group of layout.groups) {
    const list = group.parent + "/" + group.property;
    const n = (siblings.get(list) ?? 0) + 1;
    siblings.set(list, n);
    const prefix = group.parent ? groupLabels.get(group.parent) + " / " : "";
    groupLabels.set(group.key, prefix + group.label + (group.multiple ? " #" + n : ""));
  }
  const fieldLabel = new Map(fields.map(f => [f.key, f.group ? groupLabels.get(f.group) + " / " + f.label : numericField(schema, f, label)?.label ?? f.label]));

  const pinned = schema.prefix === JP_TAX_PREFIX ? ["tax_year", "acquired_on", "business_share_bp"] : [];
  const own = fields.filter(f => !f.group);
  const relevant = own.filter(f => !results.length || missing.has(f.key)
    || answers[f.key] !== undefined || pinned.includes(f.property));
  const hidden = own.length - relevant.length;
  const renderGroups = (parent: string): ComponentChildren => layout.groups.filter(g => g.parent === parent).map(group => {
    const extra = /\[\d+\]$/.test(group.key);
    return <fieldset key={resetKey + "/" + group.key} className="onto-form-fields">
      <legend>{groupLabels.get(group.key)}{group.concept && " (" + conceptLabel(schema, group.concept, lang) + ")"}</legend>
      {fields.filter(f => f.group === group.key).map(fieldInput)}
      {renderGroups(group.key)}
      {group.multiple && <button type="button" className="onto-form-link"
        onClick={() => extra ? removeRow(group.key) : addRow(group.key)}>
        {extra ? label("Remove row", "この行を削除") : label("Add row", "行を追加")}
      </button>}
    </fieldset>;
  });
  return <>
    <div className="onto-form-tools">
      <button type="button" disabled={!invalid.size && !session.canUndo} onClick={() => run(() => { if (!invalid.size) draft.report = session.undo(); }, true)}>{label("Undo", "元に戻す")}</button>
      <button type="button" disabled={!session.canRedo} onClick={() => run(() => { draft.report = session.redo(); }, true)}>{label("Redo", "やり直す")}</button>
      {storage && sourcePath && <>
        <button type="button" disabled={blocked} onClick={save}>{label("Save answers locally", "回答を端末に保存")}</button>
        {saved && <>
          <button type="button" onClick={restore}>{label("Restore answers", "回答を復元")}</button>
          <button type="button" onClick={forget}>{label("Delete saved answers", "保存した回答を削除")}</button>
        </>}
      </>}
    </div>
    {error && <div role="alert" className="onto-form-error">{error}</div>}
    {message && <div role="status" className="onto-form-note">{message}</div>}
    {own.length > 0 && <fieldset key={resetKey} className="onto-form-fields">
      <legend>{form.label}</legend>
      {(showAll ? own : relevant).map(fieldInput)}
      {hidden > 0 && <button type="button" className="onto-form-link" disabled={!!invalid.size} aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
        {showAll ? label("Hide extra questions", "不要な質問を折りたたむ") : label(`Show other questions (${hidden})`, `今の判定に不要な質問を表示（${hidden}件）`)}
      </button>}
    </fieldset>}
    {renderGroups("")}
    {!invalid.size && decision && <div className="onto-form-result" role="status">
      <strong>{label("Decision table", "決定表")} · {decision.outcome ?? ({
        unknown: label("Undecided", "未確定"), conflict: label("Conflicting rows", "同順位の判定が競合しています"),
        noMatch: label("No matching row", "一致する行がありません"), notApplicable: label("Not applicable", "対象外"),
        decided: label("Decided", "確定"),
      })[decision.status]}</strong>
      {!!decision.selected.length && <div>{label("Selected rows", "採用した行")} · {decision.selected.join(", ")}</div>}
      {!!decision.pending.length && <div>{label("Pending rows", "未確定の行")} · {decision.pending.join(", ")}</div>}
    </div>}
    {invalid.size ? <div role="status" className="onto-form-needed">
      {label("Correct invalid answers before continuing.", "入力エラーを修正してください。")}
    </div> : "error" in outcome
      ? <div className="onto-form-error" role="alert">{outcome.error}</div>
      : (
        <ul className="onto-form-results" aria-live="polite">
          {active.map(result => (
            <li key={result.concept} className={`onto-form-result onto-form-${matchedRows.has(result.concept) && !decision?.selected.includes(result.concept) ? "refuted" : result.status}`}>
              <div className="onto-form-head">
                <span className="onto-form-status">{matchedRows.has(result.concept)
                  ? decision?.selected.includes(result.concept) ? label("Selected", "採用") : label("Matched only", "条件一致・未採用")
                  : label(...STATUS[result.status])}</span>
                <span className="onto-form-label">{result.label}</span>
              </div>
              {result.status === "unknown" && result.missing.length > 0 && (
                <div className="onto-form-note">
                  {label("Needed: ", "判定に必要な項目：")}{result.missing.map(key => fieldLabel.get(key) ?? key).join("、")}
                </div>
              )}
              {result.status === "unknown" && result.otherNeeds.length > 0 && (
                <div className="onto-form-note">{result.otherNeeds.join(" ")}</div>
              )}
              <Sources citations={result.citations} openSource={openSource} />
              <details>
                <summary>{label("Reasoning", "判定の根拠")}</summary>
                <pre className="onto-form-explanation">{result.explanation}</pre>
              </details>
            </li>
          ))}
        </ul>
      )}
    {!invalid.size && outside.length > 0 && <details className="onto-form-period">
      <summary>{label(`Outside the selected period (${outside.length})`, `対象期間外（${outside.length}件）`)}</summary>
      <ul>{outside.map(r => <li key={r.concept}>{r.label}<Sources citations={r.citations} openSource={openSource} /></li>)}</ul>
    </details>}
    {outcome.markdown && <div className="onto-form-tools">
      <button type="button" disabled={blocked} onClick={() => void copy(outcome.markdown!())}>
        {label("Copy decision report as Markdown", "判定レポートを Markdown でコピー")}
      </button>
      <button type="button" disabled={blocked} className={onAddTest ? "mod-cta" : ""} onClick={() => run(() => {
        const test = outcome.test!();
        if (onAddTest) onAddTest(test);
        else void copy(JSON.stringify(test, null, 2));
      })}>
        {onAddTest ? label("Add as test", "テストに追加") : label("Copy test JSON", "テスト用 JSON をコピー")}
      </button>
    </div>}
  </>;
}
