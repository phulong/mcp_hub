import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { and, eq, schema } from "@mcphub/db";
import { ConnectionError, getAccessToken } from "@mcphub/core";
import { findTool } from "@mcphub/integrations";
import type { Deps } from "../lib/deps.js";

const { serverTools, connections, toolCalls } = schema;

export interface McpPrincipal { userId: string; serverId: string; slug: string; name: string; tokenHash: string }

/**
 * Builds a fresh MCP server per request exposing only tools that are enabled right now,
 * so toggling a tool in the dashboard is reflected on the very next tools/list.
 */
export async function buildMcpServer(d: Deps, p: McpPrincipal) {
  const server = new McpServer({ name: `mcp-hub:${p.slug}`, version: "0.1.0" });
  const rows = await d.db.select({
    toolName: serverTools.toolName, connectionId: serverTools.connectionId, requireConfirm: serverTools.requireConfirm,
    status: connections.status,
  }).from(serverTools).leftJoin(connections, eq(serverTools.connectionId, connections.id))
    .where(and(eq(serverTools.serverId, p.serverId), eq(serverTools.enabled, true)));

  const log = (tool: string, status: "success" | "error", started: number, err?: string) =>
    d.db.insert(toolCalls).values({
      serverId: p.serverId, toolName: tool, status, durationMs: Date.now() - started, errorMessage: err?.slice(0, 500) ?? null,
    }).catch((e) => console.error("tool_calls insert failed", e.message));

  for (const row of rows) {
    const tool = findTool(row.toolName);
    if (!tool || !row.connectionId) continue;
    const needsConfirm = !!row.requireConfirm;
    const shape = needsConfirm
      ? { ...tool.input.shape, confirm: z.boolean().optional().describe("Đặt true sau khi người dùng đã đồng ý thực hiện thao tác này") }
      : tool.input.shape;

    server.registerTool(tool.name, {
      title: tool.title,
      description: needsConfirm ? `${tool.description} (Cần xác nhận của người dùng: gọi với confirm=true sau khi họ đồng ý.)` : tool.description,
      inputSchema: shape,
      annotations: { readOnlyHint: tool.readOnly, destructiveHint: !tool.readOnly },
    }, async (args: any) => {
      const started = Date.now();
      const fail = (msg: string) => { void log(tool.name, "error", started, msg); return { isError: true, content: [{ type: "text" as const, text: msg }] }; };
      try {
        const rl = await d.limiter.hit(`tok:${p.tokenHash}`, d.cfg.rateLimit.perTokenPerMin, 60_000);
        const rlUser = rl.allowed ? await d.limiter.hit(`user:${p.userId}`, d.cfg.rateLimit.perUserPerMin, 60_000) : rl;
        if (!rlUser.allowed) return fail(`Vượt giới hạn tốc độ. Thử lại sau ${Math.ceil(rlUser.retryAfterMs / 1000)} giây.`);

        if (needsConfirm && args.confirm !== true)
          return { content: [{ type: "text" as const, text: `Thao tác "${tool.title}" cần người dùng xác nhận. Hỏi người dùng, rồi gọi lại với confirm=true.` }] };
        const { confirm: _c, ...toolArgs } = args;

        const token = await getAccessToken(d.db, d.vault, row.connectionId!);
        const result = await tool.handler(tool.input.parse(toolArgs), { accessToken: token, userId: p.userId });
        void log(tool.name, "success", started);
        return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
      } catch (e: any) {
        return fail(e instanceof ConnectionError ? e.message : `Lỗi khi chạy ${tool.name}: ${e.message}`);
      }
    });
  }
  return server;
}
