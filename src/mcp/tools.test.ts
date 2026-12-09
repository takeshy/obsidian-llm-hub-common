import { afterEach, describe, expect, it, vi } from "vitest";
import { McpHttpClient } from "./httpClient.js";
import { createMcpToolExecutor, getMcpAppResourceUri } from "./tools.js";

describe("MCP Apps metadata", () => {
  it("reads modern and legacy tool resource metadata", () => {
    expect(getMcpAppResourceUri({ ui: { resourceUri: "ui://demo/app" } })).toBe("ui://demo/app");
    expect(getMcpAppResourceUri({ "ui/resourceUri": "ui://demo/legacy" })).toBe("ui://demo/legacy");
    expect(getMcpAppResourceUri({ ui: { resourceUri: "https://unsafe.example" } })).toBeUndefined();
  });
});

afterEach(() => vi.restoreAllMocks());

it("forwards ordered inline images from chat MCP calls, preserves text, and drops payloads on errors", async () => {
  vi.spyOn(McpHttpClient.prototype, "initialize").mockResolvedValue({
    protocolVersion: "2025-11-25", capabilities: {}, serverInfo: { name: "photos", version: "1" },
  });
  const image = { type: "image" as const, mimeType: "image/png", data: "QUJD" };
  const call = vi.spyOn(McpHttpClient.prototype, "callToolRaw")
    .mockResolvedValueOnce({ content: [image] })
    .mockResolvedValueOnce({ content: [image, { type: "text", text: "caption" }, { ...image, data: "REVG" }], structuredContent: { count: 2 } })
    .mockResolvedValueOnce({ content: [image], structuredContent: { count: 1 } })
    .mockResolvedValueOnce({ content: [{ type: "text", text: "done" }] })
    .mockResolvedValueOnce({ isError: true, content: [image, { type: "text", text: "failed" }] });
  const executor = createMcpToolExecutor([{ name: "mcp_photo", description: "photo",
    parameters: { type: "object", properties: {} }, mcpToolName: "photo",
    mcpServer: { transport: "http", name: "photos", url: "http://localhost/mcp", enabled: true },
  }]);
  try {
    const run = () => executor.execute("mcp_photo", {});
    expect(await run()).toMatchObject({ result: "", attachments: [{ ...image, name: "mcp-image-1.png" }] });
    expect(await run()).toMatchObject({ result: "caption", attachments: [image, { ...image, data: "REVG" }] });
    expect(await run()).toMatchObject({ result: JSON.stringify({ count: 1 }), attachments: [image] });
    expect(await run()).toEqual({ result: "done" });
    expect(await run()).toEqual({ error: "MCP tool execution failed: failed" });
    expect(call).toHaveBeenCalledWith("photo", {}, false);
  } finally {
    await executor.cleanup();
  }
});
