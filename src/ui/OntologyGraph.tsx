import type { FillerJSON, Schema, SchemaJSON } from "onto-ts";
import { t } from "../i18n/index.js";

import { OntologyCondition } from "./OntologyCondition.js";

/** Render the same parsed class expressions used for inference. Named links stop recursion at cycles. */
export function OntologyGraph({ model, schema, focus, onFocus, onApply }: {
  model: SchemaJSON; schema: Schema; focus: string; onFocus(name: string): void; onApply(jsonld: string): void;
}) {
  const names = Object.keys(model.concepts);
  const active = names.includes(focus) ? focus : "";
  const compact = !active && names.length <= 5;
  const label = (name: string) => model.concepts[name]?.label ?? name;
  const reference = (name: string) => !compact && names.includes(name)
    ? <button type="button" onClick={() => onFocus(name)}>{label(name)}</button>
    : <strong className="ontology-ref" title={name}>{label(name)}</strong>;

  function branch(rule: FillerJSON, key: number): preact.JSX.Element {
    if (typeof rule === "string") return <li key={key}><div>{reference(rule)}</div></li>;
    if ("of" in rule) {
      const children = rule.op === "not" ? [rule.of] : rule.of;
      return <li key={key}><div>{t("ontology." + rule.op)}</div><ul>{children.map(branch)}</ul></li>;
    }
    const prop = model.properties?.[rule.property];
    const target = "isA" in rule ? rule.isA : undefined;
    const quantifier = (rule.op === "all" || rule.op === "dataAll") ? t("ontology.every")
      : (rule.op === "some" || rule.op === "dataSome") && !prop?.functional ? t("ontology.some") : "";
    return <li key={key}>
      <div>
        <span title={rule.property}>{prop?.label ?? rule.property}</span>
        {quantifier && <small>{quantifier}</small>}
        {"count" in rule && <OntologyCondition model={model} rule={rule} field="count" value={rule.count} onApply={onApply} />}
        {"range" in rule && Object.entries(rule.range).map(([op, value]) =>
          <OntologyCondition key={op} model={model} rule={rule} field={op} value={value} onApply={onApply} />)}
        {"value" in rule && <><OntologyCondition model={model} rule={rule} field="value" value={rule.value}
          choices={schema.valueChoices(rule.property)} onApply={onApply} />
          {rule.includeNarrower && <small>{t("ontology.narrower")}</small>}</>}
        {"notA" in rule && <>{t("ontology.not")} {reference(rule.notA)}</>}
        {typeof target === "string" && <>→ {reference(target)}</>}
      </div>
      {target && typeof target !== "string" && <ul>{branch(target, 0)}</ul>}
    </li>;
  }

  return <div className="ontology-graph">
    {model.comment && <p className="ontology-comment">{model.comment}</p>}
    {!compact && <select value={active} aria-label={t("ontology.graph")} onChange={e => onFocus(e.currentTarget.value)}>
      <option value="">{t("ontology.all")}</option>
      {names.map(name => <option key={name} value={name}>{label(name)}</option>)}
    </select>}
    {Object.entries(model.concepts).map(([name, concept]) => {
      if (active && active !== name) return null;
      const definition = concept.equivalentTo ?? [];
      const parents = (concept.subClassOf ?? []).map(p => typeof p === "object" && "parent" in p ? p.parent : p);
      return <details key={name} open={compact || active === name}>
        <summary><strong>{label(name)}</strong>{concept.label && <small>{name}</small>}</summary>
        {concept.comment && <p className="ontology-comment">{concept.comment}</p>}
        {concept.definition && <p>{concept.definition}</p>}
        {concept.oneOf && <div>{t("ontology.oneOf")} · {concept.oneOf.join(", ")}</div>}
        {!!definition.length && <>
          <div className="ontology-connector">{t(definition.length > 1 ? "ontology.intersection" : "ontology.conditions")}</div>
          <ul>{definition.map(branch)}</ul>
        </>}
        {!!parents.length && <>
          <div className="ontology-connector">{t("ontology.necessary")}</div>
          <ul>{parents.map(branch)}</ul>
        </>}
        {!!concept.disjointWith?.length && <ul>{concept.disjointWith.map((other, i) =>
          <li key={i}><div>{t("ontology.excludes")} {reference(typeof other === "string" ? other : other.concept)}</div></li>)}</ul>}
        {!!concept.properties?.length && <ul>{concept.properties.map(prop => {
          const spec = model.properties?.[prop];
          return <li key={prop}><div>{spec?.label ?? prop} → {spec?.range ? reference(spec.range) : spec?.type ?? "object"}</div></li>;
        })}</ul>}
      </details>;
    })}
  </div>;
}
