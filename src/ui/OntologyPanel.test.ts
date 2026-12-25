// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { h, render } from "preact";
import { act } from "preact/test-utils";
import { compileDecisionTable, extractOntologyJSON, extractOntologyFacts, extractOntologyTests, ontologyDocument, schemaFromJSON, validateOntology } from "onto-ts";
import { type App, type TFile } from "obsidian";
import { discoverOntologies, KnowledgeSelector, registerOntologyCommands } from "./KnowledgeSelector.js";
import { OntologyCards, OntologyContext, showOntology, type OntologyChat } from "./OntologyPanel.js";
import { ontologyTarget, updatedDocument } from "./ontologyUpdate.js";
import { OntologyDiff, reviewRevision } from "./OntologyDiff.js";
import { setLocale } from "../i18n/index.js";

vi.mock("obsidian", () => ({
  TFile: class {},
  Notice: class {},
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
const note = makeFile("Knowledge/Assets.md");
const files = [note, makeFile("Knowledge/Tax.jsonld"), makeFile("Notes/Other.md")];
const schema = JSON.stringify({
  "@context": { ex: "https://example.org/#", owl: "http://www.w3.org/2002/07/owl#" },
  "@graph": [{ "@id": "ex:Item", "@type": "owl:Class" }],
});

function mockChat(): OntologyChat {
  const vault = {
    getFiles: vi.fn(() => files),
    getFolderByPath: vi.fn((root: string) => root === "Knowledge" ? { children: files.filter(f => f.path.startsWith("Knowledge/")) } : null),
    createFolder: vi.fn(),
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
    expect(discoverOntologies(chat.app)).toEqual([note, files[1]]);
    act(() => render(h(OntologyContext.Provider, { value: chat },
      h(KnowledgeSelector, { bundles: [], activeBundleIds: [], onToggleBundle: vi.fn(), classPrefix: "test" })), root));
    act(() => root.querySelector("button")!.click());
    expect(document.body.textContent).toContain("資産");
    expect(chat.app.vault.cachedRead).not.toHaveBeenCalled();
    expect(chat.app.vault.getFiles).not.toHaveBeenCalled();
    const choice = Array.from(document.querySelectorAll("label")).find(el => el.textContent?.includes("資産"))!;
    await act(async () => { choice.querySelector("input")!.click(); });
    expect(chat.select).toHaveBeenCalledWith(note);
    expect(chat.app.vault.cachedRead).toHaveBeenCalledTimes(1);
  });

  it("discovers only the configured subtree, even when its name is a vault prefix", () => {
    const chat = mockChat();
    const inside = makeFile("Team/Rules/jp-tax-okf/ontologies/asset.md");
    const other = makeFile("Team/Rules/index.md");
    const folder = { children: [{ children: [{ children: [inside] }] }, other] };
    vi.mocked(chat.app.vault.getFolderByPath).mockImplementation(root =>
      root === "Team/Rules" ? folder as any : null);
    expect(discoverOntologies(chat.app, "Team\\Rules/")).toEqual([inside]);
    for (const root of ["Team/Rule", "Missing", "../Team/Rules", "/", "C:/outside", ""]) {
      expect(discoverOntologies(chat.app, root)).toEqual([]);
    }
    expect(chat.app.vault.getFiles).not.toHaveBeenCalled();
    expect(chat.app.vault.cachedRead).not.toHaveBeenCalled();
  });

  it("creates a new ontology in the configured folder when it does not exist yet", async () => {
    const chat = { ...mockChat(), knowledgeFolder: () => "Team/Rules" };
    act(() => showOntology(chat));
    expect(document.querySelector("input")!.value).toMatch(/^Team\/Rules\//);
    await act(async () => Array.from(document.querySelectorAll("button")).find(b =>
      b.textContent === "保存してチャットで使用")!.click());
    expect(chat.app.vault.createFolder).toHaveBeenCalledWith("Team/Rules");
    expect(chat.app.vault.create).toHaveBeenCalledWith(expect.stringMatching(/^Team\/Rules\//), expect.any(String));
  });

  it("tests a draft offline, refuses overwrites, then saves and activates the new Markdown file", async () => {
    const chat = mockChat();
    act(() => showOntology(chat));
    const button = (name: string) => Array.from(document.querySelectorAll("button")).find(b => b.textContent === name)!;
    act(() => button("ローカルで判定").click());
    expect(document.querySelector(".ontology-results")?.textContent).toContain("該当");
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
    act(() => showOntology({ ...mockChat(), files: [note] }, schema, note, "test"));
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

  it("tries a form locally, restores just the saved answers and adds a separate test on request", () => {
    const chat = mockChat();
    const store = new Map<string, unknown>();
    chat.app.loadLocalStorage = key => store.get(key);
    chat.app.saveLocalStorage = (key, value) => { if (value == null) store.delete(key); else store.set(key, value); };
    act(() => showOntology(chat, shipping, note, "test"));
    const click = (name: string) => act(() => press(name));
    const input = () => document.querySelector<HTMLInputElement>(".onto-form input")!;
    const fill = (value: string) => act(() => {
      const el = input();
      el.value = value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    click("フォームで試す");
    expect(input().value).toBe("");
    fill("4900");
    expect(document.querySelector(".onto-form-refuted")).toBeTruthy();
    fill("5100");
    expect(document.querySelector(".onto-form-entailed")).toBeTruthy();
    expect(store.size).toBe(0);
    click("元に戻す");
    expect(input().value).toBe("4900");
    click("やり直す");
    click("回答を端末に保存");
    expect(JSON.stringify([...store.values()])).not.toContain("4900");
    fill("4200");
    click("回答を復元");
    expect(input().value).toBe("5100");
    click("保存した回答を削除");
    expect(store.size).toBe(0);
    expect(document.querySelector(".ontology-diff")).toBeNull();
    click("テストに追加");
    const data = JSON.parse(document.querySelector<HTMLTextAreaElement>(".ontology-workspace textarea")!.value);
    expect(data).toHaveLength(2);
    expect(data[0]).toEqual(tests);
    const id = Object.keys(data[1].individuals)[0];
    expect(data[1].individuals[id].values.total).toBe(5100);
    expect(data[1].expected[id].Free).toBe("entailed");
    expect(chat.app.vault.create).not.toHaveBeenCalled();
    click("フォームで試す");
    expect(input().value).toBe("5100");
  });

  it("creates the first test from a blank form", () => {
    const chat = mockChat();
    const plain = shipping.slice(0, shipping.lastIndexOf("```json\n"));
    act(() => showOntology(chat, plain, note, "test"));
    act(() => press("フォームで試す"));
    act(() => press("テストに追加"));
    const cases = JSON.parse(document.querySelector<HTMLTextAreaElement>(".ontology-workspace textarea")!.value);
    expect(Object.values(cases.expected)).toEqual([{ Free: "unknown" }]);
    expect(chat.app.vault.create).not.toHaveBeenCalled();
  });

  it("keeps the test separate from standalone JSON-LD and rejects a snapshot from a different definition", () => {
    const chat = mockChat();
    const snapshot = { format: "onto/session/1", fingerprint: "other", history: [{ total: 20 }] };
    chat.app.loadLocalStorage = () => snapshot;
    act(() => showOntology(chat, shipping, note, "test"));
    act(() => press("フォームで試す"));
    act(() => press("回答を復元"));
    expect(document.querySelector(".onto-form-error")).toBeTruthy();
    expect(document.querySelector<HTMLInputElement>(".onto-form input")?.value).toBe("");
    document.body.replaceChildren();
    act(() => showOntology(chat, extractOntologyJSON(shipping)!, makeFile("test.jsonld"), "test"));
    act(() => press("フォームで試す"));
    expect(document.querySelector(".onto-form")?.textContent).toContain("テスト用 JSON をコピー");
    expect(document.querySelector(".onto-form")?.textContent).not.toContain("テストに追加");
  });

  it("blocks invalid shares, protects the last snapshot and rejects old out-of-range data", () => {
    const chat = mockChat();
    let saved: any;
    chat.app.loadLocalStorage = () => saved;
    chat.app.saveLocalStorage = (_, value) => { saved = JSON.parse(JSON.stringify(value)); };
    const doc = ontologyDocument(schemaFromJSON({
      format: "onto-schema/1", prefix: "https://github.com/takeshy/jp-tax-okf#",
      properties: { business_share_bp: { type: "integer", functional: true } },
      concepts: { Major: { equivalentTo: [{ op: "dataSome", property: "business_share_bp", range: { gt: 5000 } }] } },
    }));
    act(() => showOntology(chat, doc, note, "test"));
    act(() => press("フォームで試す"));
    const button = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>(".onto-form button"))
      .find(b => b.textContent === label)!;
    const input = () => document.querySelector<HTMLInputElement>(".onto-form input")!;
    const fill = (value: string) => act(() => {
      const el = input();
      el.value = value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    fill("50.11");
    act(() => press("回答を端末に保存"));
    expect(saved.history).toEqual([{ business_share_bp: 5011 }]);
    for (const bad of ["150", "-1", "50.123"]) {
      fill(bad);
      expect(input().getAttribute("aria-invalid")).toBe("true");
      for (const name of ["回答を端末に保存", "判定レポートを Markdown でコピー", "テストに追加"]) {
        expect(button(name).disabled).toBe(true);
        act(() => button(name).click());
      }
      expect(saved.history).toEqual([{ business_share_bp: 5011 }]);
      expect(document.querySelector(".onto-form-entailed")).toBeNull();
    }
    act(() => press("回答を復元"));
    expect(input().value).toBe("50.11");
    saved.history[0].business_share_bp = 15000;
    act(() => press("回答を復元"));
    expect(input().value).toBe("50.11");
    expect(document.querySelector(".onto-form-error")?.textContent).toContain("0～100%");
    fill("0");
    expect(button("テストに追加").disabled).toBe(false);
    fill("100");
    act(() => press("テストに追加"));
    const data = JSON.parse(document.querySelector<HTMLTextAreaElement>(".ontology-workspace textarea")!.value);
    expect(data.individuals.item.values.business_share_bp).toBe(10000);
  });

  it("counts a priority-only regression after saving and reopening a form test", () => {
    const base = schemaFromJSON({ format: "onto-schema/1", prefix: "https://example.org/orders#",
      properties: { urgent: { type: "boolean", functional: true } },
      concepts: { Order: { properties: ["urgent"] } } });
    const schema = compileDecisionTable(base, { subject: "Order", rows: [
      { id: "Express", priority: 2, when: { urgent: true }, outcome: "express" },
      { id: "Fallback", priority: 1, when: {}, outcome: "normal" },
    ] }).schema;
    const content = ontologyDocument(schema);
    act(() => showOntology(mockChat(), content, note, "test"));
    const click = (name: string) => act(() => press(name));
    click("フォームで試す");
    const field = document.querySelector<HTMLSelectElement>(".onto-form select")!;
    act(() => {
      field.value = "true";
      field.dispatchEvent(new Event("change", { bubbles: true }));
    });
    click("テストに追加");
    const text = document.querySelector<HTMLTextAreaElement>(".ontology-workspace textarea")!.value;
    expect(JSON.parse(text).expectedDecisions.item).toEqual({ status: "decided", outcome: "express" });
    expect(document.querySelector(".ontology-comparison")?.textContent).toContain("3 件中 3 件が一致");
    const updated = updatedDocument(ontologyTarget(note, content), extractOntologyJSON(content)!, text, content);
    expect(updated).toContain("```decision-expected");
    const duplicate = updatedDocument(ontologyTarget(note, updated), extractOntologyJSON(updated)!,
      JSON.stringify([JSON.parse(text), JSON.parse(text)]), updated);
    expect(duplicate.match(/decision-expected/g)).toHaveLength(2);
    const reduced = updatedDocument(ontologyTarget(note, duplicate), extractOntologyJSON(duplicate)!, text, duplicate);
    expect(reduced.match(/decision-expected/g)).toHaveLength(1);
    expect(extractOntologyTests(reduced)).toHaveLength(1);
    expect(extractOntologyTests(updated)[0]).not.toContain("expectedDecisions");
    const revised = updated.replace(/"priority":\s*2/, '"priority": 0');
    expect(revised).not.toBe(updated);
    document.body.replaceChildren();
    act(() => showOntology(mockChat(), revised, note, "test"));
    const result = document.querySelector(".ontology-comparison")!;
    expect(result.textContent).toContain("3 件中 2 件が一致");
    expect(result.querySelector("td.ontology-refuted")?.textContent).toContain("✗ normal");
    expect(result.querySelectorAll("td.ontology-entailed")).toHaveLength(2);
  });

  it("generates combinations for the selected verdict once and tracks condition coverage", () => {
    act(() => showOntology(mockChat(), shipping, note, "test"));
    expect(document.querySelector(".ontology-metrics")?.textContent).toContain("条件網羅1 / 1");
    expect(document.querySelector(".ontology-metrics")?.textContent).toContain("MC/DC");
    act(() => press("＋ 組み合わせテストを追加"));
    expect(document.body.textContent).toContain("件追加しました");
    act(() => press("＋ 組み合わせテストを追加"));
    expect(document.body.textContent).toContain("追加できる組み合わせはありません");
  });

  it("checks the final outcome when only a decision table priority changes", () => {
    const base = schemaFromJSON({ format: "onto-schema/1", prefix: "https://example.org/buy#",
      properties: { rush: { type: "boolean", functional: true } },
      concepts: { Order: { properties: ["rush"] } } });
    const policy = (priority: number) => ontologyDocument(compileDecisionTable(base, {
      subject: "Order", rows: [
        { id: "Rush", priority, when: { rush: true }, outcome: "express" },
        { id: "Fallback", priority: 1, when: {}, outcome: "standard" },
      ],
    }).schema, { facts: { individuals: { a: { types: ["Order"], values: { rush: true } } },
      expected: { a: { Rush: "entailed" } } } });
    const before = policy(10);
    const revision = reviewRevision(before, policy(0));
    expect(revision?.comparison.decisions?.changed).toBe(1);
    expect(revision?.comparison.changed).toBe(0);
    const container = document.createElement("div");
    act(() => render(h(OntologyDiff, { target: { path: note.path, file: note, before, markdown: true }, after: policy(0) }), container));
    expect(container.querySelector(".ontology-card")?.textContent).toContain("#1 · a · express → standard");
    expect(container.querySelector(".ontology-card")?.textContent).toContain("Rush → Fallback");
    act(() => render(null, container));
    act(() => showOntology(mockChat(), before, note, "test"));
    expect(document.body.textContent).toContain("決定表の最終結果 · express");
    expect(document.body.textContent).toContain("✓ Rush");
    act(() => press("フォームで試す"));
    const field = document.querySelector<HTMLSelectElement>(".onto-form select")!;
    act(() => {
      field.value = "true";
      field.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(document.querySelector(".onto-form-result")?.textContent).toContain("express");
    expect(document.querySelector(".onto-form-results")?.textContent).toContain("条件一致・未採用");
  });

  it("only adds editor actions for marked ontology notes or valid definitions in the clicked editor", () => {
    const chat = mockChat();
    const hooks = new Map<string, (...args: any[]) => void>();
    chat.app.workspace = { on: (event: string, cb: () => void) => hooks.set(event, cb) } as any;
    registerOntologyCommands({ app: chat.app, manifest: { name: "Hub" }, addCommand: vi.fn(), registerEvent: vi.fn() } as any, vi.fn());
    const item = { setTitle: vi.fn().mockReturnThis(), setIcon: vi.fn().mockReturnThis(), onClick: vi.fn() };
    const menu = { addItem: (cb: (i: typeof item) => void) => cb(item) };
    const open = (file: TFile | null, text: string) => {
      item.setTitle.mockClear();
      hooks.get("editor-menu")!(menu, { getValue: () => text }, { file });
      return item.setTitle.mock.calls.map(([title]) => title);
    };
    expect(open(null, shipping)).toEqual([]);
    expect(open(files[2], "An ordinary note")).toEqual([]);
    expect(open(files[2], "```jsonld\n{}\n```")).toEqual([]);
    expect(open(files[2], shipping)).toHaveLength(5);
    expect(open(note, "An unfinished definition")).toEqual([
      "Hub · このオントロジーをチャットで使用", "Hub · オントロジーを検証",
      "Hub · オントロジーをテスト", "Hub · オントロジーの全体図を表示", "Hub · このノートからオントロジーを生成",
    ]);
    expect(chat.app.vault.cachedRead).not.toHaveBeenCalled();
  });

  function updating(original: string, file = note) {
    const chat = { ...mockChat(), files: [file] };
    const doc = { text: original };
    chat.app.vault.read = vi.fn(async () => doc.text);
    chat.app.vault.process = vi.fn(async (_file: TFile, fn: (text: string) => string) => {
      doc.text = fn(doc.text);
      return doc.text;
    });
    return { chat, doc, vault: chat.app.vault };
  }
  const pressAndWait = async (label: string) => {
    await act(async () => { press(label); await new Promise(resolve => setTimeout(resolve, 0)); });
  };
  const selectExisting = async (path: string) => {
    const select = document.querySelector("select")!;
    await act(async () => {
      select.value = path;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  const discounted = shipping.replaceAll("5000", "3000").replaceAll("4999", "2999");

  it("opens the overview without chat, traces a related individual and exports a fresh Canvas", async () => {
    const source = ontologyDocument(schemaFromJSON({
      format: "onto-schema/1", prefix: "https://example.org/#",
      properties: { buyer: { functional: true }, orders: { type: "integer", functional: true } },
      concepts: {
        Discount: { equivalentTo: [{ op: "some", property: "buyer", isA: "Member" }] },
        Member: { label: "会員", equivalentTo: [{ op: "dataSome", property: "orders", range: { gte: 5 } }], subClassOf: ["Customer"] },
        Customer: {}, Other: { label: "孤立した概念" },
      },
    }), { facts: { individuals: { order: { values: { buyer: "alice" } }, alice: { values: { orders: 0 } } },
      expected: { order: { Discount: "refuted" } } } });
    const { chat, vault } = updating(source);
    const reveal = vi.fn(), openFile = vi.fn();
    const commands = new Map<string, (checking: boolean) => boolean>();
    chat.app.workspace = { on: vi.fn(), getActiveFile: () => note, getLeaf: () => ({ openFile }) } as any;
    vi.mocked(vault.cachedRead).mockResolvedValue(source);
    vault.getAbstractFileByPath = path => path === "Knowledge/Assets - 全体図.canvas" ? makeFile(path) : null;
    registerOntologyCommands({ app: chat.app, registerEvent: vi.fn(), addCommand: ({ id, checkCallback }: any) =>
      commands.set(id, checkCallback) } as any, reveal);
    const show = commands.get("ontology-overview")!;
    expect(show(true)).toBe(true);
    expect(vault.cachedRead).not.toHaveBeenCalled();
    await act(async () => { show(false); });
    expect(reveal).not.toHaveBeenCalled();
    const card = (name: string) => document.querySelector<HTMLButtonElement>('[data-concept="' + name + '"]')!;
    expect(document.querySelectorAll(".ontology-map-card")).toHaveLength(4);
    expect(document.querySelectorAll(".ontology-map path")).toHaveLength(2);
    expect(document.querySelectorAll(".ontology-map path[stroke-dasharray]")).toHaveLength(1);
    expect(card("Other").textContent).toContain("孤立した概念");
    expect(card("Member").textContent).not.toContain("alice");
    await pressAndWait("Canvas に出力");
    expect(openFile).toHaveBeenCalledWith(makeFile("Knowledge/Assets - 全体図 2.canvas"));
    const first = vi.mocked(vault.create).mock.calls[0][1];
    expect(first).not.toContain("alice");
    const { nodes, edges } = JSON.parse(first);
    expect(nodes).toHaveLength(4);
    expect(edges).toHaveLength(2);
    expect(edges.some((e: any) => e.label === "必要条件")).toBe(true);
    const select = document.querySelector<HTMLSelectElement>(".ontology-overview select")!;
    act(() => { select.selectedIndex = 1; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(card("Member").dataset.status).toBe("refuted");
    expect(card("Member").textContent).toContain("alice · 非該当");
    expect(card("Member").querySelector("b")?.textContent).toBe("0");
    act(() => card("Member").click());
    expect(document.querySelector(".ontology-graph summary")?.textContent).toContain("会員");
    expect(document.querySelectorAll(".ontology-graph details")).toHaveLength(1);
    act(() => press("← 戻る"));
    expect(document.querySelector('.ontology-tabs [aria-pressed="true"]')?.textContent).toBe("全体図");
    await pressAndWait("Canvas に出力");
    const saved = JSON.parse(vi.mocked(vault.create).mock.calls[1][1]);
    expect(saved.nodes.find((n: any) => n.text.startsWith("**会員**") && n.text.includes("alice")).color).toBe("1");
    expect(vault.process).not.toHaveBeenCalled();
    expect(chat.select).not.toHaveBeenCalled();
  });

  it("shows a rule without tests, a standalone class, and a failed Canvas save", async () => {
    const chat = mockChat();
    vi.mocked(chat.app.vault.create).mockRejectedValue(new Error("Storage full"));
    act(() => showOntology(chat, schema, files[1]));
    act(() => press("全体図"));
    expect(document.querySelector(".ontology-map-card")?.textContent).toBe("Item");
    expect(document.querySelector(".ontology-overview select")).toBeNull();
    await pressAndWait("Canvas に出力");
    expect(chat.app.vault.create).toHaveBeenCalledWith("Knowledge/Tax - 全体図.canvas", expect.any(String));
    expect(document.querySelector(".ontology-overview [role=alert]")?.textContent).toContain("Storage full");
  });

  it("offers oneOf members in the diagram and case editor even without matching case records", () => {
    const source = ontologyDocument(schemaFromJSON({
      format: "onto-schema/1", prefix: "https://example.org/#",
      properties: { level: { range: "Level", functional: true } },
      concepts: { Level: { oneOf: ["basic", "pro"] }, Paid: { equivalentTo: [{ op: "hasValue", property: "level", value: "pro" }] } },
    }), { facts: { individuals: { user: { values: { level: "pro" } } }, expected: { user: { Paid: "entailed" } } } });
    act(() => showOntology(mockChat(), source, note));
    expect(document.querySelector(".ontology-graph")?.textContent).toContain("basic, pro");
    act(() => document.querySelector<HTMLButtonElement>(".ontology-condition")!.click());
    const values = (selector: string) => Array.from(document.querySelectorAll<HTMLOptionElement>(selector), o => o.value);
    expect(values(".ontology-condition-form option")).toEqual(["basic", "pro"]);
    act(() => press("テストデータ"));
    act(() => press("編集"));
    expect(values('.ontology-form select[aria-label="level"] option')).toEqual(["", "basic", "pro"]);
  });

  it("compares a chat draft to a selected note, then writes exactly the reviewed changes", async () => {
    const before = (shipping.replace("type: Ontology", "type: Ontology\ntags: [keep]") +
      "\nKeep this paragraph.\n```json\n{\"unrelated\":true}\n```\n").replaceAll("\n", "\r\n");
    const { chat, vault, doc } = updating(before);
    act(() => render(h(OntologyContext.Provider, { value: chat }, h(OntologyCards, {
      calls: [{ id: "1", name: "validate_ontology", args: {} }],
      results: [{ toolCallId: "1", result: { valid: true, document: discounted } }],
    })), root));
    act(() => press("確認して保存"));
    expect(document.querySelector("select")!.value).toBe("");
    await selectExisting(note.path);
    expect(document.body.textContent).not.toContain("上書き保存");
    act(() => press("差分を確認"));
    expect(document.querySelector(".ontology-diff strong")?.textContent).toBe(note.path);
    // The draft's own expectations were also changed. Replay the original checks separately.
    expect(document.querySelector(".ontology-diff")?.textContent).toContain("新たな不一致 · 1");
    expect(document.querySelector(".ontology-delete")?.textContent).toContain("5000");
    expect(document.querySelector(".ontology-insert")?.textContent).toContain("3000");
    expect(document.querySelector(".ontology-diff-lines")?.textContent).toContain("2999");
    expect(document.body.textContent).toContain("3 件中 3 件が一致");
    act(() => press("編集に戻る"));
    expect(vault.process).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("上書き保存");
    act(() => press("差分を確認"));
    await pressAndWait("上書き保存");
    expect(doc.text).toBe(before.replaceAll("5000", "3000").replaceAll("4999", "2999"));
    expect(vault.process).toHaveBeenCalledTimes(1);
    expect(vault.create).not.toHaveBeenCalled();
  });

  it("keeps tests and class comments omitted from a generated revision and reports mismatches", async () => {
    const before = shipping.replace('"skos:prefLabel": "送料無料"', () => '"rdfs:comment": "keep $& here", "skos:prefLabel": "送料無料"');
    const { chat, doc } = updating(before);
    act(() => showOntology(chat, discounted.split("```json\n")[0]));
    await selectExisting(note.path);
    expect(JSON.parse(document.querySelectorAll("textarea")[1].value)).toEqual(tests);
    act(() => press("差分を確認"));
    expect(document.body.textContent).toContain("3 件中 2 件が一致");
    await pressAndWait("上書き保存");
    expect(doc.text).toContain("keep $& here");
    expect(extractOntologyFacts(doc.text)).toBe(extractOntologyFacts(shipping));
  });

  it("blocks stale edits after review, including changes outside the definition", async () => {
    const { chat, doc, vault } = updating(shipping);
    act(() => showOntology(chat, shipping, note));
    await pressAndWait("ルールとテストを編集");
    act(() => press("差分を確認"));
    expect(document.body.textContent).toContain("保存済みの内容と同じです");
    const raw = document.querySelector("textarea")!;
    type(raw, raw.value.replace("5000", "6000"));
    act(() => press("差分を確認"));
    doc.text += "\nConcurrent edit";
    await pressAndWait("上書き保存");
    expect(doc.text).toBe(shipping + "\nConcurrent edit");
    expect(document.body.textContent).toContain("開き直して");
    expect(vault.create).not.toHaveBeenCalled();
  });

  it("rejects ambiguous targets, invalid tests and a file replaced under the same path", async () => {
    const { chat, vault, doc } = updating(shipping + shipping);
    act(() => showOntology(chat, discounted));
    await selectExisting(note.path);
    expect(document.body.textContent).toContain("特定できません");
    doc.text = shipping;
    await selectExisting(note.path);
    const facts = document.querySelectorAll("textarea")[1];
    type(facts, "{");
    act(() => press("差分を確認"));
    expect(document.body.textContent).toContain("事実の入力エラー");
    expect(document.body.textContent).not.toContain("上書き保存");
    type(facts, extractOntologyFacts(discounted)!);
    act(() => press("差分を確認"));
    vault.getFileByPath = () => makeFile(note.path);
    await pressAndWait("上書き保存");
    expect(vault.process).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("開き直して");
  });

  it("updates raw JSON-LD in place without adding a Markdown wrapper or tests", async () => {
    const { chat, doc } = updating(schema + "\n", files[1]);
    act(() => showOntology(chat, discounted));
    await selectExisting(files[1].path);
    act(() => press("差分を確認"));
    await pressAndWait("上書き保存");
    expect(JSON.parse(doc.text)["@graph"]).toBeDefined();
    expect(doc.text).not.toContain("individuals");
    expect(doc.text.endsWith("\n")).toBe(true);
  });

  it("offers an existing OKF ontology and inserts its first tests without moving surrounding text", async () => {
    const bundle = makeFile("OKF/Policy/ontology.md");
    const before = shipping.split("```json\n")[0] + "## References\nOther material\n";
    const { chat, doc, vault } = updating(before);
    chat.files = [];
    vault.getFileByPath = path => path === bundle.path ? bundle : null;
    setLocale("en");
    act(() => showOntology(chat, discounted, undefined, "validate", bundle.path));
    await selectExisting(bundle.path);
    act(() => press("Review changes"));
    expect(document.querySelector(".ontology-diff")?.textContent).toContain(bundle.path);
    await pressAndWait("Overwrite file");
    expect(extractOntologyFacts(doc.text)).toBe(extractOntologyFacts(discounted));
    expect(doc.text.endsWith("## References\nOther material\n")).toBe(true);
    expect(vault.process).toHaveBeenCalledWith(bundle, expect.any(Function));
  });

  it("renders the parsed rule, runs saved defaults, detects a mismatch and resets without editing the file", () => {
    const chat = mockChat();
    act(() => showOntology(chat, shipping, note, "test"));
    const graph = document.querySelector(".ontology-graph")!;
    expect(graph.closest("details")?.open).toBe(true);
    expect(graph.querySelector("li")?.textContent).toContain("商品合計≥ 5000");
    const facts = document.querySelector("textarea")!;
    expect(JSON.parse(facts.value)).toEqual(tests);
    act(() => press("ローカルで判定"));
    expect(document.body.textContent).toContain("3 件中 3 件が一致");
    expect(document.querySelectorAll(".ontology-comparison tbody tr")).toHaveLength(3);
    type(facts, facts.value.replace("5000", "4999"));
    expect(document.querySelector(".ontology-comparison")?.textContent).toContain("3 件中 2 件が一致");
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
    act(() => showOntology(mockChat(), shipping.replace('"individuals": {', '"individuals": }'), note, "test"));
    expect(document.querySelector("textarea")!.value).toContain('"individuals": }');
    act(() => press("ローカルで判定"));
    expect(document.body.textContent).toContain("事実の入力エラー");
    expect(document.querySelector(".ontology-graph")?.textContent).toContain("送料無料");
  });

  it("edits a threshold on the diagram and immediately retests against fixed expectations before saving", async () => {
    const { chat, doc, vault } = updating(shipping);
    act(() => showOntology(chat, shipping, note, "test"));
    const click = (el: Element) => act(() => (el as HTMLElement).click());
    click(document.querySelector(".ontology-condition")!);
    type(document.querySelector(".ontology-condition-form input")!, "4000");
    act(() => press("適用"));
    expect(document.querySelector(".ontology-graph")?.textContent).toContain("≥ 4000");
    expect(document.querySelector(".ontology-comparison")?.textContent).toContain("3 件中 2 件が一致");
    expect(document.querySelector(".ontology-metrics")?.textContent).toContain("ルール網羅1 / 1");
    act(() => press("テストデータ"));
    expect(document.querySelector(".ontology-verdict .ontology-refuted")?.textContent).toContain("✗ 該当");
    expect(document.querySelector(".ontology-verdict .ontology-entailed")?.textContent).toContain("✓ 該当");
    expect(vault.process).not.toHaveBeenCalled();
    act(() => press("差分を確認"));
    expect(document.querySelector(".ontology-insert")?.textContent).toContain("4000");
    await pressAndWait("上書き保存");
    expect(doc.text).toContain('"xsd:minInclusive": 4000');
    expect(extractOntologyFacts(doc.text)).toBe(extractOntologyFacts(shipping));
  });

  it("edits a duplicate case without changing the original, and saves independent test blocks", async () => {
    const { chat, doc } = updating(shipping);
    act(() => showOntology(chat, shipping, note));
    act(() => press("テストデータ"));
    act(() => press("複製"));
    expect(document.querySelectorAll(".ontology-case")).toHaveLength(3);
    act(() => press("編集"));
    type(document.querySelector('.ontology-form input[aria-label="total"]')!, "5200");
    const goal = document.querySelector<HTMLSelectElement>(".ontology-form select")!;
    act(() => { goal.value = "entailed"; goal.dispatchEvent(new Event("change", { bubbles: true })); });
    act(() => press("適用"));
    expect(document.body.textContent).toContain("6 件中 6 件が一致");
    act(() => press("差分を確認"));
    await pressAndWait("上書き保存");
    const cases = extractOntologyTests(doc.text).map(s => JSON.parse(s));
    expect(cases).toHaveLength(2);
    expect(cases[0]).toEqual(tests);
    expect(cases[1].individuals.below.values.total).toBe(5200);
    expect(cases[1].expected.below.Free).toBe("entailed");
  });

  it("adds unique boundary cases, preserves Markdown and reloads the full suite", async () => {
    const original = shipping + "\n## Links\n\n```json\n{\"other\":1}\n```\n";
    const { chat, doc } = updating(original);
    act(() => showOntology(chat, original, note));
    act(() => press("＋ 境界値テストを追加"));
    expect(document.body.textContent).toContain("6 件中 6 件が一致");
    act(() => press("＋ 境界値テストを追加"));
    expect(document.body.textContent).toContain("追加できる境界値テストはありません");
    act(() => press("差分を確認"));
    await pressAndWait("上書き保存");
    expect(doc.text).toContain("## Links\n\n```json\n{\"other\":1}\n```");
    const cases = extractOntologyTests(doc.text);
    expect(cases).toHaveLength(4);
    expect(cases.slice(1).map(s => JSON.parse(s).individuals.example.values.total)).toEqual([4999, 5000, 5001]);
    act(() => showOntology(chat, doc.text, note, "test"));
    expect(document.body.textContent).toContain("6 件中 6 件が一致");
  });

  it("tries an answer to a missing fact locally without changing any input", () => {
    setLocale("en");
    act(() => showOntology(mockChat(), shipping, note));
    act(() => (document.querySelectorAll(".ontology-comparison tr")[3] as HTMLElement).click());
    const question = document.querySelector<HTMLInputElement>(".ontology-question input")!;
    act(() => { question.value = "5000"; question.dispatchEvent(new Event("input", { bubbles: true })); });
    act(() => press("Try value"));
    expect(document.querySelector(".ontology-question")?.textContent).toContain("Applies");
    expect(document.querySelector(".ontology-comparison")?.textContent).toContain("3 of 3 matched");
    expect(JSON.parse(document.querySelector("textarea")!.value)).toEqual(tests);
    act(() => (document.querySelector(".ontology-condition") as HTMLElement).click());
    type(document.querySelector(".ontology-condition-form input")!, "5500");
    act(() => press("Apply"));
    expect(document.querySelector(".ontology-question input")).toBeTruthy();
    expect(document.querySelector(".ontology-question [role=status]")).toBeNull();
  });

  it("adds only generated tests to an ontology without test blocks", async () => {
    const original = shipping.split("```json\n")[0];
    const { chat, doc } = updating(original);
    act(() => showOntology(chat, original, note, "test"));
    act(() => press("＋ 境界値テストを追加"));
    expect(document.querySelectorAll(".ontology-comparison tbody tr")).toHaveLength(3);
    act(() => press("差分を確認"));
    await pressAndWait("上書き保存");
    expect(extractOntologyTests(doc.text)).toHaveLength(3);
  });

  it("shows individuals with no expected result without counting them as matches", () => {
    act(() => showOntology(mockChat(), shipping, note));
    const data = JSON.parse(extractOntologyFacts(shipping)!);
    delete data.expected.below;
    type(document.querySelector("textarea")!, JSON.stringify(data));
    expect(document.querySelector(".ontology-comparison")?.textContent).toContain("2 件中 2 件が一致");
    expect(document.querySelectorAll(".ontology-comparison tbody tr")).toHaveLength(3);
    act(() => press("テストデータ"));
    act(() => (document.querySelector(".ontology-verdict") as HTMLElement).click());
    expect(document.querySelector(".ontology-proof strong")?.textContent).toContain("below");
  });

  it("rejects strings inside a case array and recovers when they are corrected", () => {
    act(() => showOntology(mockChat(), shipping, note));
    act(() => press("JSON"));
    const area = document.querySelector("textarea")!;
    type(area, JSON.stringify([JSON.stringify(tests)]));
    expect(document.body.textContent).toContain("事実の入力エラー");
    type(area, JSON.stringify([tests]));
    expect(document.body.textContent).toContain("3 件中 3 件が一致");
  });

  it("saves only comments, keeps local test edits out of the note and rejects concurrent rule changes", async () => {
    const chat = mockChat();
    let content = shipping;
    chat.app.vault.process = vi.fn(async (_file: TFile, fn: (text: string) => string) => {
      content = fn(content);
      return content;
    });
    act(() => showOntology(chat, content, note, "test"));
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
