import { createContext, type ComponentChildren } from "preact";
import { useContext } from "preact/hooks";
import type { FormField, PropertyScalar, PropertyValue } from "onto-ts";
import type { Judgement } from "./model.js";

export type Label = (en: string, ja: string) => string;
export const Labels = createContext<Label>(en => en);
export interface NumericField {
  label: string;
  min: number;
  max: number;
  step: number;
  placeholder?: string;
  error: string;
  display(value: number): string;
  parse(text: string): number | undefined;
}

export const STATUS: Record<Judgement["status"], [string, string]> = {
  entailed: ["Applies", "該当"],
  refuted: ["Does not apply", "非該当"],
  unknown: ["Undecided", "未確定"],
};

export function Sources({ citations, openSource }: {
  citations: Judgement["citations"]; openSource: (resource: string) => void;
}) {
  const label = useContext(Labels);
  if (!citations.length) return null;
  const links = citations.map(c => c.resource
    ? <a key={c.id} href="#" onClick={e => { e.preventDefault(); openSource(c.resource!); }}>{c.title ?? c.id}</a>
    : <span key={c.id}>{c.title ?? c.id}</span>);
  return links.length === 1
    ? <div className="onto-form-sources">{label("Sources: ", "根拠：")}{links}</div>
    : <details className="onto-form-sources">
      <summary>{label(`Sources (${links.length})`, `出典（${links.length}件）`)}</summary>
      <ul>{links.map((link, i) => <li key={citations[i].id}>{link}</li>)}</ul>
    </details>;
}

export interface InputValidation {
  invalid: ReadonlyMap<string, string>;
  mark(key: string, text: string | null): void;
}

export function FieldInput({ field, value, missing, onChange, numeric, validation }: {
  validation: InputValidation;
  numeric?: NumericField;
  field: FormField;
  value: PropertyValue | undefined;
  missing: boolean;
  onChange: (value: PropertyValue | undefined) => void;
}) {
  if (!field.multiple) return <ScalarInput field={field} value={value as PropertyScalar | undefined}
    missing={missing} onChange={onChange} numeric={numeric} validation={validation} />;
  const items: readonly PropertyScalar[] = Array.isArray(value) ? value : value === undefined ? [] : [value];
  return <div>{[...items, undefined].map((item, index) => <ScalarInput key={index} validation={validation}
    field={{ ...field, key: field.key + "[" + index + "]", label: field.label + " " + (index + 1) }}
    value={item} missing={missing && index === items.length} onChange={next => {
      const updated = [...items];
      if (next === undefined) updated.splice(index, 1);
      else updated[index] = next;
      onChange(updated.length ? updated : undefined);
    }} />)}</div>;
}

function ScalarInput({ field, value, missing, onChange, numeric, validation }: {
  validation: InputValidation;
  numeric?: NumericField;
  field: FormField;
  value: PropertyScalar | undefined;
  missing: boolean;
  onChange: (value: PropertyScalar | undefined) => void;
}) {
  const label = useContext(Labels);
  const id = `onto-form-${encodeURIComponent(field.key)}`;
  const className = missing ? "onto-form-missing" : undefined;
  const invalid = validation.invalid.get(field.key);
  let input: ComponentChildren;
  if (numeric || field.type === "integer") {
    const shown = typeof value === "number" ? numeric?.display(value) ?? String(value) : "";
    input = <>
      <input id={id} className={className} type="number" min={numeric?.min} max={numeric?.max} step={numeric?.step ?? 1}
        value={invalid ?? shown} placeholder={numeric?.placeholder}
        aria-invalid={invalid !== undefined} onInput={e => {
          const text = e.currentTarget.value;
          const parsed = numeric ? numeric.parse(text) : Number(text);
          if (e.currentTarget.validity.badInput || (text !== "" && !Number.isSafeInteger(parsed))) {
            validation.mark(field.key, text);
            return;
          }
          if (invalid !== undefined) validation.mark(field.key, null);
          onChange(text === "" ? undefined : parsed);
        }} />
      {invalid !== undefined && <small className="onto-form-needed" role="alert">
        {numeric?.error ?? label("Enter a whole number.", "整数で入力してください。")}
      </small>}
    </>;
  } else if (field.choices) {
    input = <select id={id} className={className} value={String(value ?? "")}
      onChange={e => onChange(e.currentTarget.value || undefined)}>
      <option value="">{label("Not answered", "未回答")}</option>
      {field.choices.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
    </select>;
  } else if (field.type === "boolean") {
    input = (
      <select id={id} className={className} value={value === undefined ? "" : String(value)}
        onChange={e => onChange(e.currentTarget.value === "" ? undefined : e.currentTarget.value === "true")}>
        <option value="">{label("Not answered", "未回答")}</option>
        <option value="true">{label("Yes", "はい")}</option>
        {!field.property.startsWith("@closed/") && <option value="false">{label("No", "いいえ")}</option>}
      </select>
    );
  } else {
    input = (
      <input id={id} className={className} type={field.type === "date" ? "date" : "text"} value={value === undefined ? "" : String(value)}
        onInput={e => onChange(e.currentTarget.value === "" ? undefined : e.currentTarget.value)} />
    );
  }
  return (
    <div className="onto-form-field">
      <label for={id}>{numeric?.label ?? field.label}{missing && <span className="onto-form-needed">{label(" (needed)", "（判定に必要）")}</span>}</label>
      {input}
    </div>
  );
}
