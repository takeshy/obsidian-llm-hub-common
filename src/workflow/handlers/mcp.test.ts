import type { App } from "obsidian";
import { handleFileSaveNode } from "./file.js";
import { afterEach, expect, it, vi } from "vitest";
import { McpHttpClient } from "../../mcp/httpClient.js";
import { attachmentsFromVariables } from "../commandNode.js";
import type { ExecutionContext, WorkflowNode } from "../types.js";
import { runWorkflowMcpNode } from "./mcp.js";

afterEach(() => vi.restoreAllMocks());

const node: WorkflowNode = {
  id: "photo", type: "mcp", canvasNodeId: "photo",
  properties: { url: "https://example.test/mcp", tool: "photo", saveTo: "caption", saveImageTo: "images" },
};
const photo = { type: "image" as const, mimeType: "image/png", data: "QUJD" };

it("passes image-only and mixed results to command attachments and replaces images on each iteration", async () => {
  const context: ExecutionContext = { variables: new Map(), logs: [] };
  const call = vi.spyOn(McpHttpClient.prototype, "callToolRaw")
    .mockResolvedValueOnce({ content: [photo] })
    .mockResolvedValueOnce({ content: [photo, { type: "text", text: "two photos" }, { ...photo, data: "REVG" }] })
    .mockResolvedValueOnce({ content: [{ type: "text", text: "done" }] });
  const attachments = () => attachmentsFromVariables("images", context.variables);
  await runWorkflowMcpNode({ node, context });
  expect(call).toHaveBeenCalledWith("photo", {}, false);
  expect(context.variables.get("caption")).toBe("");
  expect(JSON.parse(String(context.variables.get("images")))).toMatchObject({ basename: "mcp-image-1.png", data: photo.data });
  expect(attachments()).toEqual([{ name: "mcp-image-1.png", type: "image", mimeType: photo.mimeType, data: photo.data }]);
  await runWorkflowMcpNode({ node, context });
  expect(context.variables.get("caption")).toBe("two photos");
  expect(attachments().map(file => file.data)).toEqual(["QUJD", "REVG"]);
  await runWorkflowMcpNode({ node, context });
  expect(context.variables.get("caption")).toBe("done");
  expect(attachments()).toEqual([]);
});

it("keeps text-only workflows and tool errors compatible", async () => {
  const context: ExecutionContext = { variables: new Map(), logs: [] };
  vi.spyOn(McpHttpClient.prototype, "callToolRaw")
    .mockResolvedValueOnce({ content: [photo, { type: "text", text: "caption" }] })
    .mockResolvedValueOnce({ content: [{ type: "text", text: "failed" }], isError: true });
  await runWorkflowMcpNode({ node: { ...node, properties: { ...node.properties, saveImageTo: "" } }, context });
  expect([...context.variables]).toEqual([["caption", "caption"]]);
  await expect(runWorkflowMcpNode({ node, context })).rejects.toThrow("failed");
  expect(context.variables.has("images")).toBe(false);
});

const fileNode: WorkflowNode = {
  ...node, properties: { url: "https://example.test/mcp", tool: "export", saveFileTo: "files", saveTo: "status" },
};
const saveNode: WorkflowNode = {
  id: "save", canvasNodeId: "save", type: "file-save",
  properties: { source: "files", path: "Exports/", savePathTo: "saved" },
};

it("writes embedded and linked files, including empty files, without a model call", async () => {
  const context: ExecutionContext = { variables: new Map(), logs: [], vaultToolAllowedFolders: ["Exports"] };
  const vault = { getAbstractFileByPath: vi.fn(), createFolder: vi.fn(), createBinary: vi.fn(), create: vi.fn() };
  const app = { vault } as unknown as App;
  vi.spyOn(McpHttpClient.prototype, "callToolRaw").mockResolvedValue({ content: [
    { type: "text", text: "Export complete" },
    { type: "resource", resource: { uri: "files:///reports/report.pdf", mimeType: "application/pdf", blob: "AP8=" } },
    { type: "audio", mimeType: "audio/wav", data: "AQI=" },
    { type: "resource_link", name: "export", uri: "mcp://reports/archive" },
    { type: "resource_link", name: "empty.docx", uri: "mcp://reports/42" },
  ] });
  const read = vi.spyOn(McpHttpClient.prototype, "readResourceContents")
    .mockResolvedValueOnce({ contents: [
      { uri: "files:///notes/%E6%97%A5%E5%A0%B1.txt", text: "初版" },
      { uri: "files:///backup/report.pdf", blob: "AA==" },
      { uri: "files:///report.csv", text: "" },
    ] })
    .mockResolvedValueOnce({ contents: [{ uri: "mcp://reports/42", blob: "" }] });
  await runWorkflowMcpNode({ node: fileNode, context });
  await handleFileSaveNode(saveNode, context, app);
  expect(read.mock.calls).toEqual([["mcp://reports/archive"], ["mcp://reports/42"]]);
  expect(context.variables.get("status")).toBe("Export complete");
  expect(vault.createBinary.mock.calls.map(([path, data]) => [path, Array.from(new Uint8Array(data))])).toEqual([
    ["Exports/report.pdf", [0, 255]], ["Exports/mcp-file-2.wav", [1, 2]],
    ["Exports/report-2.pdf", [0]], ["Exports/empty.docx", []],
  ]);
  expect(vault.create.mock.calls).toEqual([["Exports/日報.txt", "初版"], ["Exports/report.csv", ""]]);
  expect(JSON.parse(String(context.variables.get("saved")))).toHaveLength(6);
});

it("keeps a single result usable with an explicit destination and clears it on the next text-only result", async () => {
  const context: ExecutionContext = { variables: new Map(), logs: [] };
  const vault = { getAbstractFileByPath: vi.fn(), createFolder: vi.fn(), createBinary: vi.fn() };
  const app = { vault } as unknown as App;
  vi.spyOn(McpHttpClient.prototype, "callToolRaw")
    .mockResolvedValueOnce({ content: [{ type: "resource", resource: { uri: "files:///archive.zip", blob: "UEs=" } }] })
    .mockResolvedValueOnce({ content: [{ type: "text", text: "No new files" }] });
  await runWorkflowMcpNode({ node: fileNode, context });
  await handleFileSaveNode({ ...saveNode, properties: { ...saveNode.properties, path: "Exports/current" } }, context, app);
  expect(context.variables.get("saved")).toBe("Exports/current.zip");
  await runWorkflowMcpNode({ node: fileNode, context });
  await handleFileSaveNode({ ...saveNode, properties: { ...saveNode.properties, path: "Exports/current" } }, context, app);
  expect(context.variables.get("saved")).toBe("[]");
  expect(vault.createBinary).toHaveBeenCalledTimes(1);
});

it("reads links only for explicit file output and propagates a failed resource read", async () => {
  const context: ExecutionContext = { variables: new Map(), logs: [] };
  vi.spyOn(McpHttpClient.prototype, "callToolRaw").mockResolvedValue({ content: [
    { type: "resource_link", uri: "mcp://reports/export", name: "export.zip" },
  ] });
  const read = vi.spyOn(McpHttpClient.prototype, "readResourceContents").mockRejectedValue(new Error("Read failed"));
  await runWorkflowMcpNode({ node, context });
  expect(read).not.toHaveBeenCalled();
  await expect(runWorkflowMcpNode({ node: fileNode, context })).rejects.toThrow("Read failed");
  expect(context.variables.has("files")).toBe(false);
});

it("stores structured-only output and opens a flat ui/resourceUri in the same workflow call", async () => {
  const context: ExecutionContext = { variables: new Map(), logs: [] };
  const structuredContent = { count: 0, rows: [] };
  const resourceUri = "ui://reports/summary";
  vi.spyOn(McpHttpClient.prototype, "callToolRaw").mockResolvedValue({
    content: [], structuredContent, _meta: { "ui/resourceUri": resourceUri },
  });
  const read = vi.spyOn(McpHttpClient.prototype, "readResource").mockResolvedValue({
    uri: resourceUri, mimeType: "text/html", text: "<p>Summary</p>",
  });
  const appInfo = await runWorkflowMcpNode({ node: { ...node, properties: { ...node.properties, saveUiTo: "ui" } }, context });
  expect(read).toHaveBeenCalledWith(resourceUri);
  expect(JSON.parse(String(context.variables.get("caption")))).toEqual(structuredContent);
  expect(appInfo?.toolResult._meta?.ui?.resourceUri).toBe(resourceUri);
  expect(JSON.parse(String(context.variables.get("ui")))).toEqual(appInfo);
});

it("ignores non-UI resource metadata in a workflow", async () => {
  vi.spyOn(McpHttpClient.prototype, "callToolRaw").mockResolvedValue({
    content: [], _meta: { ui: { resourceUri: "https://example.test/report" } },
  });
  const read = vi.spyOn(McpHttpClient.prototype, "readResource");
  expect(await runWorkflowMcpNode({ node, context: { variables: new Map(), logs: [] } })).toBeUndefined();
  expect(read).not.toHaveBeenCalled();
});
