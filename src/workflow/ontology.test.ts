import { describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import { compileDecisionTable, ontologyDocument, schemaFromJSON } from "onto-ts";
import { loadFromCodeBlock } from "./codeblockSync.js";
import { WorkflowExecutor } from "./executor.js";
import { extractInputVariables } from "./inputVariables.js";
import { parseWorkflowFromMarkdown } from "./parser.js";
import { sidebarNodesToMermaid } from "./workflowToMermaid.js";

vi.mock("obsidian", async original => ({ ...await original<object>(), parseYaml: JSON.parse }));

const schema = schemaFromJSON({
  format: "onto-schema/1", prefix: "https://example.org/workflow#",
  sources: { policy: { title: "Dispatch policy", resource: "/policy.md" } },
  properties: {
    urgent: { type: "boolean", functional: true },
    stock: { type: "integer", functional: true },
    item: { range: "Item", functional: true },
  },
  concepts: {
    Order: { properties: ["urgent", "item"] },
    Item: { properties: ["stock"] },
    Urgent: { equivalentTo: [{ op: "hasValue", property: "urgent", value: true }], sources: ["policy"] },
    InStock: { equivalentTo: [{ op: "dataSome", property: "stock", range: { gt: 0 } }] },
    Ready: { equivalentTo: [{ op: "some", property: "item", isA: "InStock" }] },
  },
});
const doc = ontologyDocument(schema);
const path = "Knowledge/rules.md";
const check = {
  id: "check", type: "ontology", path: "{{rules}}", individual: "order", concepts: "Urgent",
  facts: "{{input}}", saveTo: "verdict",
};
const branches = { entailed: "accept", refuted: "decline", unknown: "ask" };
const actions = { Urgent: "rush", Ready: "dispatch", unknown: "ask", refuted: "decline", ambiguous: "review" };
const action = { ...check, concepts: ["Urgent", "Ready"], branches: actions };
const tail = (ids: string[]) => ids.map(id => ({ id, type: "variable", name: "taken", value: id, next: "end" }));
const facts = (urgent?: boolean, stock?: number) => ({ individuals: {
  order: { types: ["Order"], values: { urgent, item: "book" }, closed: ["item"] },
  book: { types: ["Item"], values: { stock } },
} });
const markdown = (nodes: unknown[]) => "```workflow\n" + JSON.stringify({ nodes }) + "\n```";
function run(nodes: unknown[], input: unknown, content = doc, folders = ["Knowledge"], filePath = path) {
  const vault = { getFileByPath: (p: string) => p === path ? { path: filePath } : null, read: async () => content };
  const variables = new Map([["rules", path], ["input", JSON.stringify(input)]]);
  const workflow = parseWorkflowFromMarkdown(markdown(nodes));
  return new WorkflowExecutor({ vault } as unknown as App).execute(workflow, { variables }, undefined,
    { vaultToolAllowedFolders: folders }).then(({ context }) => ({
      taken: context.variables.get("taken"),
      result: JSON.parse(String(context.variables.get("verdict"))),
      steps: context.logs.filter(log => log.status === "success").map(log => log.nodeId),
    }));
}

describe("ontology workflow", () => {
  it.each([
    [true, "entailed", "accept"], [false, "refuted", "decline"], [undefined, "unknown", "ask"],
  ] as const)("routes urgent=%s via the actual reasoner", async (urgent, status, taken) => {
    const out = await run([{ ...check, branches }, ...tail(Object.values(branches))], facts(urgent));
    expect(out).toMatchObject({ taken, steps: ["check", taken], result: {
      path, status, route: status, individual: "order", explanation: expect.any(String),
      concepts: [{ concept: "Urgent", status }],
    } });
    if (status === "unknown") {
      expect(out.result.missing).toMatchObject([{ property: "urgent" }]);
      expect(out.result.nextQuestion).toMatchObject({ property: "urgent", question: expect.any(String) });
    } else if (urgent) {
      expect(out.result.citations).toHaveLength(1);
    }
  });

  it.each([
    [true, 0, "Urgent", "rush"], [false, 2, "Ready", "dispatch"], [true, undefined, "Urgent", "rush"],
    [true, 2, "ambiguous", "review"], [false, 0, "refuted", "decline"], [false, undefined, "unknown", "ask"],
  ] as const)("selects only a unique action for urgent=%s, stock=%s", async (urgent, stock, route, taken) => {
    const out = await run([action, ...tail(Object.values(actions))], facts(urgent, stock));
    expect(out).toMatchObject({ taken, steps: ["check", taken], result: { route } });
    expect(out.result.selected).toBe(["Urgent", "Ready"].includes(route) ? route : null);
  });

  it("leaves an open object relation unresolved when the known item has zero stock", async () => {
    const input = facts(false, 0);
    input.individuals.order.closed = [];
    const out = await run([action, ...tail(Object.values(actions))], input);
    expect(out).toMatchObject({ taken: "ask", result: { route: "unknown" } });
  });

  it("expands typed JSON fields and rejects attempts to inject sibling facts", async () => {
    const template = '{"individuals":{"order":{"types":["Order"],"values":{"urgent":{{input.flag}}}}}}';
    const node = { ...check, facts: template };
    expect((await run([node], { flag: false })).result.status).toBe("refuted");
    await expect(run([node], { flag: 'true,"item":"book"' })).rejects.toThrow(/JSON object/);
  });

  it("makes nested results available to subsequent nodes and ignores document tests", async () => {
    const nodes = [
      { ...check, facts: facts(false) },
      { id: "branch", type: "if", condition: '{{verdict.status}} == "refuted"', trueNext: "decline", falseNext: "end" },
      { id: "decline", type: "variable", name: "taken", value: "{{verdict.concepts[0].status}}" },
    ];
    const withTest = doc + "\n```json\n" + JSON.stringify(facts(true)) + "\n```";
    expect(await run(nodes, {}, withTest)).toMatchObject({ taken: "refuted" });
  });

  it("includes the document's priority-based decision separately from concept membership", async () => {
    const policy = compileDecisionTable(schema, { subject: "Order", rows: [
      { id: "Rush", priority: 2, when: { urgent: true }, outcome: "express" },
      { id: "Default", priority: 1, when: {}, outcome: "standard" },
    ] });
    const out = await run([{ ...check, concepts: "Rush" }], facts(true), ontologyDocument(policy.schema));
    expect(out.result.decision).toMatchObject({ status: "decided", outcome: "express", selected: ["Rush"] });
  });

  it("preserves branching in editor data, diagrams, and input detection", () => {
    const nodes = [action, ...tail(Object.values(actions))];
    const { data } = loadFromCodeBlock(markdown(nodes));
    expect(extractInputVariables(data!.nodes)).toEqual(["input", "rules"]);
    const diagram = sidebarNodesToMermaid(data!.nodes);
    for (const [label, target] of Object.entries(actions)) expect(diagram).toContain(`-->|"${label}"| ${target}`);
    expect(parseWorkflowFromMarkdown(markdown([{ ...check, branches: { ...branches, unknown: "end" } },
      ...tail(["accept", "decline"])])).edges).toHaveLength(2);
  });

  it("rejects incomplete, ambiguous or invalid wiring before running", () => {
    const parse = (props: object) => parseWorkflowFromMarkdown(markdown([{ ...check, ...props }, ...tail(Object.values(branches))]));
    expect(() => parse({ branches: { entailed: "accept" } })).toThrow(/refuted, unknown/);
    expect(() => parse({ branches, next: "ask" })).toThrow(/either branches or next/);
    expect(() => parse({ branches: { ...branches, unknown: "check" } })).toThrow(/back-reference/);
    expect(() => parse({ concepts: "Urgent, Urgent" })).toThrow(/Duplicate/);
    expect(() => parse({ concepts: "{{action}}" })).toThrow(/fixed concept/);
    expect(() => parse({ saveTo: "" })).toThrow(/saveTo or branches/);
  });

  it("does not turn bad or contradictory data into a legitimate unknown route", async () => {
    await expect(run([check], {}, "not an ontology")).rejects.toThrow(/Invalid ontology/);
    await expect(run([check], { individuals: {} })).rejects.toThrow(/individual: order/);
    await expect(run([{ ...check, concepts: "Typo" }], facts())).rejects.toThrow(/Unknown ontology concept/);
    await expect(run([{ ...check, facts: "{{missing}}" }], facts())).rejects.toThrow(/Unresolved variable/);
    await expect(run([check], { individuals: { order: { values: { urgent: "false" } } } })).rejects.toThrow(/Invalid ontology facts/);
    await expect(run([check], { individuals: { order: { types: ["Order"], notTypes: ["Order"] } } })).rejects.toThrow(/Inconsistent ontology facts/);
  });

  it("checks vault scope before looking up a file and after resolving it", async () => {
    await expect(run([check], facts(), doc, ["Public"])).rejects.toThrow(/Access denied/);
    await expect(run([check], facts(), doc, ["Knowledge"], "Private/test.md")).rejects.toThrow(/Access denied/);
    await expect(run([{ ...check, path: "../test.md" }], facts(), doc, [])).rejects.toThrow(/in the vault/);
  });
});
