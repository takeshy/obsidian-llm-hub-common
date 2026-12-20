import { engineCase } from "../skills/decisionTable.js";
import { useState } from "preact/hooks";
import {
  evaluateOntologyTest, factsJSONSchema, type ClassificationStatus, type OntologyTestJSON,
  type PropertyValue, type Schema,
} from "onto-ts";
import { getLocale, t } from "../i18n/index.js";

const statuses = ["entailed", "refuted", "unknown"] as const;
type Goals = Record<string, ClassificationStatus>;
type CaseProps = { schema: Schema; test: OntologyTestJSON; onSave: (test: OntologyTestJSON) => void };

function parseField(schema: Schema, name: string, raw: string): PropertyValue {
  const prop = schema.property(name);
  if (raw.trimStart().startsWith("[") && prop.multiple !== false) return prop.normalize(JSON.parse(raw)) ?? [];
  if (prop.type === "integer") {
    if (!raw.trim() || !Number.isSafeInteger(Number(raw))) throw new Error(t("ontology.integer"));
    return Number(raw);
  }
  if (prop.type === "boolean") return raw === "true";
  return prop.normalizeOne(raw);
}

function EditIndividual({ schema, test, id, onSave, cancel }: CaseProps & { id?: string; cancel: () => void }) {
  const original = id ? test.individuals[id] : {};
  const [name, setName] = useState(id ?? "");
  const [types, setTypes] = useState<string[]>([...original.types ?? []]);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [goals, setGoals] = useState<Goals>({ ...(id && test.expected?.[id] || {}) });
  const [error, setError] = useState("");
  const fields = [...schema.properties.keys()];
  const concepts = [...schema.concepts.keys()];
  const save = () => {
    try {
      const key = name.trim();
      if (!id && Object.prototype.hasOwnProperty.call(test.individuals, key)) throw new Error(t("ontology.duplicateId"));
      const values = { ...original.values };
      const refs = { ...original.valueSources };
      for (const [prop, text] of Object.entries(inputs)) {
        if (text === "") delete values[prop];
        else values[prop] = parseField(schema, prop, text);
        if (JSON.stringify(values[prop]) !== JSON.stringify(original.values?.[prop])) delete refs[prop];
      }
      const memberships = Object.fromEntries(Object.entries(original.typeSources ?? {}).filter(([c]) => types.includes(c)));
      const { types: _types, values: _values, valueSources, typeSources, ...rest } = original;
      const row = {
        ...rest, ...(types.length ? { types } : {}), ...(Object.keys(values).length ? { values } : {}),
        ...(Object.keys(refs).length ? { valueSources: refs } : {}),
        ...(Object.keys(memberships).length ? { typeSources: memberships } : {}),
      };
      const { expected, ...facts } = test;
      const next = { ...expected, [key]: goals };
      if (!Object.keys(goals).length) delete next[key];
      const edited = { ...facts, individuals: { ...test.individuals, [key]: row },
        ...(Object.keys(next).length ? { expected: next } : {}) };
      const check = evaluateOntologyTest(schema, engineCase(edited), { evidence: false, lang: getLocale() });
      if (check.status === "invalid_facts") throw new Error(check.issues.map(i => i.path + " " + i.message).join("\n"));
      if (check.status === "inconsistent") throw new Error(check.conflicts.map(c => c.explanation).join("\n"));
      onSave(edited);
    } catch (e) { setError(String(e)); }
  };
  return <div className="ontology-form">
    {id ? <strong>{id}</strong> : <label>ID<input type="text" value={name} onInput={e => setName(e.currentTarget.value)} /></label>}
    <details><summary>{t("ontology.types")} · {types.join(", ") || "—"}</summary>
      {concepts.map(c => <label key={c}><input type="checkbox" checked={types.includes(c)}
        onChange={e => setTypes(e.currentTarget.checked ? [...types, c] : types.filter(v => v !== c))} /> {c}</label>)}
    </details>
    {fields.map(prop => {
      const spec = schema.property(prop);
      const old = original.values?.[prop];
      const array = Array.isArray(old);
      const current = Object.prototype.hasOwnProperty.call(inputs, prop) ? inputs[prop] : array ? JSON.stringify(old) : String(old ?? "");
      const choices = array ? null : spec.type === "boolean" ? ["true", "false"] : spec.type === "object"
        ? Object.keys(test.individuals) : spec.vocabulary ? [...schema.vocabulary(spec.vocabulary).terms.keys()] : null;
      const update = (v: string) => setInputs({ ...inputs, [prop]: v });
      return <label className="ontology-field" key={prop}><span title={prop}>{spec.label || prop}</span>
        {choices ? <select aria-label={prop} value={current} onChange={e => update(e.currentTarget.value)}>
          <option value="">{t("ontology.unset")}</option>
          {choices.map(v => <option value={v} key={v}>{v}</option>)}
        </select> : <input aria-label={prop} placeholder={array ? "JSON" : spec.type}
          type={array ? "text" : spec.type === "date" ? "date" : spec.type === "integer" ? "number" : "text"}
          value={current} onInput={e => update(e.currentTarget.value)} />}
      </label>;
    })}
    <strong>{t("ontology.expected")}</strong>
    {concepts.map(c => <label className="ontology-field" key={c}><span>{c}</span>
      <select aria-label={t("ontology.expected") + " · " + c} value={goals[c] ?? ""} onChange={e => {
        const v = e.currentTarget.value;
        const next = { ...goals };
        if (v) next[c] = v as ClassificationStatus;
        else delete next[c];
        setGoals(next);
      }}><option value="">—</option>
        {statuses.map(v => <option key={v} value={v}>{t("ontology." + v)}</option>)}
      </select>
    </label>)}
    {error && <div className="ontology-issue" role="alert">{error}</div>}
    <div className="ontology-toolbar">
      <button className="mod-cta" onClick={save} disabled={!name.trim()}>{t("ontology.apply")}</button>
      <button onClick={cancel}>{t("ontology.cancelComments")}</button>
    </div>
  </div>;
}

export function OntologyCases({ schema, test, onSave, select }: CaseProps & { select: (id: string, concept: string) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  if (editing !== null) return <EditIndividual id={editing || undefined} schema={schema} test={test}
    onSave={value => { setEditing(null); onSave(value); }} cancel={() => setEditing(null)} />;
  const result = evaluateOntologyTest(schema, engineCase(test), { evidence: false, lang: getLocale(), missing: false });
  return <div className="ontology-cases">
    {Object.entries(test.individuals).map(([id, row]) => {
      const goals = test.expected?.[id] ?? {};
      const fields = new Set(Object.keys(row.values ?? {}));
      for (const concept of new Set([...row.types ?? [], ...Object.keys(goals)])) {
        if (!schema.concepts.has(concept)) continue;
        const props = factsJSONSchema(schema, { concept }).properties.individuals.additionalProperties.properties.values.properties;
        for (const name of Object.keys(props)) fields.add(name);
      }
      const reports = result.status === "ok" ? result.individuals.find(r => r.individual === id)?.concepts : undefined;
      return <section className="ontology-case" key={id}>
        <div className="ontology-toolbar"><strong>{id}</strong><small>{row.types?.join(", ")}</small>
          <button onClick={() => setEditing(id)}>{t("ontology.editCase")}</button>
        </div>
        {[...fields].map(field => {
          const val = row.values?.[field];
          return <div key={field} className="ontology-field"><span>{schema.properties.get(field)?.label || field}</span>
            <strong>{val == null ? t("ontology.unset") : Array.isArray(val) ? val.join(", ") : String(val)}</strong></div>;
        })}
        {reports?.filter(c => !Object.keys(goals).length || goals[c.concept]).map(c => {
          const expected = goals[c.concept];
          const matches = expected === c.status;
          return <button key={c.concept} className="ontology-verdict" onClick={() => select(id, c.concept)}>
            <span>{c.label || c.concept}</span>
            {expected && <small>{t("ontology." + expected)} → </small>}
            <b className={expected ? (matches ? "ontology-entailed" : "ontology-refuted") : "ontology-" + c.status}>
              {expected && (matches ? "✓ " : "✗ ")}{t("ontology." + c.status)}
            </b>
          </button>;
        })}
      </section>;
    })}
    <button onClick={() => setEditing("")}>＋ {t("ontology.addIndividual")}</button>
  </div>;
}
