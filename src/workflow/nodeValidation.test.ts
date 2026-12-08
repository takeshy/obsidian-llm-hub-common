import { afterEach, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import { loadFromCodeBlock } from "./codeblockSync.js";
import { WorkflowExecutor } from "./executor.js";
import { ExecutionHistoryManager } from "./history.js";
import { configureWorkflowHost, workflowHost } from "./host.js";
import { parseWorkflowFromMarkdown } from "./parser.js";

vi.mock("obsidian", async original => ({ ...await original<object>(), parseYaml: JSON.parse }));
const markdown = (nodes: unknown[]) => "```workflow\n" + JSON.stringify({ nodes }) + "\n```";
const tail = { id: "tail", type: "variable", name: "finished", value: "yes" };
const originalHost = workflowHost();
afterEach(() => { configureWorkflowHost(originalHost); vi.restoreAllMocks(); });

it.each([
  [{ id: "export", type: "variabel" }, 'Node "export" has unknown type "variabel".'],
  [{ id: "export" }, 'Node "export" is missing its type.'],
  [null, 'Node "node-2" must be an object with a type.'],
])("rejects an invalid middle node before running or editing a partial workflow", (invalid, message) => {
  const content = markdown([{ type: "variable", name: "before" }, invalid, tail]);
  expect(() => parseWorkflowFromMarkdown(content)).toThrow(String(message));
  expect(loadFromCodeBlock(content)).toMatchObject({ data: null, error: message });
});

it.each(["shell", "mcp"])("records an unavailable %s handler as an error and stops", async type => {
  const history = vi.spyOn(ExecutionHistoryManager.prototype, "saveRecord").mockResolvedValue();
  configureWorkflowHost({ ...originalHost, runShellNode: undefined, runMcpNode: undefined });
  const workflow = parseWorkflowFromMarkdown(markdown([{ id: "export", type }, tail]));
  await expect(new WorkflowExecutor({} as App).execute(workflow, { variables: new Map() }, undefined,
    { recordHistory: true, workflowPath: "export.md" })).rejects.toThrow(`Node "export" uses type "${type}"`);
  expect(history.mock.calls[0][0]).toMatchObject({ status: "error", errorNodeId: "export" });
  expect(history.mock.calls[0][0].steps.map(step => step.nodeId)).toEqual(["export"]);
});
