// MCP Tools integration for Chat
// Fetches tools from configured MCP servers and executes them

import { mcpResultText } from "./clientUtils.js";
import { createMcpClient } from "./factory.js";
import type { IMcpClient } from "./httpClient.js";
import type { McpServerConfig } from "../core/mcpTypes.js";
import type { Attachment, McpAppContent, McpToolInfo, McpAppResult, McpAppInfo } from "../core/message.js";
import type { ToolDefinition, ToolPropertyDefinition } from "../core/provider.js";
import { tracing } from "../core/tracingHooks.js";
import { formatError } from "../core/error.js";

// Extended tool definition with MCP server info
export interface McpToolDefinition extends ToolDefinition {
  mcpServer: McpServerConfig;
  mcpToolName: string;
  mcpAppResourceUri?: string;
}

// Cache for MCP tools to avoid repeated fetches
interface McpToolsCache {
  tools: McpToolDefinition[];
  expiresAt: number;
}

const toolsCache = new Map<string, McpToolsCache>();
const CACHE_TTL_MS = 60000; // 1 minute cache

function sanitizeMcpName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function getMcpAppResourceUri(meta?: McpToolInfo["_meta"]): string | undefined {
  const uri = meta?.ui?.resourceUri ?? meta?.["ui/resourceUri"];
  return typeof uri === "string" && uri.startsWith("ui://") ? uri : undefined;
}

/**
 * Get a unique key for an MCP server config
 */
function getServerKey(server: McpServerConfig): string {
  if (server.transport === "stdio") {
    return `stdio:${server.command}:${JSON.stringify(server.args || [])}:${server.framing || "newline"}:${JSON.stringify(server.env || {})}`;
  }
  return `http:${server.url}:${JSON.stringify(server.headers || {})}`;
}

/**
 * Convert MCP property schema to Gemini format recursively
 */
function convertPropertySchema(prop: Record<string, unknown>): ToolPropertyDefinition {
  const result: ToolPropertyDefinition = {
    type: (prop.type as string) || "string",
    description: (prop.description as string) || "",
  };

  if (prop.enum) {
    result.enum = prop.enum as string[];
  }

  // Handle array type - must have items for Gemini API
  if (prop.type === "array") {
    if (prop.items) {
      const items = prop.items as Record<string, unknown>;
      if (items.type === "object" && items.properties) {
        // Array of objects
        const nestedProps: Record<string, ToolPropertyDefinition> = {};
        for (const [k, v] of Object.entries(items.properties as Record<string, unknown>)) {
          nestedProps[k] = convertPropertySchema(v as Record<string, unknown>);
        }
        result.items = {
          type: "object",
          properties: nestedProps,
          required: items.required as string[] | undefined,
        };
      } else {
        // Array of primitives
        result.items = {
          type: (items.type as string) || "string",
          description: (items.description as string) || "",
        };
      }
    } else {
      // Default to array of strings if items not specified
      result.items = {
        type: "string",
        description: "",
      };
    }
  }

  if (prop.type === "object" && prop.properties) {
    const nestedProps: Record<string, ToolPropertyDefinition> = {};
    for (const [k, v] of Object.entries(prop.properties as Record<string, unknown>)) {
      nestedProps[k] = convertPropertySchema(v as Record<string, unknown>);
    }
    result.properties = nestedProps;
    if (Array.isArray(prop.required)) {
      result.required = prop.required as string[];
    }
  }

  return result;
}

/**
 * Convert MCP tool schema to Gemini tool format
 */
function convertMcpToolToGemini(
  tool: McpToolInfo,
  server: McpServerConfig
): McpToolDefinition {
  // Convert MCP input schema to Gemini format
  const inputSchema = tool.inputSchema || {};
  const properties: Record<string, ToolPropertyDefinition> = {};
  const required: string[] = [];

  // Process properties from MCP schema
  if (inputSchema.properties && typeof inputSchema.properties === "object") {
    for (const [key, value] of Object.entries(inputSchema.properties)) {
      const prop = value as Record<string, unknown>;
      properties[key] = convertPropertySchema(prop);
    }
  }

  // Process required fields
  if (inputSchema.required && Array.isArray(inputSchema.required)) {
    required.push(...(inputSchema.required as string[]));
  }

  // Create a unique tool name by prefixing with server name
  // This avoids conflicts between tools from different servers
  const uniqueName = `mcp_${sanitizeMcpName(server.name)}_${sanitizeMcpName(tool.name)}`;

  return {
    name: uniqueName,
    description: tool.description || `MCP tool: ${tool.name} from ${server.name}`,
    parameters: {
      type: "object",
      properties,
      required: required.length > 0 ? required : undefined,
    },
    mcpServer: server,
    mcpToolName: tool.name,
    mcpAppResourceUri: getMcpAppResourceUri(tool._meta),
  };
}

/**
 * Fetch tools from a single MCP server
 */
async function fetchToolsFromServer(server: McpServerConfig): Promise<{
  tools: McpToolDefinition[];
  ttlMs: number;
}> {
  const client = createMcpClient(server);

  try {
    await client.initialize();
    const mcpTools = await client.listTools();
    const ttlMs = client.getToolsCacheTtlMs() ?? CACHE_TTL_MS;
    await client.close();

    return {
      tools: mcpTools.map((tool) => convertMcpToolToGemini(tool, server)),
      ttlMs,
    };
  } catch (error) {
    console.error(`Failed to fetch tools from MCP server ${server.name}:`, error);
    await client.close().catch((e: unknown) => console.warn("MCP client close error:", e));
    // Return empty array on failure - don't block chat functionality
    return { tools: [], ttlMs: 0 };
  }
}

/**
 * Fetch tools from all configured MCP servers
 * @param servers - Array of MCP server configurations
 * @param forceRefresh - If true, bypasses cache
 */
export async function fetchMcpTools(
  servers: McpServerConfig[],
  forceRefresh = false
): Promise<McpToolDefinition[]> {
  if (!servers || servers.length === 0) {
    return [];
  }

  const now = Date.now();

  // Separate servers into cached and needs-fetch
  const cachedTools: McpToolDefinition[] = [];
  const serversToFetch: McpServerConfig[] = [];

  for (const server of servers) {
    const cacheKey = getServerKey(server);
    const cached = toolsCache.get(cacheKey);

    // Use cache if available and not expired
    if (!forceRefresh && cached && now < cached.expiresAt) {
      cachedTools.push(...cached.tools);
    } else {
      serversToFetch.push(server);
    }
  }

  // Fetch from servers in parallel
  const fetchResults = await Promise.all(
    serversToFetch.map(async (server) => {
      const { tools, ttlMs } = await fetchToolsFromServer(server);
      // Update cache
      toolsCache.set(getServerKey(server), {
        tools,
        expiresAt: now + ttlMs,
      });
      return tools;
    })
  );

  // Combine cached and freshly fetched tools
  return [...cachedTools, ...fetchResults.flat()];
}

/**
 * Check if a tool is an MCP tool
 */
export function isMcpTool(tool: ToolDefinition): tool is McpToolDefinition {
  return "mcpServer" in tool && "mcpToolName" in tool;
}

/**
 * Result from MCP tool execution
 */
export function mcpChatOutput(content: McpAppContent[], structuredContent?: McpAppResult["structuredContent"]): { result: string; attachments?: Attachment[] } {
  const attachments: Attachment[] = [];
  for (const block of content) {
    if (block.type === "image" && typeof block.data === "string" && block.data && block.mimeType?.startsWith("image/")) {
      const extension = block.mimeType.slice(6).split(/[+;]/)[0];
      attachments.push({ type: "image", name: `mcp-image-${attachments.length + 1}.${extension}`, mimeType: block.mimeType, data: block.data });
    }
  }
  return { result: mcpResultText(content, structuredContent), ...(attachments.length ? { attachments } : {}) };
}

export interface McpToolResult {
  attachments?: Attachment[];
  result?: string;
  error?: string;
  mcpApp?: McpAppInfo;  // MCP Apps UI info if available
}

/**
 * MCP tool executor with session management
 * Reuses MCP client connections for better performance
 */
export interface McpToolExecutor {
  execute: (toolName: string, args: Record<string, unknown>) => Promise<McpToolResult>;
  cleanup: () => Promise<void>;
}

/**
 * Create an MCP tool executor with session reuse
 * Returns an executor object with execute and cleanup methods
 */
export function createMcpToolExecutor(
  mcpTools: McpToolDefinition[],
  traceId?: string | null,
  skipApproval = false
): McpToolExecutor {
  // Create a map for quick lookup
  const toolMap = new Map<string, McpToolDefinition>();
  for (const tool of mcpTools) {
    toolMap.set(tool.name, tool);
  }

  // Client pool keyed by server identity
  const clientPool = new Map<string, IMcpClient>();

  const getClient = async (server: McpServerConfig): Promise<IMcpClient> => {
    const key = getServerKey(server);
    let client = clientPool.get(key);

    if (!client) {
      client = createMcpClient(server);
      await client.initialize();
      clientPool.set(key, client);
    }

    return client;
  };

  const execute = async (toolName: string, args: Record<string, unknown>): Promise<McpToolResult> => {
    const tool = toolMap.get(toolName);
    if (!tool) {
      return { error: `MCP tool not found: ${toolName}` };
    }

    const spanId = tracing.spanStart(traceId ?? null, `mcp:${tool.mcpToolName}`, {
      input: args,
      metadata: {
        serverUrl: tool.mcpServer.url,
        toolName: tool.mcpToolName,
      },
    });

    try {
      const client = await getClient(tool.mcpServer);
      // Use callToolWithUi to get full result including UI metadata
      const appResult = await client.callToolWithUi(tool.mcpToolName, args, skipApproval);

      const output = mcpChatOutput(appResult.content, appResult.structuredContent);
      if (appResult.isError) {
        const errorMsg = `MCP tool execution failed: ${output.result}`;
        tracing.spanEnd(spanId, { error: errorMsg });
        return { error: errorMsg };
      }

      const result: McpToolResult = output;
      // MCP Apps declare the UI on tools/list. Some older servers repeat it
      // on tools/call, so accept both locations and both metadata shapes.
      const resourceUri = appResult._meta?.ui?.resourceUri
        ?? appResult._meta?.["ui/resourceUri"]
        ?? tool.mcpAppResourceUri;
      if (resourceUri?.startsWith("ui://")) {
        // Pre-fetch the UI resource
        const uiResource = await client.readResource(resourceUri);
        const toolResult = appResult._meta?.ui?.resourceUri === resourceUri
          ? appResult
          : { ...appResult, _meta: { ...appResult._meta, ui: { resourceUri } } };

        result.mcpApp = {
          serverUrl: tool.mcpServer.url || "",
          serverHeaders: tool.mcpServer.headers,
          serverConfig: tool.mcpServer,
          toolResult,
          uiResource,
        };
      }

      tracing.spanEnd(spanId, { output: result.result });

      return result;
    } catch (error) {
      // On error, remove the client from pool to force reconnection on next call
      const key = getServerKey(tool.mcpServer);
      const client = clientPool.get(key);
      if (client) {
        await client.close().catch((e: unknown) => console.warn("MCP client close error:", e));
        clientPool.delete(key);
      }

      const errorMessage = formatError(error);
      tracing.spanEnd(spanId, { error: `MCP tool execution failed: ${errorMessage}` });
      return { error: `MCP tool execution failed: ${errorMessage}` };
    }
  };

  const cleanup = async (): Promise<void> => {
    const closePromises = Array.from(clientPool.values()).map(client =>
      client.close().catch((e: unknown) => console.warn("MCP client close error:", e))
    );
    await Promise.all(closePromises);
    clientPool.clear();
  };

  return { execute, cleanup };
}

/**
 * Clear the MCP tools cache
 */
export function clearMcpToolsCache(): void {
  toolsCache.clear();
}

export interface McpToolset {
  tools: McpToolDefinition[];
  /** Whether the name is one of this toolset's tools. */
  has(name: string): boolean;
  execute(name: string, args: Record<string, unknown>): Promise<McpToolResult>;
  /** Close the sessions the toolset opened. */
  cleanup(): Promise<void>;
}

/**
 * Tools and an executor for one turn against the given servers, or null when
 * they offer no tools. Calls ask for approval as configured unless skipApproval.
 */
export async function createMcpToolset(
  servers: McpServerConfig[],
  options: { traceId?: string | null; skipApproval?: boolean } = {},
): Promise<McpToolset | null> {
  const tools = servers.length > 0 ? await fetchMcpTools(servers) : [];
  if (tools.length === 0) return null;
  const executor = createMcpToolExecutor(tools, options.traceId ?? null, options.skipApproval);
  const names = new Set(tools.map(tool => tool.name));
  return {
    tools,
    has: name => names.has(name),
    execute: executor.execute,
    cleanup: () => executor.cleanup(),
  };
}
