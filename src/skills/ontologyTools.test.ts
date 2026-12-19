import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { App, TFile } from "obsidian";

vi.mock("obsidian", () => ({
  parseYaml: (source: string) => Object.fromEntries(source.split(/\r?\n/).flatMap(line => {
    const match = line.match(/^([A-Za-z0-9_-]+):\s*["']?(.*?)["']?\s*$/);
    return match ? [[match[1], match[2]]] : [];
  })),
}));

import { discoverOkfBundles, standaloneOntologyPrompt, buildOkfSystemPrompt, createOkfOntologyToolContext, okfBundlesWithOntology, okfOntologyVaultPath } from "./okfLoader.js";
import {
  CLASSIFY_WITH_ONTOLOGY_TOOL_NAME,
  DESCRIBE_ONTOLOGY_TOOL_NAME,
  VALIDATE_ONTOLOGY_TOOL_NAME,
  executeOntologyTool,
  isOntologyToolName,
} from "./ontologyTools.js";
import { loadBuiltinSkill, builtinFolderPath } from "./builtinSkills.js";

const ontologyJson = readFileSync(new URL("./fixtures/shori-kubun.json", import.meta.url), "utf8");
const ontologyMd = `---\ntype: Ontology\ntitle: 処理区分\n---\n\n# 処理区分\n\n\`\`\`json\n${ontologyJson}\n\`\`\`\n`;

function makeApp(files: Record<string, string>): App {
  const entries = Object.keys(files).map(path => ({ path }));
  return { vault: { getMarkdownFiles: () => entries, cachedRead: async (file: { path: string }) => files[file.path] } } as unknown as App;
}

const app = makeApp({
  "Knowledge/tax/index.md": "---\ntitle: Tax\n---\n# Tax\n\n- [Ontology](ontology.md)",
  "Knowledge/tax/ontology.md": ontologyMd,
  "Knowledge/notes/index.md": "---\ntitle: Notes\n---\n# Notes",
});

const facts = {
  individuals: {
    me: { types: ["Taxpayer"], values: { blue_return: true, employees: 1 } },
    pc: {
      types: ["Asset"],
      values: { acquisition_cost: 150000, acquired_on: "2026-06-01", lease_asset: false, lent_not_main: false, short_life: false, owner: "me" },
    },
    desk: { types: ["Asset"], values: { acquisition_cost: 150000 } },
  },
};

describe("ontology tools", () => {
  const ctx = createOkfOntologyToolContext(app, "Knowledge", ["tax", "notes"]);

  it("judges facts and cites the bundle's sources", async () => {
    const result = await executeOntologyTool(CLASSIFY_WITH_ONTOLOGY_TOOL_NAME, {
      bundleId: "tax",
      facts: JSON.stringify(facts),
      individuals: ["pc", "desk"],
      concepts: ["ChushoTokureiOption"],
    }, ctx) as any;
    expect(result.status).toBe("ok");
    expect(result.ontology).toBe("tax/ontology.md");
    const [pc, desk] = result.individuals;
    expect(pc.concepts[0].status).toBe("entailed");
    expect(pc.concepts[0].citations.map((c: { id: string }) => c.id)).toContain("sochi-28-2");
    expect(pc.concepts[0].evidence).toBeUndefined();
    expect(desk.concepts[0].status).toBe("unknown");
    expect(JSON.stringify(desk.concepts[0].missing)).toContain("acquired_on");
  });

  it("describes concepts and properties for writing facts", async () => {
    const result = await executeOntologyTool(DESCRIBE_ONTOLOGY_TOOL_NAME, { bundleId: "tax" }, ctx) as any;
    expect(result.properties).toContainEqual({ name: "acquired_on", type: "date", label: "取得日" });
    expect(result.factsFormat).toContain("individuals");
  });

  it("refuses inactive bundles and explains a missing ontology", async () => {
    await expect(executeOntologyTool(DESCRIBE_ONTOLOGY_TOOL_NAME, { bundleId: "tax" }, { ...ctx, activeBundleIds: [] }))
      .resolves.toEqual({ error: "OKF bundle is not active: bundleId=tax" });
    const missing = await executeOntologyTool(DESCRIBE_ONTOLOGY_TOOL_NAME, { bundleId: "notes" }, ctx);
    expect(missing.error).toContain("no ontology");
  });

  it("returns fact errors with their location instead of throwing", async () => {
    const bad = await executeOntologyTool(CLASSIFY_WITH_ONTOLOGY_TOOL_NAME, {
      bundleId: "tax",
      facts: JSON.stringify({ individuals: { pc: { values: { acquired_on: "2026-13-01" } } } }),
    }, ctx) as any;
    expect(bad.status).toBe("invalid_facts");
    expect(bad.issues[0].path).toBe("$.individuals.pc.values.acquired_on");
    const notJson = await executeOntologyTool(CLASSIFY_WITH_ONTOLOGY_TOOL_NAME, { bundleId: "tax", facts: "{" }, ctx);
    expect(notJson.error).toContain("not valid JSON");
  });

  it("validates a draft and returns the document to save", async () => {
    const ok = await executeOntologyTool(VALIDATE_ONTOLOGY_TOOL_NAME, { ontology: ontologyJson, bundleId: "tax" }, ctx) as any;
    expect(ok.valid).toBe(true);
    expect(ok.warnings).toEqual([]);
    expect(ok.suggestedPath).toBe("Knowledge/tax/ontology.md");
    expect(ok.document).toMatch(/^---\ntype: Ontology\n/);
    const bad = await executeOntologyTool(VALIDATE_ONTOLOGY_TOOL_NAME, {
      ontology: JSON.stringify({ format: "onto-schema/1", prefix: "x:", concepts: { A: { equivalentTo: [{ op: "less" }] } } }),
    }, ctx) as any;
    expect(bad.valid).toBe(false);
    expect(bad.issues[0].path).toBe("$.concepts.A.equivalentTo[0].op");
  });

  it("finds bundles with ontologies and mentions the tools only when asked", async () => {
    await expect(okfBundlesWithOntology(app, "Knowledge", ["tax", "notes"])).resolves.toEqual(["tax"]);
    expect(await buildOkfSystemPrompt(app, "Knowledge", ["tax"])).not.toContain("classify_with_ontology");
    const prompt = await buildOkfSystemPrompt(app, "Knowledge", ["tax", "notes"], { ontologyTools: true });
    expect(prompt.match(/classify_with_ontology/g)).toHaveLength(1);
    expect(okfOntologyVaultPath("/abs/okf", "tax")).toBeNull();
    expect(isOntologyToolName(VALIDATE_ONTOLOGY_TOOL_NAME)).toBe(true);
  });

  it("ships a built-in skill that compiles a bundle into an ontology", () => {
    const skill = loadBuiltinSkill(builtinFolderPath("okf-ontology"));
    expect(skill?.instructions).toContain("validate_ontology");
    expect(skill?.instructions).toContain("onto-schema/1");
  });
});

describe("standalone ontologies", () => {
  const selected = { path: "業務/判定.md" } as TFile;
  const other = { path: "Other.json" } as TFile;
  const cachedRead = vi.fn(async (file: TFile) => file === selected ? ontologyMd : ontologyJson);
  const vault = { cachedRead, getFileByPath: (path: string) => [selected, other].find(file => file.path === path) };
  const filesApp = { vault } as unknown as App;
  const context = createOkfOntologyToolContext(filesApp, null, [], "ja", [selected, other]);

  it("describes and classifies both Markdown and JSON without an OKF root", async () => {
    for (const file of [selected, other]) {
      const args = { ontologyId: file.path, facts, individuals: ["pc"], concepts: ["ChushoTokureiOption"] };
      expect(await executeOntologyTool("describe_ontology", args, context)).toMatchObject({ ontology: file.path });
      expect(await executeOntologyTool("classify_with_ontology", args, context)).toMatchObject({
        status: "ok", individuals: [{ concepts: [{ status: "entailed" }] }],
      });
    }
  });

  it("does not read unselected paths, replacement files or ambiguous sources", async () => {
    cachedRead.mockClear();
    const ctx = createOkfOntologyToolContext(filesApp, "Knowledge", ["tax"], "ja", [{ ...selected } as TFile]);
    for (const args of [{ ontologyId: other.path }, { ontologyId: "../" + other.path }, { ontologyId: selected.path },
      { ontologyId: selected.path, bundleId: "tax" }]) {
      expect(await executeOntologyTool("describe_ontology", args, ctx)).toHaveProperty("error");
    }
    expect(cachedRead).not.toHaveBeenCalled();
  });

  it("only lists selected file ids and marks OKF bundles with ontologies", async () => {
    expect(standaloneOntologyPrompt([])).toBe("");
    expect(standaloneOntologyPrompt([selected])).toContain(selected.path);
    expect(standaloneOntologyPrompt([selected])).not.toContain(other.path);
    expect(await discoverOkfBundles(app, "Knowledge")).toContainEqual({ id: "tax", name: "Tax", hasOntology: true });
  });

  it("can test a draft without either kind of selection", async () => {
    const ctx = createOkfOntologyToolContext(filesApp, null, []);
    const result = await executeOntologyTool("validate_ontology", { ontology: ontologyJson, facts: JSON.stringify(facts) }, ctx);
    expect(result).toMatchObject({ valid: true, test: { status: "ok" } });
    expect(loadBuiltinSkill(builtinFolderPath("ontology"))?.instructions).toContain("validate_ontology");
  });
});
