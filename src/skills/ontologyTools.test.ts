import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { compileDecisionTable, evaluateOntologySuite, extractOntologyFacts, extractOntologyJSON, ontologyDocument, schemaFromJSON, validateOntology } from "onto-ts";
import type { App, TFile } from "obsidian";

vi.mock("obsidian", () => ({
  parseYaml: (source: string) => Object.fromEntries(source.split(/\r?\n/).flatMap(line => {
    const match = line.match(/^([A-Za-z0-9_-]+):\s*["']?(.*?)["']?\s*$/);
    return match ? [[match[1], match[2]]] : [];
  })),
}));

import { discoverOkfBundles, standaloneOntologyPrompt, buildOkfSystemPrompt, createOkfOntologyToolContext, okfBundlesWithOntology, okfOntologyVaultPath } from "./okfLoader.js";
import {
  CLASSIFY_WITH_ONTOLOGY_TOOL,
  CLASSIFY_WITH_ONTOLOGY_TOOL_NAME,
  DESCRIBE_ONTOLOGY_TOOL_NAME,
  VALIDATE_ONTOLOGY_TOOL_NAME,
  executeOntologyTool,
  isOntologyToolName,
} from "./ontologyTools.js";
import { loadBuiltinSkill, builtinFolderPath } from "./builtinSkills.js";

const ontologyJson = readFileSync(new URL("./fixtures/shori-kubun.json", import.meta.url), "utf8");
const ontologyMd = ontologyDocument(schemaFromJSON(ontologyJson));

function makeApp(files: Record<string, string>): App {
  const entries = Object.keys(files).map(path => ({ path, extension: "md" }));
  return { vault: { getFolderByPath: (root: string) => ({ children: entries.filter(f => f.path.startsWith(root + "/")) }), cachedRead: async (file: { path: string }) => files[file.path] } } as unknown as App;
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
  it("uses the selected file's decision table and refuses assertions about its rows", async () => {
    const schema = schemaFromJSON({ format: "onto-schema/1", prefix: "https://example.org/buy#",
      properties: { urgent: { type: "boolean", functional: true } }, concepts: { Order: { properties: ["urgent"] } } });
    const policy = compileDecisionTable(schema, { subject: "Order", rows: [
      { id: "Urgent", priority: 2, when: { urgent: true }, outcome: "express" },
      { id: "Default", priority: 1, when: {}, outcome: "standard" },
    ] });
    const content = ontologyDocument(policy.schema);
    const context = { activeBundleIds: [], loadOntology: async () => null,
      loadSelectedFile: async () => ({ path: "policy.md", content }) };
    const validate = (facts: unknown) => executeOntologyTool("validate_ontology", { ontology: content, facts: JSON.stringify(facts) }, context);
    const example = (urgent: boolean) => ({ individuals: { order: { types: ["Order"], values: { urgent } } } });
    expect(await validate(example(true))).toMatchObject({
      test: { decisions: [{ outcome: "express" }] }, document: expect.stringContaining("decision-table"),
    });
    expect(await validate([example(true), example(false)])).toMatchObject({
      test: { decisions: [{ caseNumber: 1, outcome: "express" }, { caseNumber: 2, outcome: "standard" }] },
    });
    expect(await validate({ individuals: { order: { types: ["Order", "Urgent"] } } }))
      .toMatchObject({ test: { status: "invalid_facts" } });
    const withDecision = {
      ...example(true), expected: { order: { Urgent: "entailed" } },
      expectedDecisions: { order: { status: "decided", outcome: "express" } },
    };
    const single = await validate(withDecision);
    expect(single.test).toMatchObject({ total: 2, passed: 2, failed: 0 });
    const revised = String(single.document).replace(/"priority":\s*2/, '"priority": 0');
    const checked = await executeOntologyTool("validate_ontology", { ontology: revised }, context);
    expect(checked.test).toMatchObject({
      total: 2, passed: 1, failed: 1, decisionChecks: [{ match: false, actual: { outcome: "standard" } }],
    });
    const legacy = { ...example(false), expected: { order: { Urgent: "refuted" } } };
    const saved = await validate([legacy, withDecision, { ...withDecision, ...example(false) }]);
    const markdown = String(saved.document).replace(/\r?\n/g, "\r\n");
    expect(markdown.match(/^```decision-expected/gm)).toHaveLength(2);
    expect(evaluateOntologySuite(policy.schema, markdown).errors).toEqual([]);
    expect(saved.test).toMatchObject({ suite: { passed: 3, failed: 2, total: 5,
      decisionChecks: [{ caseNumber: 2, match: true }, { caseNumber: 3, match: false }] } });
    const reopened = await executeOntologyTool("validate_ontology", { ontology: markdown }, context);
    expect(reopened.test).toEqual(saved.test);
    expect(await validate({ ...example(true), expectedDecisions: { order: { status: "decided", outcome: null } } }))
      .toMatchObject({ test: { status: "invalid_facts" } });
    expect(await validate({ ...example(true), expectedDecisions: { typo: { status: "unknown", outcome: null } } }))
      .toMatchObject({ test: { status: "invalid_facts" } });
    const run = (types: string[], urgent?: boolean) => executeOntologyTool("classify_with_ontology", {
      ontologyId: "policy.md", facts: JSON.stringify({ individuals: { order: { types, values: { urgent } } } }),
    }, context);
    expect(await run(["Order"], true)).toMatchObject({
      decisions: [{ status: "decided", outcome: "express", selected: ["Urgent"] }],
    });
    expect(await run(["Order"])).toMatchObject({ decisions: [{ status: "unknown", outcome: null }] });
    expect(await run(["Order", "Urgent"])).toHaveProperty("error");
    expect(await executeOntologyTool("describe_ontology", { ontologyId: "policy.md" }, context))
      .toMatchObject({ decisionTable: { subject: "Order" } });
  });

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
    expect(result.factsFormat).toContain("^[A-Za-z0-9_][A-Za-z0-9_-]*$");
    expect(result.factsFormat).toContain("object property names only");
    expect(result.allowedClosedProperties).toEqual(["owner"]);
    expect(CLASSIFY_WITH_ONTOLOGY_TOOL.parameters.properties.facts.description).toBe(result.factsFormat);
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
    expect(ok.document).toContain("```jsonld");
    expect(ok.document).toContain("owl:withRestrictions");
    expect(ok.document).not.toContain("onto-schema/1");
    expect(validateOntology(ok.document).ok).toBe(true);
    const bad = await executeOntologyTool(VALIDATE_ONTOLOGY_TOOL_NAME, {
      ontology: JSON.stringify({ format: "onto-schema/1", prefix: "x:", concepts: { A: { equivalentTo: [{ op: "less" }] } } }),
    }, ctx) as any;
    expect(bad.valid).toBe(false);
    expect(bad.issues[0].path).toBe("$.concepts.A.equivalentTo[0].op");
  });

  it("validates, saves and rechecks a suite of independent test cases in chat", async () => {
    const cases = ["entailed", "refuted"].map(status => ({ ...facts, expected: { pc: { ChushoTokureiOption: status } } }));
    const saved = await executeOntologyTool(VALIDATE_ONTOLOGY_TOOL_NAME, { ontology: ontologyJson, facts: JSON.stringify(cases) }, ctx) as any;
    expect(saved.test.suite).toMatchObject({ cases: 2, passed: 1, failed: 1 });
    expect(saved.document.match(/```json\n/g)).toHaveLength(2);
    const loaded = await executeOntologyTool(VALIDATE_ONTOLOGY_TOOL_NAME, { ontology: saved.document }, ctx) as any;
    expect(loaded.test.suite).toEqual(saved.test.suite);
  });

  it("uses the chat language for validation issues and defaults to English", async () => {
    const args = { ontology: JSON.stringify({ "@graph": [] }) };
    const validate = (lang: string | null) => executeOntologyTool(VALIDATE_ONTOLOGY_TOOL_NAME, args, { ...ctx, lang });
    expect(await validate(null)).toMatchObject({ valid: false, issues: [{ path: "$.prefix", message: expect.stringContaining("namespace") }] });
    expect(await validate("ja")).toMatchObject({ valid: false, issues: [{ path: "$.prefix", message: expect.stringContaining("名前空間") }] });
  });

  it("saves and rechecks expected results separately from the rules, including mismatches", async () => {
    const test = { ...facts, expected: { pc: { ChushoTokureiOption: "refuted" } } };
    const saved = await executeOntologyTool(VALIDATE_ONTOLOGY_TOOL_NAME, { ontology: ontologyJson, facts: JSON.stringify(test) }, ctx) as any;
    expect(saved.test.checks[0]).toMatchObject({ expected: "refuted", actual: "entailed" });
    expect(JSON.parse(extractOntologyFacts(saved.document)!)).toEqual(test);
    const loaded = await executeOntologyTool(VALIDATE_ONTOLOGY_TOOL_NAME, { ontology: saved.document }, ctx) as any;
    expect(loaded.test.checks).toEqual(saved.test.checks);
    expect(extractOntologyJSON(saved.document)).not.toContain("expected");
  });

  it("finds bundles with ontologies and mentions the tools only when asked", async () => {
    await expect(okfBundlesWithOntology(app, "Knowledge", ["tax", "notes"])).resolves.toEqual(["tax"]);
    expect(await buildOkfSystemPrompt(app, "Knowledge", ["tax"])).not.toContain("classify_with_ontology");
    const prompt = await buildOkfSystemPrompt(app, "Knowledge", ["tax", "notes"], { ontologyTools: true });
    expect(prompt.match(/classify_with_ontology/g)).toHaveLength(1);
    expect(prompt).toContain("separate facts");
    expect(okfOntologyVaultPath("/abs/okf", "tax")).toBeNull();
    expect(isOntologyToolName(VALIDATE_ONTOLOGY_TOOL_NAME)).toBe(true);
  });

  it("ships a built-in skill that compiles a bundle into an ontology", () => {
    const skill = loadBuiltinSkill(builtinFolderPath("okf-ontology"));
    expect(skill?.instructions).toContain("validate_ontology");
    expect(skill?.instructions).toContain("onto-schema/1");
  });
});

describe("chat with multiple ontologies", () => {
  const shipping = "01 送料無料.md";
  const discount = "04 会員割引.md";
  const total = { type: "integer", functional: true };
  const files: Record<string, object> = {
    [shipping]: { properties: { total }, concepts: {
      FreeShipping: { equivalentTo: [{ op: "dataSome", property: "total", range: { gte: 5000 } }] },
    } },
    [discount]: {
      properties: { total, buyer: { type: "object" }, active: { type: "boolean" }, purchases: { type: "integer" } },
      concepts: {
        Member: { equivalentTo: [
          { op: "hasValue", property: "active", value: true },
          { op: "dataSome", property: "purchases", range: { gte: 5 } },
        ] },
        DiscountOrder: { equivalentTo: [
          { op: "some", property: "buyer", isA: "Member" },
          { op: "dataSome", property: "total", range: { gte: 3000 } },
        ] },
      },
    },
  };
  const ctx = {
    activeBundleIds: [],
    loadOntology: async () => null,
    loadSelectedFile: async (path: string) => ({
      path, content: ontologyDocument(schemaFromJSON({ format: "onto-schema/1", prefix: "https://example.org/#", ...files[path] })),
    }),
  };

  it("scopes the instructions and permitted relations to the selected schema", async () => {
    const prompt = standaloneOntologyPrompt([{ path: shipping }, { path: discount }] as TFile[]);
    expect(prompt).toContain("separate facts");
    expect(prompt).toContain("ASCII");
    expect(prompt).toContain("closed");
    for (const [ontologyId, allowedClosedProperties] of [[shipping, []], [discount, ["buyer"]]]) {
      await expect(executeOntologyTool("describe_ontology", { ontologyId }, ctx))
        .resolves.toMatchObject({ allowedClosedProperties });
    }
  });

  it.each([
    [{ individuals: { アキ: {}, 注文: { values: { total: 4500 } } }, different: [["アキ", "注文"]] }, "$.individuals.アキ"],
    [{ individuals: { order: { values: { total: 4500 }, closed: ["total"] } } }, "$.individuals.order.closed[0]"],
    [{ individuals: { order: { types: ["DiscountOrder"], values: { buyer: "aki" } } } }, "$.individuals.order.values.buyer"],
  ])("keeps validation errors and returns only the current vocabulary for %j", async (invalid, path) => {
    const result = await executeOntologyTool("classify_with_ontology", { ontologyId: shipping, facts: JSON.stringify(invalid) }, ctx);
    expect(result.status).toBe("invalid_facts");
    expect(result.issues).toContainEqual(expect.objectContaining({ path }));
    expect(result.retry).toEqual({
      instruction: expect.any(String), factsFormat: expect.stringContaining("ASCII"),
      concepts: ["FreeShipping"], properties: { total: "integer" }, allowedClosedProperties: [],
    });
  });

  it("reports the requested order without asserting the conclusion or classifying the buyer as an order", async () => {
    const check = (ontologyId: string, concept: string, individuals: object) =>
      executeOntologyTool("classify_with_ontology", {
        ontologyId, facts: JSON.stringify({ individuals }), individuals: ["order"], concepts: [concept],
      }, ctx);
    const order = { values: { total: 4500 } };
    await expect(check(shipping, "FreeShipping", { order })).resolves.toMatchObject({
      status: "ok", individuals: [{ individual: "order", concepts: [{ concept: "FreeShipping", status: "refuted" }] }],
    });
    await expect(check(discount, "DiscountOrder", {
      aki: { values: { active: true, purchases: 5 } },
      order: { values: { ...order.values, buyer: "aki" }, closed: ["buyer"] },
    })).resolves.toMatchObject({
      status: "ok", individuals: [{ individual: "order", concepts: [{ concept: "DiscountOrder", status: "entailed" }] }],
    });
  });
});

describe("standalone ontologies", () => {
  const selected = { path: "業務/判定.md" } as TFile;
  const other = { path: "Other.jsonld" } as TFile;
  const cachedRead = vi.fn(async (file: TFile) => file === selected ? ontologyMd : extractOntologyJSON(ontologyMd)!);
  const vault = { cachedRead, getFileByPath: (path: string) => [selected, other].find(file => file.path === path) };
  const filesApp = { vault } as unknown as App;
  const context = createOkfOntologyToolContext(filesApp, null, [], "ja", [selected, other]);

  it("describes and classifies both Markdown and JSON-LD without an OKF root", async () => {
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
    const invalid = await executeOntologyTool("validate_ontology", {
      ontology: ontologyJson, facts: JSON.stringify({ individuals: { pc: { closed: ["acquisition_cost"] } } }),
    }, ctx);
    expect(invalid).toMatchObject({
      valid: true, test: { status: "invalid_facts", retry: { allowedClosedProperties: ["owner"] } },
    });
    expect(loadBuiltinSkill(builtinFolderPath("ontology"))?.instructions).toContain("validate_ontology");
  });
});
