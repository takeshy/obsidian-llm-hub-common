import { afterEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import { builtinFolderPath, getBuiltinSkillMetadata, loadBuiltinSkill, DEFAULT_BUILTIN_SKILL_IDS } from "./builtinSkills.js";
import { configureWorkflowHost, workflowHost } from "../workflow/host.js";
import { watchSkillFiles } from "./skillsLoader.js";

describe("skill-creator built-in skill", () => {
  const original = workflowHost();
  const withSkillsFolder = (folder: string) => configureWorkflowHost({ ...original, getSkillsFolder: () => folder });
  afterEach(() => configureWorkflowHost(original));

  it("is listed but not enabled by default", () => {
    expect(getBuiltinSkillMetadata().map(skill => skill.name)).toContain("skill-creator");
    expect(DEFAULT_BUILTIN_SKILL_IDS).not.toContain("skill-creator");
  });

  it("points at the host's skills folder", () => {
    withSkillsFolder("LLMHub/skills/");
    const skill = loadBuiltinSkill(builtinFolderPath("skill-creator"));
    expect(skill?.instructions).toContain("`LLMHub/skills/<skill-id>/`");
    expect(skill?.instructions).toContain('"LLMHub/skills/<skill-id>/SYSTEM.md"');
    expect(skill?.instructions).not.toContain("{{SKILLS_FOLDER}}");
    expect(skill?.instructions).toContain("Create skill with AI");
    expect(skill?.instructions).toContain("systemPrompt: SYSTEM.md");
    // The worked example uses the real folder too.
    expect(skill?.instructions).toContain("`LLMHub/skills/my-profile/SYSTEM.md`");
  });

  it("falls back to the default skills folder", () => {
    withSkillsFolder("");
    expect(loadBuiltinSkill(builtinFolderPath("skill-creator"))?.instructions).toContain("`skills/<skill-id>/`");
  });
});

describe("watchSkillFiles", () => {
  it("reports SKILL.md changes once, debounced, and unsubscribes", () => {
    vi.useFakeTimers();
    const handlers: Record<string, (...args: unknown[]) => void> = {};
    const offref = vi.fn();
    const app = { vault: {
      on: (name: string, handler: (...args: unknown[]) => void) => { handlers[name] = handler; return name; },
      offref,
    } } as unknown as App;
    const onChange = vi.fn();
    const stop = watchSkillFiles(app, onChange, 50);
    handlers.create({ path: "skills/me/SKILL.md" });
    handlers.modify({ path: "skills/me/SKILL.md" });
    handlers.modify({ path: "notes/today.md" });
    vi.advanceTimersByTime(60);
    expect(onChange).toHaveBeenCalledTimes(1);
    handlers.rename({ path: "skills/new/README.md" }, "skills/old/SKILL.md");
    vi.advanceTimersByTime(60);
    expect(onChange).toHaveBeenCalledTimes(2);
    stop();
    expect(offref).toHaveBeenCalledTimes(4);
    vi.useRealTimers();
  });
});
