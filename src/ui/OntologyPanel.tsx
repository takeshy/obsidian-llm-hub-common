import { Modal, Notice, normalizePath, type App, type TFile } from "obsidian";
import { render, createContext } from "preact";
import { useContext, useMemo, useState } from "preact/hooks";
import {
  evaluateFacts, ontologyDocument, schemaFromJSON, schemaToJSON, schemaToJSONLD, validateOntology,
  type EvaluationResult, type FillerJSON, type SchemaJSON, type SchemaJSONIssue,
} from "onto-ts";
import { t, getLocale } from "../i18n/index.js";
import type { ToolCall, ToolResult } from "../core/message.js";

export interface OntologyChat {
  app: App;
  files: readonly TFile[];
  select(file: TFile): void;
  remove(file: TFile): void;
  draft(source?: string): void;
}

export const OntologyContext = createContext<OntologyChat | null>(null);

function Issues({ items }: { items: readonly SchemaJSONIssue[] }) {
  return <>{items.map(({ path, message }, i) =>
    <div className="ontology-issue" key={i}><code>{path}</code> {message}</div>)}</>;
}

export function OntologyResult({ result }: { result: EvaluationResult }) {
  if (result.status === "invalid_facts") return <><strong>{t("ontology.invalid_facts")}</strong><Issues items={result.issues} /></>;
  if (result.status === "inconsistent") return <><strong>{t("ontology.inconsistent")}</strong>
    {result.conflicts.map((conflict, i) => <p key={i}>{conflict.explanation || conflict.message}</p>)}</>;
  if (!result.individuals.length) return <p>{t("ontology.empty")}</p>;
  return <>{result.individuals.map(item => <section key={item.individual}>
    <strong>{item.individual}</strong>
    {Object.entries(item.values).map(([name, values]) =>
      <div key={name} className="ontology-value">{name} · {values.join(", ")}</div>)}
    {item.concepts.map(c => <details key={c.concept}>
      <summary><span className={"ontology-" + c.status}>{t("ontology." + c.status)}</span> {c.label || c.concept}</summary>
      <div>{c.explanation}</div>
      {!!c.missing?.length && <><strong>{t("ontology.missing")}</strong>
        <ul>{c.missing.map((m, i) => <li key={i}>{m.message}</li>)}</ul></>}
      {c.citations.map(source => <div key={source.id}>{t("ontology.source")} · {source.title || source.id} {source.resource}</div>)}
    </details>)}
  </section>)}</>;
}

function condition(rule: FillerJSON): string {
  if (typeof rule === "string") return rule;
  if ("of" in rule) return rule.op + " (" + (typeof rule.of === "object" && Array.isArray(rule.of)
    ? rule.of.map(condition).join(", ") : condition(rule.of as FillerJSON)) + ")";
  const operators: Record<string, string> = { lt: "<", lte: "≤", gt: ">", gte: "≥" };
  const value = "range" in rule ? Object.entries(rule.range).map(([op, bound]) => (operators[op] ?? op) + " " + String(bound)).join(" ∧ ")
    : "value" in rule ? JSON.stringify(rule.value)
    : "notA" in rule ? "¬" + rule.notA : "isA" in rule && rule.isA ? condition(rule.isA) : "";
  return [rule.property, rule.op, "count" in rule ? rule.count : null, value].filter(v => v != null).join(" ");
}

/** A compact, expandable graph keeps labels readable in narrow mobile panes. */
export function OntologyGraph({ model }: { model: SchemaJSON }) {
  const [focus, setFocus] = useState("");
  const names = Object.keys(model.concepts);
  const active = names.includes(focus) ? focus : "";
  const compact = names.length <= 5;
  return <div className="ontology-graph">
    {!compact && <select value={active} aria-label={t("ontology.graph")} onChange={e => setFocus(e.currentTarget.value)}>
      <option value="">{t("ontology.all")}</option>
      {names.map(name => <option key={name} value={name}>{model.concepts[name].label ?? name}</option>)}
    </select>}
    {Object.entries(model.concepts).map(([name, concept]) => {
      if (active && active !== name) return null;
      const edges: [string, string][] = [];
      for (const parent of concept.subClassOf ?? []) edges.push(["⊆", typeof parent === "object" && "parent" in parent ? parent.parent : condition(parent)]);
      if (concept.equivalentTo?.length) edges.push(["≡", concept.equivalentTo.map(condition).join(" ∧ ")]);
      for (const other of concept.disjointWith ?? []) edges.push(["⊥", typeof other === "string" ? other : other.concept]);
      for (const prop of concept.properties ?? []) {
        const spec = model.properties?.[prop];
        edges.push([prop, spec?.range ?? spec?.type ?? "object"]);
      }
      return <details key={name} open={compact || active === name}>
        <summary>{concept.label ? concept.label + " · " : ""}{name}</summary>
        {concept.definition && <p>{concept.definition}</p>}
        {edges.map(([verb, target], i) => <div className="ontology-edge" key={i}>
          <code>{verb}</code> →
          {!compact && names.includes(target)
            ? <button onClick={() => setFocus(target)}>{model.concepts[target].label ?? target}</button>
            : <span>{target}</span>}
        </div>)}
      </details>;
    })}
  </div>;
}

const example = schemaToJSONLD(schemaFromJSON({
  format: "onto-schema/1", prefix: "https://example.org/rules#",
  properties: { price: { type: "integer", functional: true } },
  concepts: { LowPrice: { equivalentTo: [{ op: "dataSome", property: "price", range: { lt: 100 } }] } },
}));
const pretty = (value: unknown) => JSON.stringify(value, null, 2);

interface PanelProps {
  chat: OntologyChat;
  file?: TFile;
  content?: string;
  test?: boolean;
  close(): void;
}

function Panel({ chat, file, content, test, close }: PanelProps) {
  const [raw, setRaw] = useState(content ?? pretty(example));
  const [path, setPath] = useState(t("ontology.new") + ".md");
  const [facts, setFacts] = useState(pretty({ individuals: { item: { values: content ? {} : { price: 90 } } } }));
  const [result, setResult] = useState<EvaluationResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const checked = useMemo(() => validateOntology(raw), [raw]);
  const graph = useMemo(() => checked.ok ? schemaToJSON(checked.schema) : null, [checked]);
  const run = () => {
    if (!checked.ok) return;
    setError(""); setResult(null);
    try {
      setResult(evaluateFacts(checked.schema, JSON.parse(facts), { evidence: false, lang: getLocale() }));
    } catch (e) { setError(String(e)); }
  };
  const save = async () => {
    if (!checked.ok || busy) return;
    const vault = chat.app.vault;
    const target = normalizePath(path.trim());
    if (!/^[^/].*\.md$/i.test(target) || /(^|\/)\./.test(target) || /[:*?"<>|]/.test(target)
      || vault.getAbstractFileByPath(target) || (target.includes("/") && !vault.getFolderByPath(target.slice(0, target.lastIndexOf("/"))))) {
      setError(t("ontology.badPath")); return;
    }
    setBusy(true);
    try {
      const doc = /^\s*[\[{]/.test(raw) ? ontologyDocument(checked.schema, {
        title: checked.schema.title || target.split("/").pop()!.slice(0, -3),
      }) : raw;
      const created = await vault.create(target, doc);
      chat.select(created);
      close();
    } catch (e) { setError(String(e)); setBusy(false); }
  };
  return <div className="ontology-panel">
    {file ? <button onClick={() => { void chat.app.workspace.getLeaf(false).openFile(file); close(); }}>{file.path}</button>
      : <>
        {!content && <button onClick={() => { chat.draft(); close(); }}>{t("ontology.ai")}</button>}
        <label>{t("ontology.schema")}
          <textarea rows={9} spellcheck={false} value={raw} onInput={e => { setRaw(e.currentTarget.value); setResult(null); setError(""); }} />
        </label>
      </>}
    {!checked.ok ? <div role="alert"><b>{t("ontology.invalid")}</b><Issues items={checked.issues} /></div>
      : <>
        <strong className="ontology-entailed">✓ {t("ontology.valid")}{checked.summary.title && " · " + checked.summary.title}</strong>
        <Issues items={checked.lint} />
        {graph && <details open={!test}><summary>{t("ontology.graph")} ({checked.summary.concepts.length})</summary>
          <OntologyGraph model={graph} />
        </details>}
        <details open={test || !file}>
          <summary>{t("ontology.test")}</summary>
          <p>{t("ontology.local")}</p>
          <div>{checked.summary.properties.map(prop => <code key={prop.name}>{prop.name} ({prop.type}) </code>)}</div>
          <label>{t("ontology.facts")}
            <textarea rows={7} spellcheck={false} value={facts} onInput={e => { setFacts(e.currentTarget.value); setResult(null); setError(""); }} />
          </label>
          <button onClick={run}>{t("ontology.run")}</button>
          {result && <div className="ontology-card" aria-live="polite"><OntologyResult result={result} /></div>}
        </details>
        {!file && <label>{t("ontology.path")}<input type="text" value={path} onInput={e => setPath(e.currentTarget.value)} /></label>}
        {!file && <button className="mod-cta" disabled={busy} onClick={() => void save()}>{t("ontology.save")}</button>}
        {file && (chat.files.includes(file)
          ? <p>✓ {t("ontology.inUse")}</p>
          : <button className="mod-cta" onClick={() => { chat.select(file); close(); }}>{t("ontology.use")}</button>)}
      </>}
    {error && <div role="alert" className="ontology-issue">{error}</div>}
  </div>;
}

export function showOntology(chat: OntologyChat, content?: string, file?: TFile, test = false) {
  class Workbench extends Modal {
    onOpen() {
      this.setTitle(t(file ? (test ? "ontology.test" : "ontology.validate") : "ontology.create"));
      render(<Panel chat={chat} file={file} content={content} test={test} close={() => this.close()} />, this.contentEl);
    }
    onClose() { render(null, this.contentEl); }
  }
  new Workbench(chat.app).open();
}

export async function inspectOntology(chat: OntologyChat, file: TFile, action: "use" | "validate" | "test") {
  try {
    const raw = await chat.app.vault.cachedRead(file);
    if (action === "use" && validateOntology(raw).ok) chat.select(file);
    else showOntology(chat, raw, file, action === "test");
  } catch { new Notice(t("ontology.error")); }
}

export function OntologyCards({ calls, results }: { calls: ToolCall[]; results: ToolResult[] }) {
  const chat = useContext(OntologyContext);
  // Gemini can reuse the tool name as id across several rounds in one message.
  const offsets = new Map<string, number>();
  return <>{calls.map((call, index) => {
    if (call.name !== "classify_with_ontology" && call.name !== "validate_ontology") return null;
    const offset = offsets.get(call.id) ?? 0;
    offsets.set(call.id, offset + 1);
    let data = results.filter(r => r.toolCallId === call.id)[offset]?.result;
    if (typeof data === "string") {
      try { data = JSON.parse(data); } catch { return null; }
    }
    if (!data || typeof data !== "object") return null;
    const record = data as Record<string, unknown>;
    const draft = call.name === "validate_ontology";
    const result = (draft ? record.test : record) as EvaluationResult | undefined;
    const complete = result?.status === "ok" ? Array.isArray(result.individuals)
      : result?.status === "invalid_facts" ? Array.isArray(result.issues)
      : result?.status === "inconsistent" && Array.isArray(result.conflicts);
    const file = chat?.files.find(f => f.path === call.args.ontologyId);
    return <div key={index} className="ontology-card">
      <strong>{t(draft ? "ontology.validate" : "ontology.result")}{typeof record.ontology === "string" && " · " + record.ontology}</strong>
      {record.error != null && <div className="ontology-issue">{String(record.error)}</div>}
      {(draft || record.error != null) && Array.isArray(record.issues) && <Issues items={record.issues} />}
      {draft && record.valid === true && <div className="ontology-entailed">✓ {t("ontology.valid")}</div>}
      {draft && Array.isArray(record.warnings) && <Issues items={record.warnings} />}
      {complete && result && <OntologyResult result={result} />}
      {chat && file && <button onClick={() => void chat.app.workspace.getLeaf(false).openFile(file)}>{t("ontology.open")}</button>}
      {chat && draft && typeof record.document === "string" &&
        <button onClick={() => showOntology(chat, String(record.document))}>{t("ontology.draft")}</button>}
    </div>;
  })}</>;
}
