import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import { NodeEditorModal } from "./NodeEditorModal.js";
import { t } from "../../i18n/index.js";

const state = vi.hoisted(() => ({
  settings: [] as any[],
  getOptions: undefined as undefined | ((name?: string) => { jevEnabled: boolean; searchUntilFound: boolean }),
}));
// The modal imports the host module directly, so configure its real singleton.
import { configureWorkflowHost, type WorkflowHost } from "../../workflow/host.js";

vi.mock("obsidian", async importOriginal => {
  const original = await importOriginal<typeof import("obsidian")>();
  class Control {
    value: unknown;
    disabled = false;
    selectEl = this;
    change = (_value: any) => {};
    setValue(value: unknown) { this.value = value; return this; }
    setDisabled(value: boolean) { this.disabled = value; return this; }
    setPlaceholder() { return this; }
    options: string[] = [];
    inputEl = {
      setAttribute: () => {},
      parentElement: { createEl: () => ({ id: "", createEl: (_tag: string, option: { value: string }) => { this.options.push(option.value); } }) },
    };
    addOption(value: string) { this.options.push(value); return this; }
    onChange(callback: (value: any) => void) { this.change = callback; return this; }
  }
  return { ...original, Setting: class {
    name = "";
    visible = true;
    control?: Control;
    settingEl = { toggle: (visible: boolean) => { this.visible = visible; } };
    constructor() { state.settings.push(this); }
    setName(name: string) { this.name = name; return this; }
    setDesc() { return this; }
    addText(callback: (control: Control) => void) { this.control = new Control(); callback(this.control); return this; }
    addDropdown(callback: (control: Control) => void) { this.control = new Control(); callback(this.control); return this; }
    addToggle(callback: (control: Control) => void) { this.control = new Control(); callback(this.control); return this; }
  } };
});

function editor(properties: Record<string, string>) {
  state.settings = [];
  const onSave = vi.fn();
  const modal = new NodeEditorModal(new App(), { id: "answer", type: "command", properties }, onSave);
  const internal = modal as any;
  for (const method of ["addTextField", "addTextArea", "addDropdown", "addLinkField"]) internal[method] = vi.fn();
  let change = () => {};
  internal.renderPropertyFields({ addEventListener: (_name: string, callback: () => void) => { change = callback; } });
  const checkbox = state.settings.find(setting => setting.name === t("search.searchUntilFound"));
  const search = state.settings.find(setting => setting.name === t("nodeEditor.search"));
  return { checkbox, search, change, onSave, save: () => internal.save() };
}

beforeEach(() => {
  state.settings = [];
  state.getOptions = undefined;
  configureWorkflowHost({
    getModelOptions: () => [], getRagSettingNames: () => ["Notes", "PDFs"], getMcpServerNames: () => [],
    getRagSearchOptions: (name?: string) => state.getOptions!(name),
  } as WorkflowHost);
});

it("edits an ontology node and clears the ordinary next link when branches are set", async () => {
  const onSave = vi.fn();
  const modal = new NodeEditorModal(new App(), {
    id: "check", type: "ontology", properties: { path: "rules.md", individual: "event", concepts: "HasSeats",
      facts: "{{facts}}", saveTo: "verdict" }, next: "tail",
  }, onSave) as any;
  const toggle = vi.fn();
  modal.addLinkField = vi.fn(() => ({ settingEl: { toggle } }));
  modal.addTextField = vi.fn();
  modal.addTextArea = vi.fn();
  let update = () => {};
  modal.renderPropertyFields({ addEventListener: (_event: string, fn: () => void) => { update = fn; } });
  expect(toggle).toHaveBeenCalledWith(true);
  expect(modal.addTextField.mock.calls.map((call: unknown[]) => call[1])).toEqual(["path", "individual", "concepts", "saveTo"]);
  expect(modal.addTextArea.mock.calls.map((call: unknown[]) => call[1])).toContain("facts");
  modal.editedProperties.branches = '{"entailed":"tail","refuted":"end","unknown":"ask"}';
  update();
  expect(toggle).toHaveBeenLastCalledWith(false);
  await modal.save();
  expect(onSave.mock.calls[0][0]).toMatchObject({ next: undefined, properties: { branches: modal.editedProperties.branches } });
});

describe("Workflow Jev checkbox", () => {
  it("inherits the index preference and saves an explicit OFF override", async () => {
    state.getOptions = () => ({ jevEnabled: true, searchUntilFound: true });
    const view = editor({ ragSetting: "Notes" });
    expect(view.checkbox.visible).toBe(true);
    expect(view.checkbox.control.value).toBe(true);
    view.checkbox.control.change(false);
    await view.save();
    expect(view.onSave.mock.calls[0][0].properties.ragSearchUntilFound).toBe("false");
    const reopened = editor(view.onSave.mock.calls[0][0].properties);
    expect(reopened.checkbox.control.value).toBe(false);
  });

  it("leaves the preference inherited until the checkbox is changed", async () => {
    state.getOptions = () => ({ jevEnabled: true, searchUntilFound: true });
    const view = editor({ ragSetting: "Notes" });
    await view.save();
    expect(view.onSave.mock.calls[0][0].properties).not.toHaveProperty("ragSearchUntilFound");
  });

  it("updates availability when the selected index changes", () => {
    state.getOptions = name => ({ jevEnabled: name === "Notes", searchUntilFound: name === "Notes" });
    const view = editor({ ragSetting: "PDFs" });
    expect(view.checkbox.visible).toBe(false);
    view.search.control.change("Notes");
    view.change();
    expect(view.checkbox.visible).toBe(true);
    expect(view.checkbox.control.value).toBe(true);
    view.search.control.change("__websearch__");
    view.change();
    expect(view.checkbox.visible).toBe(false);
  });

  it("hides the checkbox for hosts without Jev support", () => {
    configureWorkflowHost({ getModelOptions: () => [], getRagSettingNames: () => [], getMcpServerNames: () => [] } as unknown as WorkflowHost);
    expect(editor({}).checkbox).toBeUndefined();
  });
});

describe("rag-sync RAG setting field", () => {
  it("shows a variable expression, suggests the host's settings and saves typed text", async () => {
    state.settings = [];
    const onSave = vi.fn();
    const modal = new NodeEditorModal(new App(), { id: "sync", type: "rag-sync", properties: { ragSetting: "{{settingName}}" } }, onSave);
    const internal = modal as any;
    for (const method of ["addTextField", "addTextArea", "addLinkField"]) internal[method] = vi.fn();
    internal.renderPropertyFields({ addEventListener: () => {} });
    const field = state.settings.find(setting => setting.name === t("nodeEditor.ragSetting"));

    expect(field.control.value).toBe("{{settingName}}");
    expect(field.control.options).toEqual(["Notes", "PDFs"]);
    field.control.change("{{other}}");
    await internal.save();
    expect(onSave.mock.calls[0][0].properties.ragSetting).toBe("{{other}}");
  });
});


describe("decision editor", () => {
  it("offers decision models separately from chat models, retains branch links and saves overrides", async () => {
    state.settings = [];
    configureWorkflowHost({ getModelOptions: () => [{ value: "chat", label: "Chat" }],
      getDecisionModelOptions: () => [{ value: "gemini-decision-2", label: "Gemini" }],
    } as unknown as WorkflowHost);
    const onSave = vi.fn();
    const modal = new NodeEditorModal(new App(), { id: "judge", type: "decision", properties: { prompt: "Urgent?", input: "{{text}}" }, trueNext: "yes", falseNext: "no" }, onSave);
    const internal = modal as any;
    for (const method of ["addTextField", "addTextArea", "addLinkField"]) internal[method] = vi.fn();
    internal.renderPropertyFields({});
    const field = state.settings.find(setting => setting.name === t("nodeEditor.model"));
    expect(field.control.options).toEqual(["", "gemini-decision-2"]);
    field.control.change("gemini-decision-2");
    expect(internal.addLinkField.mock.calls.map((args: any[]) => args[1])).toEqual(["trueNext", "falseNext"]);
    await internal.save();
    expect(onSave.mock.calls[0][0]).toMatchObject({ properties: { model: "gemini-decision-2", input: "{{text}}" }, trueNext: "yes", falseNext: "no" });
  });
});

describe("Gemini Decision 1 upgrades", () => {
  it.each([
    ["gemini-decision-1", "gemini-decision-2"],
    ["api:work:gemini-decision-1", "api:work:gemini-decision-2"],
    ["api:work:other-model", "api:work:other-model"],
  ])("opens a decision node saved with %s as %s", async (saved, expected) => {
    state.settings = [];
    configureWorkflowHost({ getModelOptions: () => [], getDecisionModelOptions: () => [] } as unknown as WorkflowHost);
    const onSave = vi.fn();
    const modal = new NodeEditorModal(new App(), { id: "judge", type: "decision", properties: { prompt: "Urgent?", model: saved } }, onSave);
    await (modal as any).save();
    expect(onSave.mock.calls[0][0].properties.model).toBe(expected);
  });
});

describe("decision modes in the editor", () => {
  it.each(["score", "choice"])("edits %s criteria and preserves the relevant routing fields", async mode => {
    state.settings = [];
    const onSave = vi.fn();
    const modal = new NodeEditorModal(new App(), { id: "judge", type: "decision", properties: { decisionType: mode }, trueNext: "yes", falseNext: "no" }, onSave);
    const internal = modal as any;
    for (const method of ["addTextField", "addTextArea", "addLinkField"]) internal[method] = vi.fn();
    internal.renderPropertyFields({});
    expect(internal.addTextArea.mock.calls.map((args: any[]) => args[1])).toContain("criteria");
    if (mode === "choice") {
      expect(internal.addTextArea.mock.calls.map((args: any[]) => args[1])).toContain("branches");
      expect(internal.addLinkField).not.toHaveBeenCalled();
    } else {
      expect(internal.addTextField.mock.calls.map((args: any[]) => args[1])).toContain("threshold");
      expect(internal.addLinkField.mock.calls.map((args: any[]) => args[1])).toEqual(["trueNext", "falseNext"]);
    }
    await internal.save();
    expect(onSave.mock.calls[0][0].properties.decisionType).toBe(mode);
  });
});

describe("multiple-question editor", () => {
  it("edits named questions and uses next rather than boolean branch fields", () => {
    state.settings = [];
    const modal = new NodeEditorModal(new App(), { id: "judge", type: "decision", properties: { decisionType: "batch", saveTo: "results" } }, vi.fn());
    const internal = modal as any;
    for (const method of ["addTextField", "addTextArea", "addLinkField"]) internal[method] = vi.fn();
    internal.renderPropertyFields({});
    const fields = internal.addTextArea.mock.calls.map((args: any[]) => args[1]);
    expect(fields).toContain("questions");
    expect(fields).not.toContain("prompt");
    expect(fields).not.toContain("criteria");
    expect(internal.addLinkField.mock.calls.map((args: any[]) => args[1])).toEqual(["next"]);
  });
});
