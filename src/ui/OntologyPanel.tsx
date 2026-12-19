import { Modal, Notice, normalizePath, type App, type TFile } from "obsidian";
import { render, createContext } from "preact";
import { useContext, useMemo, useState } from "preact/hooks";
import {
  evaluateOntologyTest, extractOntologyFacts, extractOntologyJSON, ontologyDocument, schemaFromJSON, schemaToJSON, schemaToJSONLD, validateOntology,
  type OntologyCheck, type SchemaJSONIssue,
} from "onto-ts";
import { OntologyGraph } from "./OntologyGraph.js";
import { OntologyComments } from "./OntologyComments.js";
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

type EvaluationResult = ReturnType<typeof evaluateOntologyTest>;

export function OntologyResult({ result }: { result: EvaluationResult }) {
  if (result.status === "invalid_facts") return <><strong>{t("ontology.invalid_facts")}</strong><Issues items={result.issues} /></>;
  if (result.status === "inconsistent") return <><strong>{t("ontology.inconsistent")}</strong>
    {result.conflicts.map((conflict, i) => <p key={i}>{conflict.explanation || conflict.message}</p>)}</>;
  if (!result.individuals.length) return <p>{t("ontology.empty")}</p>;
  const reports = result.individuals.map(item => <section key={item.individual}>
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
  </section>);
  if (!Array.isArray(result.checks) || !result.checks.length) return <>{reports}</>;
  return <><Comparisons checks={result.checks} />
    <details><summary>{t("ontology.details")}</summary>{reports}</details></>;
}

function Comparisons({ checks }: { checks: readonly OntologyCheck[] }) {
  const passed = checks.filter(c => c.actual === c.expected).length;
  return <div className="ontology-comparison">
    <strong className={passed === checks.length ? "ontology-entailed" : "ontology-refuted"}>
      {t("ontology.matched", { passed, total: checks.length })}
    </strong>
    <table>
      <thead><tr><th>{t("ontology.target")}</th><th>{t("ontology.expected")}</th><th>{t("ontology.actual")}</th></tr></thead>
      <tbody>{checks.map((c, i) => {
        const match = c.expected === c.actual;
        return <tr key={i}>
          <th scope="row">{c.individual}<small>{c.label}</small></th>
          <td>{t("ontology." + c.expected)}</td>
          <td className={match ? "ontology-entailed" : "ontology-refuted"}>
            <span aria-label={t(match ? "ontology.pass" : "ontology.fail")}>{match ? "✓" : "✗"}</span> {t("ontology." + c.actual)}
          </td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

const example = schemaToJSONLD(schemaFromJSON({
  format: "onto-schema/1", prefix: "https://example.org/rules#",
  properties: { price: { type: "integer", functional: true } },
  concepts: { LowPrice: { equivalentTo: [{ op: "dataSome", property: "price", range: { lt: 100 } }] } },
}));
const pretty = (value: unknown) => JSON.stringify(value, null, 2);
const starter = pretty({ individuals: { item: { values: {} } } });
const exampleTest = pretty({ individuals: { item: { values: { price: 90 } } }, expected: { item: { LowPrice: "entailed" } } });

interface PanelProps {
  chat: OntologyChat;
  file?: TFile;
  content?: string;
  test?: boolean;
  close(): void;
}

function Panel({ chat, file, content, test, close }: PanelProps) {
  const [raw, setRaw] = useState(() => content == null ? pretty(example) : extractOntologyJSON(content) ?? content);
  const [path, setPath] = useState(t("ontology.new") + ".md");
  const [initial, setInitial] = useState(() => content == null ? exampleTest : extractOntologyFacts(content) ?? starter);
  const [facts, setFacts] = useState(initial);
  const [result, setResult] = useState<EvaluationResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lang = getLocale();
  const checked = useMemo(() => validateOntology(raw, { lang }), [raw, lang]);
  const graph = useMemo(() => checked.ok ? schemaToJSON(checked.schema) : null, [checked]);
  const editFacts = (text: string) => {
    setFacts(text); setResult(null); setError("");
  };
  const editRule = (text: string) => {
    const definition = extractOntologyJSON(text);
    setRaw(definition ?? text);
    setResult(null); setError("");
    if (definition || (initial === exampleTest && facts === exampleTest)) {
      const next = extractOntologyFacts(text) ?? starter;
      setInitial(next); editFacts(next);
    }
  };
  const run = () => {
    if (!checked.ok) return;
    setError("");
    setResult(evaluateOntologyTest(checked.schema, facts, { evidence: false, lang }));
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
      const hasTest = facts.trim() && facts !== starter;
      if (hasTest) {
        const testResult = evaluateOntologyTest(checked.schema, facts, { evidence: false, lang });
        if (testResult.status === "invalid_facts") {
          setResult(testResult); setError(t("ontology.invalid_facts")); setBusy(false);
          return;
        }
      }
      const doc = ontologyDocument(checked.schema, {
        title: checked.schema.title || target.split("/").pop()!.slice(0, -3),
        ...(hasTest ? { facts: JSON.parse(facts) } : {}),
      });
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
          <textarea rows={9} spellcheck={false} value={raw} onInput={e => editRule(e.currentTarget.value)} />
        </label>
      </>}
    {!checked.ok ? <div role="alert"><b>{t("ontology.invalid")}</b><Issues items={checked.issues} /></div>
      : <>
        <div className="ontology-toolbar">
          <strong className="ontology-entailed">✓ {t("ontology.valid")}{checked.summary.title && " · " + checked.summary.title}</strong>
          {file && chat.files.includes(file) && <span>✓ {t("ontology.inUse")}</span>}
        </div>
        <Issues items={checked.lint} />
        {graph && <details open><summary>{t("ontology.graph")} ({checked.summary.concepts.length})</summary>
          <OntologyGraph model={graph} />
          <OntologyComments key={raw} model={graph} raw={raw} vault={chat.app.vault} file={file} onChange={setRaw} />
        </details>}
        <details open={test || !file}>
          <summary>{t("ontology.test")}</summary>
          <div className="ontology-toolbar">
            <button className="mod-cta" onClick={run}>{t("ontology.run")}</button>
            {facts !== initial && <button onClick={() => editFacts(initial)}>{t("ontology.reset")}</button>}
            <small>{t(file && initial !== starter ? "ontology.loaded" : "ontology.local")}</small>
          </div>
          {result && <div className="ontology-card" aria-live="polite"><OntologyResult result={result} /></div>}
          <div className="ontology-fields">{checked.summary.properties.map(prop => <code key={prop.name}>{prop.name} ({prop.type}) </code>)}</div>
          <label>{t("ontology.facts")}
            <textarea rows={7} spellcheck={false} value={facts} onInput={e => editFacts(e.currentTarget.value)} />
          </label>
          {!file && <small>{t("ontology.saveTest")}</small>}
        </details>
        {!file && <label>{t("ontology.path")}<input type="text" value={path} onInput={e => setPath(e.currentTarget.value)} /></label>}
        {!file && <button className="mod-cta" disabled={busy} onClick={() => void save()}>{t("ontology.save")}</button>}
        {file && !chat.files.includes(file) &&
          <button className="mod-cta" onClick={() => { chat.select(file); close(); }}>{t("ontology.use")}</button>}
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
