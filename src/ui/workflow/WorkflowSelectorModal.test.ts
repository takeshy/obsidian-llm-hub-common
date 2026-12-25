import { expect, it, vi } from "vitest";
import { App, TFile } from "obsidian";
import { WorkflowSelectorModal } from "./WorkflowSelectorModal.js";

function countArrows(node: object) {
  const classes: string[] = [];
  const element = (): any => ({
    empty() {}, setText() {},
    createDiv(options?: { cls?: string }) { classes.push(options?.cls ?? ""); return element(); },
    createSpan() { return element(); },
  });
  const modal = new WorkflowSelectorModal(new App(), vi.fn()) as any;
  modal.selectedFile = new TFile();
  modal.previewEl = element();
  modal.loadedWorkflow = { nodes: [node, { id: "tail", type: "variable", properties: { name: "x" } }] };
  modal.renderWorkflowPreview();
  return classes.filter(cls => cls.includes("workflow-node-arrow")).length;
}

const ontology = { id: "check", type: "ontology", properties: { individual: "event", concepts: "HasSeats", saveTo: "verdict" } };

it("draws the arrow to the following node only when an ontology node continues to it", () => {
  expect(countArrows(ontology)).toBe(1);
  const branches = '{"entailed":"tail","refuted":"end","unknown":"end"}';
  expect(countArrows({ ...ontology, properties: { ...ontology.properties, branches } })).toBe(0);
});
