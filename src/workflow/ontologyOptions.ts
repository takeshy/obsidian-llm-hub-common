import type { WorkflowNode } from "./types.js";

// The workflow author chooses the possible actions. Facts can never supply a node ID.
export function ontologyConcepts(value: string): string[] {
  let list: unknown = value.split(",");
  if (value.trimStart().startsWith("[")) {
    try { list = JSON.parse(value); } catch { throw new Error("Invalid ontology concepts list"); }
  }
  if (!Array.isArray(list) || !list.length || !list.every(c => typeof c === "string" && c.trim() && !c.includes("{{"))) {
    throw new Error("Ontology requires one or more fixed concept IDs");
  }
  const concepts = list.map((c: string) => c.trim());
  if (new Set(concepts).size !== concepts.length) throw new Error("Duplicate ontology concept IDs");
  if (concepts.length > 1 && concepts.some(c => ["refuted", "unknown", "ambiguous"].includes(c))) {
    throw new Error("Ontology action IDs cannot be refuted, unknown or ambiguous");
  }
  return concepts;
}

export function validateOntologyNode(node: WorkflowNode, branches?: Record<string, string>) {
  const { path, individual, facts, concepts, saveTo } = node.properties;
  if (!path?.trim() || !individual?.trim() || !facts?.trim()) {
    throw new Error(`Ontology node ${node.id} requires path, individual and facts`);
  }
  const ids = ontologyConcepts(concepts ?? "");
  if (!branches) {
    if (!saveTo?.trim()) throw new Error(`Ontology node ${node.id} requires saveTo or branches`);
    return;
  }
  const keys = ids.length === 1 ? ["entailed", "refuted", "unknown"] : [...ids, "refuted", "unknown", "ambiguous"];
  if (Object.keys(branches).length !== keys.length || keys.some(k => !Object.prototype.hasOwnProperty.call(branches, k))) {
    throw new Error(`Ontology node ${node.id} requires exactly these branches: ${keys.join(", ")}`);
  }
}
