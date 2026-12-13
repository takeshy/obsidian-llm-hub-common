import { describe, expect, it } from "vitest";
import type { App } from "obsidian";
import { buildSkillSystemPrompt, collectSkillWorkflows, type LoadedSkill } from "../skills/skillsLoader.js";
import { READ_SKILL_TOOL_NAME, SKILL_SCRIPT_TOOL_NAME, SKILL_WORKFLOW_TOOL_NAME } from "../skills/skillTools.js";
import { resolveSkillWorkflowId } from "./skillWorkflow.js";
import { createSkillToolset } from "./skillToolset.js";
import { processSkillMarkers } from "./skillMarkers.js";

const app = { vault: { getAbstractFileByPath: () => null } } as unknown as App;
function skill(overrides: Partial<LoadedSkill> = {}): LoadedSkill {
  return { name: "s", description: "", folderPath: "Skills/s", skillFilePath: "Skills/s/SKILL.md", workflows: [], scripts: [], instructions: "Body", references: [], ...overrides };
}

describe("skill toolset", () => {
  it("offers only the tools the active skills need", () => {
    const names = (skills: LoadedSkill[], runScript?: () => Promise<Record<string, unknown>>) =>
      createSkillToolset(app, skills, { vaultToolAllowedFolders: undefined, readSkillMarker: false, runScript }).tools.map(tool => tool.name);
    expect(names([skill()])).toEqual([]);
    expect(names([skill({ instructions: "" })])).toEqual([READ_SKILL_TOOL_NAME]);
    const withAll = skill({ workflows: [{ path: "workflows/a.md", description: "A" }], scripts: [{ path: "scripts/a.sh", name: "a", description: "A" }] });
    expect(names([withAll])).toEqual([SKILL_WORKFLOW_TOOL_NAME]);
    expect(names([withAll], async () => ({}))).toEqual([SKILL_WORKFLOW_TOOL_NAME, SKILL_SCRIPT_TOOL_NAME]);
  });

  it("refuses tools it did not offer", async () => {
    const toolset = createSkillToolset(app, [skill()], { vaultToolAllowedFolders: undefined, readSkillMarker: false });
    expect(toolset.has(SKILL_WORKFLOW_TOOL_NAME)).toBe(false);
    expect(await toolset.execute(SKILL_WORKFLOW_TOOL_NAME, { workflowId: "x" })).toEqual({ error: `Unknown tool: ${SKILL_WORKFLOW_TOOL_NAME}` });
  });
});

describe("skill markers", () => {
  it("ends the loop when no marker ran", async () => {
    expect(await processSkillMarkers(app, "Plain answer", [skill()])).toEqual({ processedContent: "Plain answer" });
  });

  it("reports unknown skills back to the model", async () => {
    const result = await processSkillMarkers(app, "[READ_SKILL: other]", [skill()]);
    expect(result.followUpMessage).toContain("Unknown skill: other");
  });

  it("runs script markers only through a host runner", async () => {
    const text = "[RUN_SCRIPT: s/a](['x'])";
    expect((await processSkillMarkers(app, text, [skill()])).followUpMessage).toBeUndefined();
    const ran: string[] = [];
    const result = await processSkillMarkers(app, text, [skill()], { runScript: async (id) => { ran.push(id); return { ok: true }; } });
    expect(ran).toEqual(["s/a"]);
    expect(result.followUpMessage).toContain('Script "s/a" result');
  });
});

describe("registered skill workflow IDs", () => {
  const ref = { path: "workflows/workflow.md", description: "Translate", inputVariables: ["text"] };
  const kobun = skill({ name: "kobun", instructions: "", workflows: [ref] });
  const other = skill({ name: "other", workflows: [ref] });
  const id = "kobun/workflows_workflow";
  const vault = { vault: { getAbstractFileByPath: () => null, adapter: {
    read: async (path: string) => {
      if (path.endsWith("SKILL.md")) return "Translate.";
      throw new Error("Missing workflow");
    },
  } } } as unknown as App;

  it("limits the schema to active IDs and read_skill to the requested skill", async () => {
    const set = createSkillToolset(vault, [kobun, other], { vaultToolAllowedFolders: [], readSkillMarker: false });
    const run = set.tools.find(tool => tool.name === SKILL_WORKFLOW_TOOL_NAME)!;
    expect(run.parameters.properties.workflowId.enum).toEqual([id, "other/workflows_workflow"]);
    expect(await set.execute(READ_SKILL_TOOL_NAME, { skillName: "kobun" }))
      .toMatchObject({ workflows: [{ ...ref, workflowId: id }] });
    expect(await set.execute(SKILL_WORKFLOW_TOOL_NAME, { workflowId: "kobun/workflow" }))
      .toMatchObject({ workflowId: id, workflowPath: "Skills/s/workflows/workflow.md" });
  });

  it("inlines registered IDs for a single-turn marker host that preloaded the skill", () => {
    const prompt = buildSkillSystemPrompt([{ ...kobun, instructions: "Translate." }], { cliMode: true });
    expect(prompt).toContain(id);
    expect(prompt).toContain("Translate.");
    expect(prompt).not.toContain("READ_SKILL");
    expect(buildSkillSystemPrompt([kobun], { cliMode: true })).toContain("[READ_SKILL: kobun]");
  });

  it("returns canonical IDs to marker-based models and resolves their short calls", async () => {
    const read = await processSkillMarkers(vault, "[READ_SKILL: kobun]", [kobun]);
    expect(read.followUpMessage).toContain(JSON.stringify({ ...ref, workflowId: id }));
    const run = await processSkillMarkers(vault, "[RUN_WORKFLOW: kobun/workflow]", [kobun]);
    expect(run.followUpMessage).toContain(`Workflow "${id}" result`);
    expect(run.followUpMessage).toContain("Skills/s/workflows/workflow.md");
  });

  it("keeps exact IDs and refuses ambiguous, unknown or cross-skill guesses", () => {
    const short = "kobun/workflow";
    const map = collectSkillWorkflows([kobun, other]);
    expect(resolveSkillWorkflowId(short, map)).toBe(id);
    expect(resolveSkillWorkflowId(id, map)).toBe(id);
    for (const unknown of ["missing/workflow", "workflow", "kobun/unknown"]) {
      expect(resolveSkillWorkflowId(unknown, map)).toBe(unknown);
    }
    const workflows = [ref, { ...ref, path: "alt/workflow.md" }];
    const ambiguous = collectSkillWorkflows([{ ...kobun, workflows }]);
    expect(ambiguous.get(resolveSkillWorkflowId(short, ambiguous))).toBeUndefined();
    const exact = collectSkillWorkflows([{ ...kobun, workflows: [...workflows, { ...ref, path: "workflow.md" }] }]);
    expect(exact.get(resolveSkillWorkflowId(short, exact))?.workflowRef.path).toBe("workflow.md");
  });
});
