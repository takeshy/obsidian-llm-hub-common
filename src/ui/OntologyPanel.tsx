import { Modal, Notice, normalizePath, type App, type TFile } from "obsidian";
import { render, createContext } from "preact";
import { useContext, useMemo, useState } from "preact/hooks";
import {
  extractOntologyJSON, schemaFromJSON, schemaToJSON, schemaToJSONLD, validateOntology,
  type OntologyCheck, type SchemaJSONIssue,
} from "onto-ts";
import { ontologyTestText, parseCases, testReport, testDocument, type TestReport, type DecisionCheck } from "../skills/ontologyTests.js";
import { validateDocument } from "../skills/decisionTable.js";
import { DecisionRows, DecisionResult, OntologyNeeds, OntologyStudio } from "./OntologyStudio.js";
import { keepOntologyComments, OntologyComments } from "./OntologyComments.js";
import { OntologyDiff } from "./OntologyDiff.js";
import { ontologyTarget, overwriteOntology, readTarget, updatedDocument, type OntologyTarget } from "./ontologyUpdate.js";
import { t, getLocale } from "../i18n/index.js";
import type { ToolCall, ToolResult } from "../core/message.js";
import { DEFAULT_KNOWLEDGE_FOLDER, vaultKnowledgePath } from "../skills/knowledgeFolder.js";

export interface OntologyChat {
  app: App;
  knowledgeFolder?(): string;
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

type EvaluationResult = TestReport;

export function OntologyResult({ result }: { result: EvaluationResult }) {
  if (result.status === "invalid_facts") return <><strong>{t("ontology.invalid_facts")}</strong><Issues items={result.issues} /></>;
  if (result.status === "inconsistent") return <><strong>{t("ontology.inconsistent")}</strong>
    {result.conflicts.map((conflict, i) => <p key={i}>{conflict.explanation || conflict.message}</p>)}</>;
  if (result.suite) return <>
    {!!result.suite.total && <Comparisons checks={result.suite.checks} decisions={result.suite.decisionChecks} />}
    {Array.isArray(result.decisions) && result.decisions.map(d =>
      <section key={d.caseNumber + ":" + d.individual}>
        <strong>#{d.caseNumber} · {d.individual}</strong><DecisionResult decision={d} />
      </section>)}
    {result.suite.errors.map(e => <p key={e.caseNumber}>#{e.caseNumber} · {e.message}</p>)}
  </>;
  if (!result.individuals.length) return <p>{t("ontology.empty")}</p>;
  const reports = result.individuals.map(item => <section key={item.individual}>
    <strong>{item.individual}</strong>
    {Array.isArray(result.decisions) && result.decisions.filter(d => d.individual === item.individual).map(d => <DecisionResult key={d.individual} decision={d} />)}
    {Object.entries(item.values).map(([name, values]) =>
      <div key={name} className="ontology-value">{name} · {values.join(", ")}</div>)}
    {item.concepts.map(c => <details key={c.concept}>
      <summary><span className={"ontology-" + c.status}>{t("ontology." + c.status)}</span> {c.label || c.concept}</summary>
      <div>{c.explanation}</div>
      {!!c.missing?.length && <><strong>{t("ontology.missing")}</strong>
        <OntologyNeeds needs={c.missing} /></>}
      {c.factSources?.map(s => <div key={s.id}>{t("ontology.factSource")} · {s.name}</div>)}
      {c.citations.map(source => <div key={source.id}>{t("ontology.source")} · {source.title || source.id} {source.resource}</div>)}
    </details>)}
  </section>);
  if (!result.decisionChecks?.length && (!Array.isArray(result.checks) || !result.checks.length)) return <>{reports}</>;
  return <><Comparisons checks={result.checks ?? []} decisions={result.decisionChecks} />
    <details><summary>{t("ontology.details")}</summary>{reports}</details></>;
}

function Comparisons({ checks, decisions = [] }: { decisions?: DecisionCheck[]; checks: readonly (OntologyCheck & { caseNumber?: number })[] }) {
  const total = checks.length + decisions.length;
  const passed = checks.filter(c => c.actual === c.expected).length + decisions.filter(d => d.match).length;
  return <div className="ontology-comparison">
    <strong className={passed === total ? "ontology-entailed" : "ontology-refuted"}>
      {t("ontology.matched", { passed, total })}
    </strong>
    <table>
      <thead><tr><th>{t("ontology.target")}</th><th>{t("ontology.expected")}</th><th>{t("ontology.actual")}</th></tr></thead>
      <tbody>{checks.map((c, i) => {
        const match = c.expected === c.actual;
        return <tr key={i}>
          <th scope="row">{c.caseNumber && "#" + c.caseNumber + " "}{c.individual}<small>{c.label}</small></th>
          <td>{t("ontology." + c.expected)}</td>
          <td className={match ? "ontology-entailed" : "ontology-refuted"}>
            <span aria-label={t(match ? "ontology.pass" : "ontology.fail")}>{match ? "✓" : "✗"}</span> {t("ontology." + c.actual)}
          </td>
        </tr>;
      })}<DecisionRows checks={decisions} /></tbody>
    </table>
  </div>;
}

const example = schemaToJSONLD(schemaFromJSON({
  format: "onto-schema/1", prefix: "https://example.org/rules#",
  properties: { price: { type: "integer", functional: true } },
  concepts: { LowPrice: { equivalentTo: [{ op: "dataSome", property: "price", range: { lt: 100 } }] } },
}));
const pretty = (value: unknown) => JSON.stringify(value, null, 2);
const starter = "";
const exampleTest = pretty({ individuals: { item: { values: { price: 90 } } }, expected: { item: { LowPrice: "entailed" } } });

interface PanelProps {
  initialOverview: boolean;
  chat: OntologyChat;
  file?: TFile;
  content?: string;
  suggestedPath?: string;
  close(): void;
}

function Panel({ chat, file, content, suggestedPath, initialOverview, close }: PanelProps) {
  const [raw, setRaw] = useState(() => content == null ? pretty(example) : extractOntologyJSON(content) ?? content);
  const [document, setDocument] = useState(content ?? "");
  const [original, setOriginal] = useState(content);
  const folder = vaultKnowledgePath(chat.knowledgeFolder?.() ?? DEFAULT_KNOWLEDGE_FOLDER);
  const [path, setPath] = useState((folder ? folder + "/" : "") + t("ontology.new") + ".md");
  const [initial, setInitial] = useState(() => content == null ? exampleTest : ontologyTestText(content) ?? starter);
  const [facts, setFacts] = useState(initial);
  const [result, setResult] = useState<EvaluationResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<OntologyTarget | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const inspecting = file && !target;
  const vault = chat.app.vault;
  const suggested = suggestedPath && /(^|\/)ontology\.md$/i.test(suggestedPath)
    ? vault.getFileByPath(suggestedPath) : null;
  const choices = [...new Set(suggested ? [suggested, ...chat.files] : chat.files)];
  const inherited = !file && target?.markdown && initial === starter && facts === starter
    ? ontologyTestText(target.before) : null;
  const lang = getLocale();
  const checked = useMemo(() => {
    const definition = extractOntologyJSON(document);
    const input = definition && /^(?:```+|~~~+)[ \t]*decision-table/im.test(document)
      ? document.replace(definition, () => raw) : raw;
    return validateDocument(input, { lang });
  }, [document, raw, lang]);
  const graph = useMemo(() => checked.ok ? schemaToJSON(checked.schema) : null, [checked]);
  const editFacts = (text: string) => {
    setFacts(text); setResult(null); setError("");
  };
  const editRule = (text: string) => {
    const definition = extractOntologyJSON(text);
    if (definition) setDocument(text);
    setRaw(definition ?? text);
    setResult(null); setError("");
    if (definition || (initial === exampleTest && facts === exampleTest)) {
      const next = ontologyTestText(text) ?? starter;
      setInitial(next); editFacts(next);
    }
  };
  const startEditing = () => {
    if (file && !target && original != null) {
      try { setTarget(ontologyTarget(file, original)); }
      catch (e) { setError(String(e)); return false; }
    }
    return true;
  };
  const chooseTarget = async (selected?: TFile) => {
    setError(""); setResult(null); setTarget(null);
    if (!selected) return;
    setBusy(true);
    try {
      const snapshot = await readTarget(vault, selected);

      setTarget(snapshot);
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  };
  const review = () => {
    if (!target || !checked.ok || !graph) return;
    setError(""); setResult(null);
    try {
      const rules = file ? raw : keepOntologyComments(target.before, raw, graph);
      const tests = target.markdown && facts.trim() ? facts : undefined;
      if (tests && testReport(checked.schema, tests, lang, checked.policy).status !== "ok") {
        setError(t("ontology.invalid_facts")); return;
      }
      const after = updatedDocument(target, rules, tests, document);
      if (after === target.before) { setError(t("ontology.unchanged")); return; }
      const next = validateDocument(after, { lang });
      if (!next.ok) { setError(t("ontology.invalid")); return; }
      const saved = ontologyTestText(after);
      if (saved) {
        const evaluation = testReport(next.schema, saved, lang, next.policy);
        setResult(evaluation);
        if (evaluation.status === "invalid_facts") {
          setError(t("ontology.invalid_facts")); return;
        }
      }
      setPreview(after);
    } catch (e) { setError(String(e)); }
  };
  const confirm = async () => {
    if (!target || !preview || busy) return;
    setBusy(true);
    try {
      await overwriteOntology(vault, target, preview);
      close();
      new Notice(t("ontology.saved") + " · " + target.path);
    } catch (e) { setError(String(e)); setBusy(false); }
  };
  const exportCanvas = async (json: string) => {
    const source = file?.path ?? target?.path;
    if (!source && folder && !vault.getFolderByPath(folder)) await vault.createFolder(folder);
    const base = source ? source.replace(/\.[^./]+$/, "") : (folder ? folder + "/" : "") + t("ontology.new");
    const stem = base + " - " + t("ontology.overview");
    let destination = stem + ".canvas";
    for (let n = 2; vault.getAbstractFileByPath(destination); n++) destination = stem + " " + n + ".canvas";
    const created = await vault.create(destination, json);
    try { await chat.app.workspace.getLeaf("tab").openFile(created); }
    catch (e) { new Notice(t("ontology.canvasSaved") + " · " + created.path + "\n" + String(e)); }
    return created.path;
  };
  const save = async () => {
    if (!checked.ok || busy || target) return;
    const newPath = normalizePath(path.trim());
    const parent = newPath.substring(0, newPath.lastIndexOf("/"));
    if (!/^[^/].*\.md$/i.test(newPath) || /(^|\/)\./.test(newPath) || /[:*?"<>|]/.test(newPath)
      || vault.getAbstractFileByPath(newPath) || (parent && !vault.getFolderByPath(parent)
        && (parent !== folder || vault.getAbstractFileByPath(parent)))) {
      setError(t("ontology.badPath")); return;
    }
    setBusy(true);
    try {
      const hasTest = facts.trim();
      if (hasTest) {
        const testResult = testReport(checked.schema, facts, lang, checked.policy);
        if (testResult.status !== "ok") {
          setResult(testResult); setError(t("ontology.invalid_facts")); setBusy(false);
          return;
        }
      }
      const doc = testDocument(checked.schema, {
        title: checked.schema.title || newPath.split("/").pop()!.slice(0, -3),
        ...(hasTest ? { facts: parseCases(facts) } : {}),
      });
      if (parent && parent === folder && !vault.getFolderByPath(parent)) await vault.createFolder(parent);
      const created = await vault.create(newPath, doc);
      chat.select(created);
      close();
    } catch (e) { setError(String(e)); setBusy(false); }
  };
  if (preview && target) return <div className="ontology-panel">
    <OntologyDiff target={target} after={preview} />
    {result && <div className="ontology-card"><OntologyResult result={result} /></div>}
    {error && <div role="alert" className="ontology-issue">{error}</div>}
    <div className="ontology-toolbar">
      <button disabled={busy} onClick={() => { setPreview(null); setError(""); setResult(null); }}>{t("ontology.back")}</button>
      <button className="mod-cta" disabled={busy || !!error} onClick={() => void confirm()}>{t("ontology.overwrite")}</button>
    </div>
  </div>;
  return <div className="ontology-panel">
    {file && <button disabled={!!target} onClick={() => { void chat.app.workspace.getLeaf(false).openFile(file); close(); }}>{file.path}</button>}
    {inspecting && checked.ok && <button disabled={busy} onClick={startEditing}>{t("ontology.edit")}</button>}
    {!file && content && choices.length > 0 && <label>{t("ontology.destination")}
      <select disabled={busy} value={target?.path ?? ""} onChange={e => {
        const path = e.currentTarget.value;
        void chooseTarget(choices.find(f => f.path === path));
      }}>
        <option value="">{t("ontology.newFile")}</option>
        {choices.map(f => <option key={f.path} value={f.path}>{f.path}</option>)}
      </select>
    </label>}
    {!inspecting && <>
        {!content && <button onClick={() => { chat.draft(); close(); }}>{t("ontology.ai")}</button>}
        <details open={!checked.ok}><summary>{t("ontology.schema")}</summary>
          <textarea aria-label={t("ontology.schema")} rows={9} spellcheck={false} value={raw} onInput={e => editRule(e.currentTarget.value)} />
        </details>
      </>}
    {!checked.ok ? <div role="alert"><b>{t("ontology.invalid")}</b><Issues items={checked.issues} /></div>
      : <>
        <div className="ontology-toolbar">
          <strong className="ontology-entailed">✓ {t("ontology.valid")}{checked.summary.title && " · " + checked.summary.title}</strong>
          {file && chat.files.includes(file) && <span>✓ {t("ontology.inUse")}</span>}
        </div>
        <Issues items={checked.lint} />
        {graph && <OntologyStudio model={graph} initialOverview={initialOverview} onExport={exportCanvas}
          onApply={next => { if (startEditing()) { setRaw(next); setError(""); } }}
          schema={checked.schema} policy={checked.policy} text={inherited ?? facts} initial={inherited ?? initial}
          formHost={{ storage: chat.app, sourcePath: file?.path, openSource: resource => {
            const source = file?.path ?? target?.path ?? "";
            const folder = source.split("/").slice(0, -1).join("/");
            const path = !resource.startsWith("/") && vault.getFileByPath(resource)
              ? resource : normalizePath(folder + "/" + resource.replace(/^\/+/, ""));
            void chat.app.workspace.openLinkText(path, source, "tab");
          } }}
          allowTest={target ? target.markdown : !file || /\.md$/i.test(file.path)}
          loaded={!!(inherited || (file && initial !== starter))} onChange={editFacts}
          reset={() => editFacts(initial)} onEdit={startEditing}
          hint={inspecting ? undefined : t(!target ? "ontology.saveTest" : target.markdown ? "ontology.updateTest" : "ontology.rulesOnly")}>
          <OntologyComments key={raw} model={graph} raw={raw} vault={vault} file={inspecting ? file : undefined} onChange={next => {
            if (inspecting) setOriginal(prev => prev?.replace(raw, () => next));
            setRaw(next);
          }} />
        </OntologyStudio>}
        {!file && !target && <label>{t("ontology.path")}<input type="text" value={path} onInput={e => setPath(e.currentTarget.value)} /></label>}
        {!file && !target && <button className="mod-cta" disabled={busy} onClick={() => void save()}>{t("ontology.save")}</button>}
        {target && <button className="mod-cta" disabled={busy} onClick={review}>{t("ontology.review")}</button>}
        {file && inspecting && !chat.files.includes(file) &&
          <button className="mod-cta" onClick={() => { chat.select(file); close(); }}>{t("ontology.use")}</button>}
      </>}
    {error && <div role="alert" className="ontology-issue">{error}</div>}
  </div>;
}

type View = "validate" | "test" | "showOverview";
export function showOntology(chat: OntologyChat, content?: string, file?: TFile, view: View = "validate", suggestedPath?: string) {
  class Workbench extends Modal {
    onOpen() {
      this.modalEl?.classList.add("ontology-workbench");
      this.setTitle(t(file ? "ontology." + view : "ontology.create"));
      render(<Panel chat={chat} file={file} content={content} initialOverview={view === "showOverview"}
        suggestedPath={suggestedPath} close={() => this.close()} />, this.contentEl);
    }
    onClose() { render(null, this.contentEl); }
  }
  new Workbench(chat.app).open();
}

export async function inspectOntology(chat: OntologyChat, file: TFile, action: "use" | View, editorText?: string) {
  try {
    const raw = editorText ?? await chat.app.vault.cachedRead(file);
    if (action === "use" && validateOntology(raw).ok) chat.select(file);
    else showOntology(chat, raw, file, action === "use" ? "validate" : action);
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
        <button onClick={() => showOntology(chat, String(record.document), undefined, "validate",
          typeof record.suggestedPath === "string" ? record.suggestedPath : undefined)}>{t("ontology.draft")}</button>}
    </div>;
  })}</>;
}
