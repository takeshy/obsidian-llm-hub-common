// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { h, render } from "preact";
import { act } from "preact/test-utils";
import { extractOntologyFacts, ontologyDocument, schemaFromJSON, validateOntology } from "onto-ts";
import { type App, type TFile } from "obsidian";
import { discoverOntologies, KnowledgeSelector } from "./KnowledgeSelector.js";
import { OntologyCards, OntologyContext, showOntology, type OntologyChat } from "./OntologyPanel.js";
import { setLocale } from "../i18n/index.js";

vi.mock("obsidian", () => ({
  FuzzySuggestModal: class {},
  Modal: class {
    contentEl = document.createElement("div");
    setTitle() {}
    open() { document.body.append(this.contentEl); (this as any).onOpen(); }
    close() { (this as any).onClose(); this.contentEl.remove(); }
  },
  normalizePath: (s: string) => s,
}));

const makeFile = (path: string) => ({ path, basename: path.split("/").pop()!.split(".")[0], extension: path.split(".").pop() }) as TFile;
const note = makeFile("Rules/Assets.md");
const files = [note, makeFile("Notes/Tax.jsonld"), makeFile("Notes/Other.md")];
const schema = JSON.stringify({
  "@context": { ex: "https://example.org/#", owl: "http://www.w3.org/2002/07/owl#" },
  "@graph": [{ "@id": "ex:Item", "@type": "owl:Class" }],
});

function mockChat(): OntologyChat {
  const vault = {
    getFiles: () => files,
    getFileByPath: (path: string) => files.find(f => f.path === path),
    getAbstractFileByPath: (path: string) => files.find(f => f.path === path),
    cachedRead: vi.fn(async () => schema),
    create: vi.fn(async (path: string, _content: string) => makeFile(path)),
  };
  const metadataCache = { getFileCache: (file: TFile) => file === note ? { frontmatter: { type: "Ontology", title: "資産" } } : null };
  return { app: { vault, metadataCache } as unknown as App, files: [], select: vi.fn(), remove: vi.fn(), draft: vi.fn() };
}

let root: HTMLElement;
beforeEach(() => {
  vi.stubGlobal("activeDocument", document);
  setLocale("ja");
  root = document.createElement("div");
  document.body.append(root);
});
afterEach(() => {
  render(null, root);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  setLocale("en");
});

describe("ontology UI", () => {
  it("picks a standalone note with no OKF configured and does not read unrelated files", async () => {
    const chat = mockChat();
    expect(discoverOntologies(chat.app)).toEqual([files[1], note]);
    act(() => render(h(OntologyContext.Provider, { value: chat },
      h(KnowledgeSelector, { bundles: [], activeBundleIds: [], onToggleBundle: vi.fn(), classPrefix: "test" })), root));
    act(() => root.querySelector("button")!.click());
    expect(document.body.textContent).toContain("資産");
    expect(chat.app.vault.cachedRead).not.toHaveBeenCalled();
    const choice = Array.from(document.querySelectorAll("label")).find(el => el.textContent?.includes("資産"))!;
    await act(async () => { choice.querySelector("input")!.click(); });
    expect(chat.select).toHaveBeenCalledWith(note);
    expect(chat.app.vault.cachedRead).toHaveBeenCalledTimes(1);
  });

  it("tests a draft offline, refuses overwrites, then saves and activates the new Markdown file", async () => {
    const chat = mockChat();
    act(() => showOntology(chat));
    const button = (name: string) => Array.from(document.querySelectorAll("button")).find(b => b.textContent === name)!;
    act(() => button("ローカルで判定").click());
    expect(document.querySelector(".ontology-card")?.textContent).toContain("該当");
    expect(document.querySelector(".ontology-graph")?.textContent).toContain("price");
    const input = document.querySelector("input")!;
    const setPath = (value: string) => act(() => { input.value = value; input.dispatchEvent(new Event("input", { bubbles: true })); });
    setPath(note.path);
    act(() => button("保存してチャットで使用").click());
    expect(chat.app.vault.create).not.toHaveBeenCalled();
    setPath("My rules.md");
    await act(async () => { button("保存してチャットで使用").click(); });
    expect(chat.app.vault.create).toHaveBeenCalledWith("My rules.md", expect.stringContaining("type: Ontology"));
    expect(chat.app.vault.create).toHaveBeenCalledWith("My rules.md", expect.stringContaining("```jsonld"));
    expect(chat.select).toHaveBeenCalledWith(makeFile("My rules.md"));
  });

  it("shows the active status when inspecting a selected ontology", () => {
    act(() => showOntology({ ...mockChat(), files: [note] }, schema, note, true));
    expect(document.body.textContent).toContain("このチャットで使用中");
    expect(document.body.textContent).not.toContain("このオントロジーをチャットで使用");
  });

  const tests = {
    individuals: { below: { values: { total: 4999 } }, exact: { values: { total: 5000 } }, missing: {} },
    expected: { below: { Free: "refuted" }, exact: { Free: "entailed" }, missing: { Free: "unknown" } },
  } as const;
  const shipping = ontologyDocument(schemaFromJSON({
    format: "onto-schema/1", prefix: "https://example.org/#",
    properties: { total: { label: "商品合計", type: "integer", functional: true } },
    concepts: { Free: { label: "送料無料", equivalentTo: [{ op: "dataSome", property: "total", range: { gte: 5000 } }] } },
  }), { facts: tests });
  const press = (name: string) => Array.from(document.querySelectorAll("button")).find(b => b.textContent === name)!.click();
  const type = (el: HTMLTextAreaElement, value: string) => act(() => {
    el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

  it("renders the parsed rule, runs saved defaults, detects a mismatch and resets without editing the file", () => {
    const chat = mockChat();
    act(() => showOntology(chat, shipping, note, true));
    const graph = document.querySelector(".ontology-graph")!;
    expect(graph.closest("details")?.open).toBe(true);
    expect(graph.querySelector("li")?.textContent).toContain("商品合計≥ 5000");
    const facts = document.querySelector("textarea")!;
    expect(JSON.parse(facts.value)).toEqual(tests);
    act(() => press("ローカルで判定"));
    expect(document.body.textContent).toContain("3 件中 3 件が一致");
    expect(document.querySelectorAll(".ontology-comparison tbody tr")).toHaveLength(3);
    type(facts, facts.value.replace("5000", "4999"));
    expect(document.querySelector(".ontology-comparison")).toBeNull();
    act(() => press("ローカルで判定"));
    expect(document.body.textContent).toContain("3 件中 2 件が一致");
    expect(document.querySelector("td.ontology-refuted")?.textContent).toContain("✗ 非該当");
    act(() => press("初期値に戻す"));
    expect(JSON.parse(facts.value)).toEqual(tests);
    expect(chat.app.vault.create).not.toHaveBeenCalled();
  });

  it("keeps the diagram and tests in sync with the draft that is actually saved", async () => {
    const chat = mockChat();
    act(() => showOntology(chat, shipping));
    const [raw, facts] = document.querySelectorAll("textarea");
    type(raw, raw.value.replace("5000", "6000"));
    expect(document.querySelector(".ontology-graph")?.textContent).toContain("≥ 6000");
    type(facts, facts.value.replace("5000", "6000"));
    await act(async () => press("保存してチャットで使用"));
    const saved = vi.mocked(chat.app.vault.create).mock.calls[0][1];
    expect(validateOntology(saved).ok).toBe(true);
    expect(saved).toContain('"xsd:minInclusive": 6000');
    expect(JSON.parse(extractOntologyFacts(saved)!)).toEqual(JSON.parse(facts.value));
    expect(saved.match(/```json\n/g)).toHaveLength(1);
    expect(saved).not.toMatch(/^#/m);
  });

  it("shows malformed test JSON for correction and never confuses facts with the graph", () => {
    act(() => showOntology(mockChat(), shipping.replace('"individuals": {', '"individuals": }'), note, true));
    expect(document.querySelector("textarea")!.value).toContain('"individuals": }');
    act(() => press("ローカルで判定"));
    expect(document.body.textContent).toContain("事実の入力エラー");
    expect(document.querySelector(".ontology-graph")?.textContent).toContain("送料無料");
  });

  it("saves only comments, keeps local test edits out of the note and rejects concurrent rule changes", async () => {
    const chat = mockChat();
    let content = shipping;
    chat.app.vault.process = vi.fn(async (_file: TFile, fn: (text: string) => string) => {
      content = fn(content);
      return content;
    });
    act(() => showOntology(chat, content, note, true));
    const facts = document.querySelector("textarea")!;
    type(facts, facts.value.replace("4999", "4800"));
    act(() => press("コメントを編集"));
    const fields = document.querySelectorAll<HTMLTextAreaElement>(".ontology-comment-editor textarea");
    type(fields[0], "対象はサンプル\n$&");
    type(fields[1], "送料は除外");
    await act(async () => press("コメントを保存"));
    expect([...document.querySelectorAll(".ontology-comment")].map(p => p.textContent)).toEqual(["対象はサンプル\n$&", "送料は除外"]);
    expect(content.match(/"rdfs:comment"/g)).toHaveLength(2);
    expect(extractOntologyFacts(content)).toBe(extractOntologyFacts(shipping));
    expect(facts.value).toContain("4800");
    act(() => press("コメントを編集"));
    type(document.querySelector(".ontology-comment-editor textarea")!, "");
    await act(async () => press("コメントを保存"));
    expect(content.match(/"rdfs:comment"/g)).toHaveLength(1);
    act(() => press("コメントを編集"));
    type(document.querySelector(".ontology-comment-editor textarea")!, "追記");
    content = content.replace("5000", "7000");
    await act(async () => press("コメントを保存"));
    expect(document.body.textContent).toContain("定義が変更されました");
    expect(content).toContain("7000");
    expect(content).not.toContain("追記");
  });

  it("renders explanations and missing facts from a local model's serialized result", () => {
    const result = { ontology: note.path, status: "ok", individuals: [{
      individual: "item", values: {}, concepts: [{ concept: "Item", status: "unknown", explanation: "Check price", citations: [], missing: [{ message: "price" }] }],
    }] };
    render(h(OntologyCards, {
      calls: [{ id: "1", name: "classify_with_ontology", args: { ontologyId: note.path } }],
      results: [{ toolCallId: "1", result: JSON.stringify(result) }],
    }), root);
    expect(root.textContent).toContain("情報不足");
    expect(root.textContent).toContain("Check price");
  });
});
