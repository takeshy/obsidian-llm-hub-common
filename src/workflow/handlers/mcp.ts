import type { McpAppContent, McpAppInfo, McpResourceContents } from "../../core/message.js";
import { mcpResultText } from "../../mcp/clientUtils.js";
import { getMcpAppResourceUri } from "../../mcp/tools.js";
import { McpHttpClient } from "../../mcp/httpClient.js";
import type { NodeRequest } from "../host.js";
import type { FileExplorerData } from "../types.js";
import { getMimeExtension } from "./http.js";
import { parseJsonRecord, replaceVariables } from "./utils.js";
import { workflowBasename } from "./file.js";

function resourceFilename(uri: string): string {
  try {
    const url = new URL(uri);
    if (!url.pathname.startsWith("/") && !url.host) return "";
    return decodeURIComponent(url.pathname.split("/").pop() || url.hostname);
  } catch {
    return "";
  }
}

async function mcpOutputFiles(content: McpAppContent[], client: McpHttpClient): Promise<FileExplorerData[]> {
  const files: FileExplorerData[] = [];
  function add(resource: McpResourceContents, suggestedName?: string) {
    const binary = typeof resource.blob === "string";
    const data = binary ? resource.blob : resource.text;
    if (typeof data !== "string") throw new Error(`MCP resource has no file contents: ${resource.uri}`);
    const mimeType = resource.mimeType || (binary ? "application/octet-stream" : "text/plain");
    const mediaType = mimeType.split(";")[0].trim().toLowerCase();
    const uriName = workflowBasename(resourceFilename(resource.uri));
    const linkName = workflowBasename(suggestedName || "");
    const filename = linkName.includes(".") ? linkName : uriName || linkName;
    const candidate = filename || `mcp-file-${files.length + 1}`;
    const dot = candidate.lastIndexOf(".");
    const extension = dot > 0 ? candidate.slice(dot + 1) : getMimeExtension(mediaType)
      || /^(?:image|audio|video)\/([a-z0-9]+)$/.exec(mediaType)?.[1] || (binary ? "bin" : "txt");
    const name = dot > 0 ? candidate.slice(0, dot) : candidate;
    const basename = `${name}.${extension}`;
    files.push({ path: basename, basename, name, extension, mimeType, contentType: binary ? "binary" : "text", data });
  }

  for (const block of content) {
    if (block.type === "image" || block.type === "audio") {
      add({ uri: "", blob: block.data, mimeType: block.mimeType });
    } else if (block.type === "resource" && block.resource) {
      add(block.resource);
    } else if (block.type === "resource_link" && block.uri) {
      const { contents } = await client.readResourceContents(block.uri);
      if (!contents?.length) throw new Error(`MCP resource is empty: ${block.uri}`);
      for (const item of contents) {
        const preferred = contents.length === 1 ? block.name : undefined;
        add({ ...item, mimeType: item.mimeType || block.mimeType }, preferred);
      }
    }
  }
  return files;
}

export async function runWorkflowMcpNode({ node, context }: Pick<NodeRequest, "node" | "context">): Promise<McpAppInfo | undefined> {
  const url = replaceVariables(node.properties["url"] || "", context);
  const toolName = replaceVariables(node.properties["tool"] || "", context);
  const argsStr = node.properties["args"] || "";
  const headersStr = node.properties["headers"] || "";
  const saveTo = node.properties["saveTo"];
  const saveFileTo = node.properties["saveFileTo"];
  const saveImageTo = node.properties["saveImageTo"];
  const saveUiTo = node.properties["saveUiTo"];  // Optional: save MCP Apps UI info

  if (!url) {
    throw new Error("MCP node missing 'url' property");
  }
  if (!toolName) {
    throw new Error("MCP node missing 'tool' property");
  }

  // Parse headers if provided
  let headers: Record<string, string> = {};
  if (headersStr) {
    const replacedHeaders = replaceVariables(headersStr, context);
    try {
      const parsedHeaders = parseJsonRecord(replacedHeaders);
      headers = Object.fromEntries(
        Object.entries(parsedHeaders).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
      );
    } catch {
      throw new Error(`Invalid JSON in MCP headers: ${replacedHeaders}`);
    }
  }

  // Parse arguments
  let args: Record<string, unknown> = {};
  if (argsStr) {
    const replacedArgs = replaceVariables(argsStr, context);
    try {
      args = parseJsonRecord(replacedArgs);
    } catch {
      throw new Error(`Invalid JSON in MCP args: ${replacedArgs}`);
    }
  }

  // Create MCP client for this URL (workflow MCP nodes are always HTTP transport)
  const client = new McpHttpClient({
    name: url,
    transport: "http",
    url: url,
    headers: headers,
    enabled: true,
  });

  let mcpAppInfo: McpAppInfo | undefined;

  try {
    // Call the tool with UI support
    const appResult = await client.callToolWithUi(toolName, args, node.properties["confirm"] === "false");

    const result = mcpResultText(appResult.content, appResult.structuredContent);
    if (appResult.isError) throw new Error(`MCP tool execution failed: ${result}`);

    if (saveFileTo) {
      const files = await mcpOutputFiles(appResult.content, client);
      context.variables.set(saveFileTo, JSON.stringify(files.length === 1 ? files[0] : files));
    }

    // Save result to variable if specified
    if (saveTo) {
      context.variables.set(saveTo, result);
    }

    if (saveImageTo) {
      const images: FileExplorerData[] = [];
      for (const block of appResult.content) {
        if (block.type !== "image" || !block.data || !block.mimeType?.startsWith("image/")) continue;
        const name = `mcp-image-${images.length + 1}`;
        const extension = getMimeExtension(block.mimeType) || (/^image\/([a-z0-9]+)$/i.exec(block.mimeType)?.[1] ?? "bin");
        const basename = `${name}.${extension}`;
        images.push({ path: basename, basename, name, extension, mimeType: block.mimeType, contentType: "binary", data: block.data });
      }
      // Replace the previous iteration's output even when this call returned no images.
      context.variables.set(saveImageTo, JSON.stringify(images.length === 1 ? images[0] : images));
    }

    // Build MCP Apps UI info if available
    const resourceUri = getMcpAppResourceUri(appResult._meta);
    if (resourceUri) {
      // Fetch the UI resource
      const uiResource = await client.readResource(resourceUri);
      mcpAppInfo = {
        serverUrl: url,
        serverHeaders: headers,
        serverConfig: { name: url, transport: "http", url, headers, enabled: true },
        toolResult: { ...appResult, _meta: { ...appResult._meta, ui: { ...appResult._meta?.ui, resourceUri } } },
        uiResource,
      };

      // Save to variable if saveUiTo is specified
      if (saveUiTo) {
        context.variables.set(saveUiTo, JSON.stringify(mcpAppInfo));
      }
    }
  } finally {
    // Close the client connection
    await client.close();
  }

  return mcpAppInfo;
}
