import { useState } from "preact/hooks";
import { schemaToJSONLD, validateOntology, type AxiomJSON, type SchemaJSON } from "onto-ts";
import { getLocale, t } from "../i18n/index.js";

export const symbols: Record<string, string> = { lt: "<", lte: "≤", gt: ">", gte: "≥", length: "=", minLength: "≥", maxLength: "≤" };

interface Props {
  model: SchemaJSON;
  rule: AxiomJSON;
  field: string;
  value: number | string | boolean;
  choices?: readonly string[] | null;
  onApply: (jsonld: string) => void;
}

/** Edit only the clicked expression, including inside a nested intersection. */
export function OntologyCondition({ model, rule, field, value, choices, onApply }: Props) {
  const [editing, setEditing] = useState(false);
  const [op, setOp] = useState(field);
  const [text, setText] = useState(String(value));
  const [error, setError] = useState("");
  const property = "property" in rule ? model.properties?.[rule.property] : undefined;
  const label = property?.label ?? ("property" in rule ? rule.property : "");
  const symbol = field === "count" ? t("ontology.count") + " " + (/min/i.test(rule.op) ? "≥" : /max/i.test(rule.op) ? "≤" : "=")
    : field === "value" ? "=" : (/length/i.test(field) ? t("ontology.length") + " " : "") + symbols[field];
  const options = [["gt", "gte"], ["lt", "lte"]].find(x => x.includes(field));
  function apply() {
    try {
      if (typeof value === "number" && (!text.trim() || !Number.isSafeInteger(Number(text)))) throw new Error(t("ontology.integer"));
      const next = typeof value === "number" ? Number(text) : typeof value === "boolean" ? text === "true" : text;
      const edited = "range" in rule
        ? { ...rule, range: Object.fromEntries(Object.entries(rule.range).map(([k, v]) => k === field ? [op, next] : [k, v])) }
        : { ...rule, [field]: next };
      const draft = JSON.stringify(model, (_key, item) => item === rule ? edited : item);
      const checked = validateOntology(draft, { lang: getLocale(), draft: true });
      if (!checked.ok) throw new Error(checked.issues.map(i => i.message).join("\n"));
      onApply(JSON.stringify(schemaToJSONLD(checked.schema), null, 2));
      setEditing(false);
    } catch (e) { setError(String(e)); }
  }
  if (!editing) return <button type="button" className="ontology-condition" title={t("ontology.editCondition")}
    aria-label={t("ontology.editCondition") + " · " + label + " " + symbol + " " + value}
    onClick={() => { setOp(field); setText(String(value)); setEditing(true); setError(""); }}>
    {symbol} {JSON.stringify(value)}
  </button>;
  return <span className="ontology-condition-form">
    {options ? <select aria-label={t("ontology.operator")} value={op} onChange={e => setOp(e.currentTarget.value)}>
      {options.map(key => <option key={key} value={key}>{symbols[key]}</option>)}</select> : symbol}
    {typeof value === "boolean" || choices ? <select aria-label={label} value={text} onChange={e => setText(e.currentTarget.value)}>
      {(choices ?? ["true", "false"]).map(v => <option value={v} key={v}>{v}</option>)}
    </select> : <input type={typeof value === "number" ? "number" : property?.type === "date" ? "date" : "text"}
      aria-label={label} value={text} onInput={e => setText(e.currentTarget.value)}
      onKeyDown={e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); apply(); } }} />}
    <button type="button" className="mod-cta" onClick={apply}>{t("ontology.apply")}</button>
    <button type="button" onClick={() => setEditing(false)}>{t("ontology.cancelComments")}</button>
    {error && <span role="alert" className="ontology-issue">{error}</span>}
  </span>;
}
