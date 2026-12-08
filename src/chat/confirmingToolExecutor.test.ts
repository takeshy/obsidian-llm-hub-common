import { beforeEach, describe, expect, it, vi } from "vitest";
import { TFile, type App } from "obsidian";
import { applyEdit, getOpenFileAfterApplyPreference, openSavedNote } from "../vault/notes.js";

const state = vi.hoisted(() => ({
  pendingEdit: null as { originalPath: string; newContent: string; originalContent: string; createdAt: number } | null,
  applied: [] as string[],
  discarded: [] as string[],
  confirm: { action: "save" } as { action: string; additionalRequest?: string },
  confirmCalls: 0,
}));

vi.mock("../vault/notes.js", () => ({
  getPendingEdit: () => state.pendingEdit,
  getPendingDelete: () => null,
  getPendingRename: () => null,
  getPendingBulkEdit: () => null,
  getPendingBulkDelete: () => null,
  getPendingBulkRename: () => null,
  applyEdit: vi.fn(async () => { state.applied.push(state.pendingEdit!.originalPath); return { success: true }; }),
  discardEdit: vi.fn(() => { state.discarded.push(state.pendingEdit!.originalPath); }),
  applyDelete: vi.fn(), discardDelete: vi.fn(), applyRename: vi.fn(), discardRename: vi.fn(),
  applyBulkEdit: vi.fn(), discardBulkEdit: vi.fn(), applyBulkDelete: vi.fn(),
  discardBulkDelete: vi.fn(), applyBulkRename: vi.fn(), discardBulkRename: vi.fn(),
  getOpenFileAfterApplyPreference: vi.fn(() => false),
  openSavedNote: vi.fn(),
}));
vi.mock("../ui/workflow/EditConfirmationModal.js", () => ({
  promptForConfirmation: vi.fn(async () => { state.confirmCalls++; return state.confirm; }),
  promptForDeleteConfirmation: vi.fn(), promptForRenameConfirmation: vi.fn(),
  promptForBulkEditConfirmation: vi.fn(), promptForBulkDeleteConfirmation: vi.fn(),
  promptForBulkRenameConfirmation: vi.fn(),
}));

const { createConfirmingToolExecutor } = await import("./confirmingToolExecutor.js");
const { promptForConfirmation } = await import("../ui/workflow/EditConfirmationModal.js");

const app = {} as App;
const pending = (path: string, createdAt: number) =>
  ({ originalPath: path, newContent: "new", originalContent: "old", createdAt });

beforeEach(() => {
  vi.clearAllMocks();
  state.pendingEdit = null;
  state.applied = [];
  state.discarded = [];
  state.confirm = { action: "save" };
  state.confirmCalls = 0;
});

describe("createConfirmingToolExecutor", () => {
  it.each(["save", "cancel"])("does not %s a replacement proposal after showing the original", async (action) => {
    const replacement = pending("Notes/b.md", 2);
    vi.mocked(promptForConfirmation).mockImplementationOnce(async () => {
      state.pendingEdit = replacement;
      return { action: action as "save" | "cancel" };
    });
    const wrapper = createConfirmingToolExecutor(async () => {
      state.pendingEdit = pending("Notes/a.md", 1);
      return { success: true };
    }, app, () => false, () => {});
    const result = await wrapper.executeToolCall("propose_edit", {});
    expect(result.success).toBe(false);
    expect(state.applied).toEqual([]);
    expect(state.discarded).toEqual([]);
    expect(state.pendingEdit).toBe(replacement);
  });

  it("recognizes distinct proposals created in the same millisecond", async () => {
    state.pendingEdit = pending("Notes/a.md", 1);
    const wrapper = createConfirmingToolExecutor(async () => {
      state.pendingEdit = pending("Notes/b.md", 1);
      return { success: true };
    }, app, () => false, () => {});
    await wrapper.executeToolCall("propose_edit", {});
    expect(state.applied).toEqual(["Notes/b.md"]);
  });
  it("confirms and applies the edit this call created", async () => {
    const base = vi.fn(async () => { state.pendingEdit = pending("Notes/a.md", 1); return { success: true }; });
    const wrapper = createConfirmingToolExecutor(base, app, () => false, () => {});

    const result = await wrapper.executeToolCall("propose_edit", {});

    expect(result).toMatchObject({ applied: true });
    expect(state.applied).toEqual(["Notes/a.md"]);
    expect(wrapper.processedEdits).toEqual([{ originalPath: "Notes/a.md", status: "applied" }]);
  });

  it("ignores a pending edit this call did not create", async () => {
    // A leftover from an earlier call would otherwise be confirmed and applied
    // under the wrong tool call.
    state.pendingEdit = pending("Notes/stale.md", 1);
    const base = vi.fn(async () => ({ success: true }));
    const wrapper = createConfirmingToolExecutor(base, app, () => false, () => {});

    const result = await wrapper.executeToolCall("propose_edit", {});

    expect(state.confirmCalls).toBe(0);
    expect(state.applied).toEqual([]);
    expect(result).toEqual({ success: true });
  });

  it("does not confirm anything when the tool itself failed", async () => {
    const base = vi.fn(async () => { state.pendingEdit = pending("Notes/a.md", 2); return { success: false, error: "denied" }; });
    const wrapper = createConfirmingToolExecutor(base, app, () => false, () => {});

    await wrapper.executeToolCall("propose_edit", {});

    expect(state.confirmCalls).toBe(0);
    expect(state.applied).toEqual([]);
  });

  it.each([true, false])("uses openFile=%s for scoped auto-approval and slash commands", async openFile => {
    vi.mocked(getOpenFileAfterApplyPreference).mockReturnValue(openFile);
    for (const slash of [false, true]) {
      const wrapper = createConfirmingToolExecutor(async () => {
        state.pendingEdit = pending("Notes/a.md", 3);
        return { success: true };
      }, app, () => slash, () => {}, { enabled: !slash, target: "Notes/" });
      await wrapper.executeToolCall("propose_edit", {});
      expect(applyEdit).toHaveBeenLastCalledWith(app, { openFile });
    }
    expect(state.confirmCalls).toBe(0);
  });

  it.each([true, false])("uses openFile=%s for successful direct chat writes", async openFile => {
    vi.mocked(getOpenFileAfterApplyPreference).mockReturnValue(openFile);
    const file = new TFile();
    const host = { vault: { getAbstractFileByPath: () => file } } as unknown as App;
    const wrapper = createConfirmingToolExecutor(async () => ({ success: true, path: "New.md" }), host, () => false, () => {});
    for (const name of ["create_note", "update_note"]) await wrapper.executeToolCall(name, {});
    expect(openSavedNote).toHaveBeenCalledTimes(openFile ? 2 : 0);
  });

  it("writes without asking when the send is allowed to", async () => {
    const base = vi.fn(async () => { state.pendingEdit = pending("Notes/a.md", 3); return { success: true }; });
    const wrapper = createConfirmingToolExecutor(base, app, () => true, () => {});

    await wrapper.executeToolCall("propose_edit", {});

    expect(state.confirmCalls).toBe(0);
    expect(state.applied).toEqual(["Notes/a.md"]);
  });

  it("stops the run once the user cancels, instead of asking again per call", async () => {
    state.confirm = { action: "cancel" };
    let cancelled = 0;
    let createdAt = 10;
    const base = vi.fn(async () => { state.pendingEdit = pending("Notes/a.md", createdAt++); return { success: true }; });
    const wrapper = createConfirmingToolExecutor(base, app, () => false, () => { cancelled++; });

    await wrapper.executeToolCall("propose_edit", {});
    const second = await wrapper.executeToolCall("propose_edit", {});

    expect(cancelled).toBe(1);
    expect(state.confirmCalls).toBe(1);
    expect(second).toEqual({ cancelled: true, message: "User cancelled the edit" });
    expect(base).toHaveBeenCalledTimes(1);
  });

  it("passes the user's feedback back for the caller to send on", async () => {
    state.confirm = { action: "cancel", additionalRequest: "shorter please" };
    const base = vi.fn(async () => { state.pendingEdit = pending("Notes/a.md", 4); return { success: true }; });
    const wrapper = createConfirmingToolExecutor(base, app, () => false, () => {});

    const result = await wrapper.executeToolCall("propose_edit", {});

    expect(wrapper.pendingAdditionalRequest.current)
      .toEqual({ filePath: "Notes/a.md", request: "shorter please" });
    expect(result).toMatchObject({ applied: false, message: "User requested changes" });
    expect(state.discarded).toEqual(["Notes/a.md"]);
  });

  it("leaves a tool it does not confirm untouched", async () => {
    const base = vi.fn(async () => ({ success: true, content: "note text" }));
    const wrapper = createConfirmingToolExecutor(base, app, () => false, () => {});

    expect(await wrapper.executeToolCall("read_note", { fileName: "a.md" }))
      .toEqual({ success: true, content: "note text" });
  });
});
