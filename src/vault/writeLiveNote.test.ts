import { beforeEach, describe, expect, it, vi } from "vitest";
import { MarkdownView, TFile, type App } from "obsidian";
import { writeLiveNote } from "./writeLiveNote.js";

const { preview, confirm, close, openSaved } = vi.hoisted(() => ({
  preview: vi.fn(), confirm: vi.fn(), close: vi.fn(), openSaved: vi.fn(),
}));
vi.mock("../ui/workflow/EditConfirmationModal.js", () => ({
  EditConfirmationModal: class {
    constructor(_app: App, ...args: unknown[]) { preview(...args); }
    openAndWait = confirm;
    close = close;
  },
}));
vi.mock("./notes.js", () => ({ openSavedNote: openSaved }));
beforeEach(() => vi.resetAllMocks());

function fixture() {
  const file = Object.assign(new TFile(), { path: "Shared/current.md" });
  let text = "Unsaved text";
  const editor = {
    getValue: () => text, offsetToPos: (n: number) => ({ line: 0, ch: n }),
    replaceRange: (insert: string, from: { ch: number }, to: { ch: number }) => { text = text.slice(0, from.ch) + insert + text.slice(to.ch); },
  };
  const view = Object.assign(new MarkdownView(), { file, editor });
  const vault = {
    getFileByPath: (path: string) => path === file.path ? file : null, create: vi.fn(async (path: string) => ({ path })),
    read: vi.fn(async () => text), process: vi.fn(async (_file, transform) => { text = transform(text); }),
  };
  const workspace = { getMostRecentLeaf: vi.fn(() => ({ view })), getLeavesOfType: vi.fn(() => [{ view }]) };
  const app = { vault, workspace } as unknown as App;
  const controller = new AbortController();
  const options = { getAllowedFolders: () => ["Shared"], approval: { enabled: false, target: "Shared/" }, maxChars: 4000, signal: controller.signal };
  const append = () => writeLiveNote(app, "append_to_note", { path: file.path, content: "Dictation" }, options);
  const edit = (oldText = "Unsaved", content = "Edited") => writeLiveNote(app, "edit_note", { oldText, content }, options);
  const create = (path: string) => writeLiveNote(app, "create_note", { path, content: "Line 1\nLine 2" }, options);
  return { app, file, vault, workspace, controller, options, append, edit, create, getText: () => text, setText: (value: string) => { text = value; } };
}

describe("Live note writes", () => {
  it("uses the chat dialog for create, append and edit, with the unsaved original", async () => {
    const f = fixture();
    confirm.mockResolvedValue({ action: "save", openFile: true });
    await f.create("Shared/new");
    expect(preview).toHaveBeenLastCalledWith("Shared/new.md", "Line 1\nLine 2", "create", undefined);
    await f.append();
    expect(preview).toHaveBeenLastCalledWith(f.file.path, "Unsaved text\nDictation", "append", "Unsaved text");
    await f.edit();
    expect(preview).toHaveBeenLastCalledWith(f.file.path, "Edited text\nDictation", "overwrite", "Unsaved text\nDictation");
    expect(f.getText()).toBe("Edited text\nDictation");
    expect(openSaved).toHaveBeenCalledTimes(3);
    expect(f.vault.process).not.toHaveBeenCalled();
  });

  it("honors scope and chat auto-approval for the normalized path", async () => {
    const f = fixture();
    f.options.approval = { enabled: true, target: "Shared/current.md" };
    await f.edit();
    confirm.mockResolvedValueOnce({ action: "cancel" });
    expect(await f.create("Shared/two")).toHaveProperty("error");
    expect(await f.create("Private/note")).toHaveProperty("error");
    expect(confirm).toHaveBeenCalledOnce();
    expect(f.vault.create).not.toHaveBeenCalled();
    expect(openSaved).not.toHaveBeenCalled();
  });

  it("returns requested changes without saving", async () => {
    const f = fixture();
    confirm.mockResolvedValue({ action: "edit", additionalRequest: "Keep the title." });
    expect(await f.edit()).toEqual({ saved: false, path: f.file.path, additionalRequest: "Keep the title." });
    expect(f.getText()).toBe("Unsaved text");
  });

  it("requires one exact original and preserves literal replacement characters", async () => {
    const f = fixture();
    f.options.approval.enabled = true;
    f.setText("aaaa text");
    await expect(f.edit("aaa")).rejects.toThrow("exactly once");
    await expect(f.edit("absent")).rejects.toThrow("exactly once");
    await f.edit("text", "$&");
    await f.edit("aaaa ", "");
    expect(f.getText()).toBe("$&");
  });

  it("applies a reviewed edit atomically to a closed file", async () => {
    const f = fixture();
    f.workspace.getMostRecentLeaf.mockReturnValue(null!);
    f.workspace.getLeavesOfType.mockReturnValue([]);
    confirm.mockResolvedValue({ action: "save" });
    const edit = () => writeLiveNote(f.app, "edit_note", { path: f.file.path, oldText: "Unsaved", content: "Edited" }, f.options);
    await edit();
    expect(f.getText()).toBe("Edited text");
    f.vault.process.mockImplementationOnce(async (_, transform) => { f.setText("External edit"); transform(f.getText()); });
    await expect(f.append()).rejects.toThrow("changed during review");
    expect(f.getText()).toBe("External edit");
  });

  it("checks the editor, resolved file and allowed folders again after review", async () => {
    const f = fixture();
    confirm.mockImplementationOnce(() => { f.setText("Concurrent edit"); return { action: "save" }; });
    await expect(f.edit()).rejects.toThrow("changed during review");
    confirm.mockImplementationOnce(() => { f.file.path = "Shared/renamed.md"; return { action: "save" }; });
    await expect(f.append()).rejects.toThrow("target note changed");
    let folders = ["Shared"];
    f.options.getAllowedFolders = () => folders;
    confirm.mockImplementationOnce(() => { folders = ["Other"]; return { action: "save" }; });
    await expect(f.create("Shared/new")).rejects.toThrow("Access denied");
    expect(f.getText()).toBe("Concurrent edit");
    expect(f.vault.create).not.toHaveBeenCalled();
  });

  it("closes a pending preview on abort and ignores late approval", async () => {
    const f = fixture();
    confirm.mockImplementationOnce(() => new Promise(resolve => close.mockImplementationOnce(() => resolve({ action: "save" }))));
    const pending = f.edit();
    f.controller.abort();
    await expect(pending).rejects.toThrow();
    expect(close).toHaveBeenCalledOnce();
    expect(f.getText()).toBe("Unsaved text");
  });
});
