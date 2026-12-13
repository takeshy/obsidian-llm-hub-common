import { afterEach, describe, expect, it, vi } from "vitest";
import { Modal, type App } from "obsidian";
import type { LoadedSkill } from "../skills/skillsLoader.js";
import { WorkflowExecutor } from "./executor.js";
import { ExecutionHistoryManager } from "./history.js";
import { processSkillMarkers } from "./skillMarkers.js";
import { createSkillToolset } from "./skillToolset.js";
import type { LiveWorkflowOptions } from "./skillWorkflow.js";

vi.mock("obsidian", async original => ({
  ...await original<typeof import("obsidian")>(), parseYaml: JSON.parse,
}));

const skill: LoadedSkill = {
  name: "demo", folderPath: "skills/demo", skillFilePath: "skills/demo/SKILL.md",
  description: "", instructions: "Translate", references: [], scripts: [],
  workflows: [{ path: "workflow.md", description: "Translate" }],
};
const source = "```workflow\n" + JSON.stringify({
  nodes: [{ id: "copy", type: "variable", name: "result", value: "done" }],
}) + "\n```";
const app = { vault: { getAbstractFileByPath: () => null, adapter: { read: async () => source } } } as unknown as App;

function run(live?: LiveWorkflowOptions) {
  return createSkillToolset(app, [skill], { readSkillMarker: false, vaultToolAllowedFolders: ["work"], live })
    .execute("run_skill_workflow", { workflowId: "demo/workflow", showWorkflowProgress: true });
}

afterEach(() => vi.restoreAllMocks());

describe("skill workflow progress", () => {
  it.each([undefined, false, true])("respects Live progress %s and preserves regular chat, results and history", async show => {
    const open = vi.spyOn(Modal.prototype, "open").mockImplementation(function (this: Modal) {
      this.contentEl.querySelector = () => null;
    });
    const save = vi.spyOn(ExecutionHistoryManager.prototype, "saveRecord").mockResolvedValue(undefined);
    const execute = vi.spyOn(WorkflowExecutor.prototype, "execute");
    const live = show === undefined ? undefined : { showWorkflowProgress: show, signal: new AbortController().signal };
    expect(await run(live)).toMatchObject({ success: true, variables: { result: "done" } });
    expect(open).toHaveBeenCalledTimes(show === false ? 0 : 1);
    expect(save).toHaveBeenCalled();
    expect(execute.mock.calls[0][3]).toMatchObject({ recordHistory: true, vaultToolAllowedFolders: ["work"] });
    expect(execute.mock.calls[0][4]).toMatchObject({
      promptForConfirmation: expect.any(Function), promptForValue: expect.any(Function), promptForDialog: expect.any(Function),
    });
  });

  it("also hides progress when the agent uses a text marker", async () => {
    const open = vi.spyOn(Modal.prototype, "open");
    vi.spyOn(ExecutionHistoryManager.prototype, "saveRecord").mockResolvedValue(undefined);
    const result = await processSkillMarkers(app, "[RUN_WORKFLOW: demo/workflow]", [skill], {
      live: { showWorkflowProgress: false, signal: new AbortController().signal },
    });
    expect(result.followUpMessage).toContain('"result": "done"');
    expect(open).not.toHaveBeenCalled();
  });

  it("cancels a hidden workflow when Live stops and reports the failure", async () => {
    const controller = new AbortController();
    const open = vi.spyOn(Modal.prototype, "open");
    vi.spyOn(WorkflowExecutor.prototype, "execute").mockImplementation(async (_workflow, _input, _log, options) => {
      controller.abort();
      if (options?.abortSignal?.aborted) throw new Error("stopped");
      throw new Error("still running");
    });
    const live = { showWorkflowProgress: false, signal: controller.signal };
    expect(await run(live)).toMatchObject({ error: expect.stringContaining("stopped") });
    expect(await run(live)).toMatchObject({ error: "Live request cancelled" });
    expect(open).not.toHaveBeenCalled();
  });
});
