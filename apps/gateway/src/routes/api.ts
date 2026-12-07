import { Hono } from "hono";
import { z } from "zod";
import { and, desc, eq, gte, sql, schema } from "@mcphub/db";
import { integrations, findTool, findIntegration } from "@mcphub/integrations";
import { saveConnection } from "@mcphub/core";
import type { Deps, Env } from "../lib/deps.js";
import { requireUser } from "../middleware/auth.js";
import { newSlug } from "../lib/util.js";

export function apiRoutes(d: Deps) {
  const r = new Hono<Env>();
  const { connections, mcpServers, serverTools, toolCalls } = schema;
  r.use("*", requireUser(d));

  const ownServer = async (userId: string, id: string) =>
    (await d.db.select().from(mcpServers).where(and(eq(mcpServers.id, id), eq(mcpServers.userId, userId))))[0];

  // ---- catalog
  r.get("/integrations", (c) => c.json(integrations.map((i) => ({
    id: i.id, name: i.name, scopes: i.oauth?.scopes ?? [],
    kind: i.tokenConnect ? "token" : "oauth",
    tokenHelp: i.tokenConnect ? { label: i.tokenConnect.label, help: i.tokenConnect.help } : undefined,
    configured: i.tokenConnect ? true : !!(i.oauth && process.env[i.oauth.clientIdEnv] && process.env[i.oauth.clientSecretEnv]),
    tools: i.tools.map((t) => ({ name: t.name, title: t.title, description: t.description, readOnly: t.readOnly })),
  }))));

  // ---- connections
  r.get("/connections", async (c) => {
    const rows = await d.db.select({
      id: connections.id, provider: connections.provider, accountLabel: connections.accountLabel,
      scopes: connections.scopes, status: connections.status, expiresAt: connections.expiresAt, createdAt: connections.createdAt,
    }).from(connections).where(eq(connections.userId, c.get("userId"))).orderBy(desc(connections.createdAt));
    return c.json(rows);
  });
  // Paste-a-token providers (Telegram bot). The token is validated against the provider, then sealed.
  r.post("/connections/token", async (c) => {
    const p = z.object({ provider: z.string(), token: z.string().min(8).max(500) }).safeParse(await c.req.json().catch(() => null));
    const integ = p.success ? findIntegration(p.data.provider) : undefined;
    if (!p.success || !integ?.tokenConnect) return c.json({ error: "provider không hỗ trợ kết nối bằng token" }, 400);
    let label: string;
    try { label = await integ.tokenConnect.validate(p.data.token.trim()); }
    catch (e) { return c.json({ error: `Token không hợp lệ: ${(e as Error).message}` }, 400); }
    const id = await saveConnection(d.db, d.vault, c.get("userId"), integ.id, { accessToken: p.data.token.trim(), accountLabel: label });
    return c.json({ id, accountLabel: label }, 201);
  });
  r.post("/connections/:id/revoke", async (c) => {
    const res = await d.db.update(connections).set({ status: "revoked" })
      .where(and(eq(connections.id, c.req.param("id")), eq(connections.userId, c.get("userId")))).returning({ id: connections.id });
    return res.length ? c.json({ ok: true }) : c.json({ error: "not found" }, 404);
  });
  r.delete("/connections/:id", async (c) => {
    const res = await d.db.delete(connections)
      .where(and(eq(connections.id, c.req.param("id")), eq(connections.userId, c.get("userId")))).returning({ id: connections.id });
    return res.length ? c.json({ ok: true }) : c.json({ error: "not found" }, 404);
  });

  // ---- servers
  r.get("/servers", async (c) => {
    const rows = await d.db.select().from(mcpServers).where(eq(mcpServers.userId, c.get("userId"))).orderBy(desc(mcpServers.createdAt));
    return c.json(rows.map((s) => ({ ...s, url: `${d.cfg.gatewayUrl}/mcp/${s.slug}` })));
  });
  r.post("/servers", async (c) => {
    const p = z.object({ name: z.string().min(1).max(80) }).safeParse(await c.req.json().catch(() => null));
    if (!p.success) return c.json({ error: "name là bắt buộc" }, 400);
    const [s] = await d.db.insert(mcpServers).values({ userId: c.get("userId"), name: p.data.name, slug: newSlug(p.data.name) }).returning();
    return c.json({ ...s, url: `${d.cfg.gatewayUrl}/mcp/${s.slug}` }, 201);
  });
  r.get("/servers/:id", async (c) => {
    const s = await ownServer(c.get("userId"), c.req.param("id"));
    if (!s) return c.json({ error: "not found" }, 404);
    const tools = await d.db.select().from(serverTools).where(eq(serverTools.serverId, s.id));
    return c.json({ ...s, url: `${d.cfg.gatewayUrl}/mcp/${s.slug}`, tools });
  });
  r.delete("/servers/:id", async (c) => {
    const s = await ownServer(c.get("userId"), c.req.param("id"));
    if (!s) return c.json({ error: "not found" }, 404);
    await d.db.delete(mcpServers).where(eq(mcpServers.id, s.id));
    return c.json({ ok: true });
  });

  const toolsBody = z.object({ tools: z.array(z.object({
    toolName: z.string(), connectionId: z.string().uuid(), enabled: z.boolean().default(true), requireConfirm: z.boolean().optional(),
  })).max(200) });
  r.put("/servers/:id/tools", async (c) => {
    const userId = c.get("userId");
    const s = await ownServer(userId, c.req.param("id"));
    if (!s) return c.json({ error: "not found" }, 404);
    const p = toolsBody.safeParse(await c.req.json().catch(() => null));
    if (!p.success) return c.json({ error: "body không hợp lệ" }, 400);
    const mine = await d.db.select({ id: connections.id, provider: connections.provider }).from(connections).where(eq(connections.userId, userId));
    const byId = new Map(mine.map((m) => [m.id, m.provider]));
    for (const t of p.data.tools) {
      const def = findTool(t.toolName);
      if (!def) return c.json({ error: `tool không tồn tại: ${t.toolName}` }, 400);
      const prov = byId.get(t.connectionId);
      if (!prov) return c.json({ error: "connection không thuộc về bạn" }, 400);
      if (!t.toolName.startsWith(`${prov}_`)) return c.json({ error: `${t.toolName} không khớp connection ${prov}` }, 400);
    }
    for (const t of p.data.tools) {
      const set = { connectionId: t.connectionId, enabled: t.enabled, ...(t.requireConfirm === undefined ? {} : { requireConfirm: t.requireConfirm }) };
      await d.db.insert(serverTools).values({ serverId: s.id, toolName: t.toolName, ...set })
        .onConflictDoUpdate({ target: [serverTools.serverId, serverTools.toolName], set });
    }
    return c.json({ ok: true });
  });

  // ---- logs & stats
  r.get("/logs", async (c) => {
    const userId = c.get("userId");
    const limit = Math.min(Number(c.req.query("limit") ?? 100), 500);
    const serverId = c.req.query("serverId");
    const rows = await d.db.select({
      id: toolCalls.id, serverId: toolCalls.serverId, serverName: mcpServers.name, toolName: toolCalls.toolName,
      status: toolCalls.status, durationMs: toolCalls.durationMs, errorMessage: toolCalls.errorMessage, createdAt: toolCalls.createdAt,
    }).from(toolCalls).innerJoin(mcpServers, eq(toolCalls.serverId, mcpServers.id))
      .where(and(eq(mcpServers.userId, userId), serverId ? eq(toolCalls.serverId, serverId) : undefined))
      .orderBy(desc(toolCalls.createdAt)).limit(limit);
    return c.json(rows);
  });
  r.get("/stats", async (c) => {
    const since = new Date(Date.now() - 30 * 86400_000);
    const base = and(eq(mcpServers.userId, c.get("userId")), gte(toolCalls.createdAt, since));
    const [tot] = await d.db.select({
      total: sql<number>`count(*)::int`, errors: sql<number>`count(*) filter (where ${toolCalls.status} = 'error')::int`,
      avgMs: sql<number>`coalesce(avg(${toolCalls.durationMs}),0)::int`,
    }).from(toolCalls).innerJoin(mcpServers, eq(toolCalls.serverId, mcpServers.id)).where(base);
    const top = await d.db.select({ toolName: toolCalls.toolName, calls: sql<number>`count(*)::int` })
      .from(toolCalls).innerJoin(mcpServers, eq(toolCalls.serverId, mcpServers.id)).where(base)
      .groupBy(toolCalls.toolName).orderBy(desc(sql`count(*)`)).limit(10);
    return c.json({ days: 30, ...tot, errorRate: tot.total ? tot.errors / tot.total : 0, topTools: top });
  });
  return r;
}
