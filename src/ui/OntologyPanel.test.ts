// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { h, render } from "preact";
import { act } from "preact/test-utils";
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
    create: vi.fn(async (path: string) => makeFile(path)),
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
