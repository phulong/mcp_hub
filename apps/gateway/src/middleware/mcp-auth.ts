import type { MiddlewareHandler } from "hono";
import { and, eq, isNull, gt, schema } from "@mcphub/db";
import { sha256 } from "@mcphub/crypto";
import type { Deps } from "../lib/deps.js";
import type { McpPrincipal } from "../mcp/handler.js";

const { oauthTokens, mcpServers } = schema;

export const mcpAuth = (d: Deps): MiddlewareHandler<{ Variables: { principal: McpPrincipal } }> => async (c, next) => {
  const slug = c.req.param("slug")!;
  const challenge = (error?: string) => c.json({ error: error ?? "unauthorized" }, 401, {
    "WWW-Authenticate": `Bearer resource_metadata="${d.cfg.gatewayUrl}/.well-known/oauth-protected-resource/mcp/${slug}"${error ? `, error="${error}"` : ""}`,
  });
  const m = /^Bearer (.+)$/i.exec(c.req.header("authorization") ?? "");
  if (!m) return challenge();
  const tokenHash = sha256(m[1]);
  const [row] = await d.db.select({
    userId: oauthTokens.userId, serverId: oauthTokens.serverId, slug: mcpServers.slug, name: mcpServers.name,
  }).from(oauthTokens).innerJoin(mcpServers, eq(oauthTokens.serverId, mcpServers.id))
    .where(and(eq(oauthTokens.tokenHash, tokenHash), isNull(oauthTokens.revokedAt), gt(oauthTokens.expiresAt, new Date())));
  // Audience check: a token minted for one server never works on another.
  if (!row || row.slug !== slug) return challenge("invalid_token");
  c.set("principal", { userId: row.userId, serverId: row.serverId, slug: row.slug, name: row.name, tokenHash });
  await next();
};
