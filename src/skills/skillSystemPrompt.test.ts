import { describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";

vi.mock("obsidian", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  parseYaml: (source: string) => Object.fromEntries(source.split(/\r?\n/).flatMap(line => {
    const match = line.match(/^([A-Za-z0-9_-]+):\s*["']?(.*?)["']?\s*$/);
    return match ? [[match[1], match[2]]] : [];
  })),
}));

import { TFile, TFolder } from "obsidian";
import {
  buildChatSystemPromptSuffix,
  buildSkillSystemPromptFiles,
  discoverSkills,
  readSkillBody,
  resolveSkillSystemPromptPath,
  type SkillMetadata,
} from "./skillsLoader.js";
import { formatCurrentDateTime } from "../core/currentDateTime.js";

function file(path: string): TFile {
  const entry = new TFile();
  entry.path = path;
  entry.name = path.split("/").pop() ?? path;
  return entry;
}

function folder(path: string, children: unknown[] = []): TFolder {
  const entry = new TFolder();
  entry.path = path;
  entry.name = path.split("/").pop() ?? path;
  (entry as unknown as { children: unknown[] }).children = children;
  return entry;
}

function appWith(files: Record<string, string>): App {
  return {
    vault: {
      adapter: {
        read: (path: string) => path in files
          ? Promise.resolve(files[path])
          : Promise.reject(new Error(`ENOENT: ${path}`)),
        list: () => Promise.reject(new Error("missing")),
      },
    },
  } as unknown as App;
}

function skill(name: string, systemPromptPath?: string): SkillMetadata {
  return { name, description: "", folderPath: `skills/${name}`, skillFilePath: `skills/${name}/SKILL.md`, workflows: [], scripts: [], systemPromptPath };
}

describe("resolveSkillSystemPromptPath", () => {
  it("resolves a path relative to the skill folder", () => {
    expect(resolveSkillSystemPromptPath("skills/me", "SYSTEM.md")).toBe("skills/me/SYSTEM.md");
    expect(resolveSkillSystemPromptPath("skills/me", "./prompts/system.md")).toBe("skills/me/prompts/system.md");
  });

  it("ignores values that are missing or leave the skill folder", () => {
    expect(resolveSkillSystemPromptPath("skills/me", undefined)).toBeUndefined();
    expect(resolveSkillSystemPromptPath("skills/me", "")).toBeUndefined();
    expect(resolveSkillSystemPromptPath("skills/me", "../other/SYSTEM.md")).toBeUndefined();
    expect(resolveSkillSystemPromptPath("skills/me", "/etc/passwd")).toBeUndefined();
    expect(resolveSkillSystemPromptPath("skills/me", "a\\b.md")).toBeUndefined();
  });
});

describe("discoverSkills", () => {
  it("reads systemPrompt from SKILL.md frontmatter", async () => {
    const skillFile = file("skills/me/SKILL.md");
    const skillFolder = folder("skills/me", [skillFile]);
    const root = folder("skills", [skillFolder]);
    const byPath: Record<string, unknown> = { skills: root, "skills/me": skillFolder, "skills/me/SKILL.md": skillFile };
    const app = {
      vault: {
        getAbstractFileByPath: (path: string) => byPath[path] ?? null,
        cachedRead: () => Promise.resolve("---\nname: me\ndescription: About me\nsystemPrompt: SYSTEM.md\n---\nBody"),
        adapter: { read: () => Promise.reject(new Error("missing")), list: () => Promise.reject(new Error("missing")) },
      },
    } as unknown as App;
    const discovered = (await discoverSkills(app, "skills")).find(entry => entry.folderPath === "skills/me");
    expect(discovered?.systemPromptPath).toBe("skills/me/SYSTEM.md");
  });
});

describe("buildSkillSystemPromptFiles", () => {
  it("appends each file in skill order without frontmatter", async () => {
    const app = appWith({
      "skills/a/SYSTEM.md": "---\ntitle: x\n---\nI am Takeshi.\n",
      "skills/b/SYSTEM.md": "Answer in Japanese.",
    });
    expect(await buildSkillSystemPromptFiles(app, [skill("a", "skills/a/SYSTEM.md"), skill("none"), skill("b", "skills/b/SYSTEM.md")]))
      .toBe("\n\nI am Takeshi.\n\nAnswer in Japanese.");
  });

  it("skips a file that does not exist", async () => {
    const app = appWith({});
    expect(await buildSkillSystemPromptFiles(app, [skill("a", "skills/a/SYSTEM.md")])).toBe("");
  });
});

describe("current date and time", () => {
  it("formats local date, English weekday, 24-hour time and UTC offset", () => {
    const now = new Date(2026, 10, 29, 9, 40);
    const offset = -now.getTimezoneOffset();
    const sign = offset >= 0 ? "+" : "-";
    const hours = String(Math.floor(Math.abs(offset) / 60)).padStart(2, "0");
    const minutes = String(Math.abs(offset) % 60).padStart(2, "0");
    expect(formatCurrentDateTime(now)).toBe(`2026-11-29 (Sunday) 09:40 (UTC${sign}${hours}:${minutes})`);
    expect(formatCurrentDateTime(new Date(2026, 10, 30, 23, 5))).toMatch(/^2026-11-30 \(Monday\) 23:05 \(UTC[+-]\d{2}:\d{2}\)$/);
  });

  it("comes after the skill prompts", async () => {
    const now = new Date(2026, 10, 29, 9, 40);
    const app = appWith({ "skills/a/SYSTEM.md": "Skill prompt" });
    expect(await buildChatSystemPromptSuffix(app, [skill("a", "skills/a/SYSTEM.md")], now))
      .toBe(`\n\nSkill prompt\n\n## Current date and time\n${formatCurrentDateTime(now)}`);
  });
});

describe("skills in a dot-folder", () => {
  // Obsidian's Vault index has no entries for ".skills"; only the adapter does.
  const files: Record<string, string> = {
    ".skills/my-profile/SKILL.md": "---\nname: my-profile\ndescription: Profile\nsystemPrompt: SYSTEM.md\n---\nFollow the profile.",
    ".skills/my-profile/SYSTEM.md": "- Lives in Yokohama",
    ".skills/my-profile/references/notes.md": "Reference text",
  };
  const app = {
    vault: {
      getAbstractFileByPath: () => null,
      adapter: {
        exists: (path: string) => Promise.resolve(path === ".skills" || path === ".skills/empty" || path === ".skills/my-profile" || path in files),
        read: (path: string) => path in files ? Promise.resolve(files[path]) : Promise.reject(new Error("missing")),
        list: (path: string) => {
          if (path === ".skills") return Promise.resolve({ folders: [".skills/my-profile", ".skills/empty"], files: [] });
          if (path === ".skills/my-profile/references") return Promise.resolve({ folders: [], files: [".skills/my-profile/references/notes.md"] });
          return Promise.reject(new Error("missing"));
        },
      },
    },
  } as unknown as App;

  it("discovers them through the adapter", async () => {
    const vaultSkills = (await discoverSkills(app, ".skills")).filter(entry => entry.folderPath.startsWith(".skills/"));
    expect(vaultSkills.map(entry => [entry.name, entry.systemPromptPath])).toEqual([["my-profile", ".skills/my-profile/SYSTEM.md"]]);
    expect(await buildSkillSystemPromptFiles(app, vaultSkills)).toBe("\n\n- Lives in Yokohama");
  });

  it("reads the skill body and references through the adapter", async () => {
    const [skill] = (await discoverSkills(app, ".skills")).filter(entry => entry.folderPath.startsWith(".skills/"));
    const loaded = await readSkillBody(app, skill);
    expect(loaded.instructions).toBe("Follow the profile.");
    expect(loaded.references).toEqual(["[notes.md]\nReference text"]);
  });
});
