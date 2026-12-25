import { describe, expect, it } from "vitest";
import { schemaFromJSON, worldFromFacts, type SchemaJSON } from "onto-ts";
import { overviewBoard, overviewCanvas, ruleGraph } from "./overviewBoard.js";
import { t } from "../i18n/index.js";

const base = { format: "onto-schema/1", prefix: "https://example.org/rules#" } as const;

describe("ontology overview", () => {
  it("keeps cyclic, nested and duplicate references finite and uses plain text in Canvas", () => {
    const model: SchemaJSON = { ...base, concepts: {
      A: { label: "![[example]]\n# test", subClassOf: [{ parent: "B" }] },
      B: { equivalentTo: [{ op: "union", of: ["A", { op: "not", of: "A" }] }] },
      C: {},
    } };
    const board = overviewBoard(ruleGraph(model), model);
    expect(board.links).toEqual([
      { from: "A", to: "B", required: true },
      { from: "B", to: "A", required: false },
    ]);
    const { nodes, edges } = JSON.parse(overviewCanvas(board));
    expect(nodes).toHaveLength(3);
    expect(edges).toHaveLength(2);
    const ids = new Set(nodes.map((n: { id: string }) => n.id));
    for (const edge of edges) {
      expect(ids.has(edge.fromNode)).toBe(true);
      expect(ids.has(edge.toNode)).toBe(true);
    }
    expect(nodes[0].text).not.toContain("![[");
    expect(nodes[0].text).not.toContain("\n#");
  });

  it("distinguishes false from a missing value when tracing the chosen test", () => {
    const model: SchemaJSON = { ...base,
      properties: { paid: { type: "boolean", functional: true } },
      concepts: { Member: { equivalentTo: [{ op: "hasValue", property: "paid", value: true }] } },
    };
    const graph = ruleGraph(model);
    const snapshot = worldFromFacts(schemaFromJSON(model), { individuals: { no: { values: { paid: false } }, missing: {} } }).reason();
    const trace = (individual: string) => overviewBoard(graph, model, { snapshot, individual, concept: "Member" }).columns[0][0];
    expect(trace("no").lines[0].value).toBe("false");
    expect(trace("no").status).toBe("refuted");
    expect(trace("missing").lines[0].value).toBe(t("ontology.unset"));
    expect(trace("missing").status).toBe("unknown");
  });
});
