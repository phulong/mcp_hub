import { Hono } from "hono";
import { cors } from "hono/cors";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Deps } from "./lib/deps.js";
import { authRoutes } from "./routes/auth.js";
import { apiRoutes } from "./routes/api.js";
import { connectRoutes } from "./connect/routes.js";
import { oauthRoutes, wellKnownRoutes } from "./oauth/routes.js";
import { mcpAuth } from "./middleware/mcp-auth.js";
import { buildMcpServer, type McpPrincipal } from "./mcp/handler.js";

export function createApp(d: Deps) {
  const app = new Hono<{ Bindings: { incoming: any; outgoing: any } }>();

  app.get("/health", (c) => c.json({ ok: true }));
  app.use("/.well-known/*", cors({ origin: "*" }));
  app.use("/oauth/token", cors({ origin: "*" }));
  app.use("/oauth/register", cors({ origin: "*" }));
  app.use("/oauth/revoke", cors({ origin: "*" }));
  app.use("/api/*", cors({ origin: d.cfg.appUrl, credentials: true }));

  app.route("/.well-known", wellKnownRoutes(d));
  app.route("/oauth", oauthRoutes(d));
  app.route("/connect", connectRoutes(d));
  app.route("/api/auth", authRoutes(d));
  app.route("/api", apiRoutes(d));

  // Stateless Streamable HTTP MCP endpoint.
  const mcp = new Hono<{ Bindings: { incoming: any; outgoing: any }; Variables: { principal: McpPrincipal } }>();
  mcp.use("/:slug", mcpAuth(d));
  mcp.post("/:slug", async (c) => {
    const server = await buildMcpServer(d, c.get("principal"));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    const out = c.env.outgoing;
    out.on("close", () => { void transport.close(); void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(c.env.incoming, out, await c.req.json().catch(() => undefined));
    return new Response(null, { headers: { "x-hono-already-sent": "true" } });
  });
  const notAllowed = (c: any) => c.json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed (stateless server)" }, id: null }, 405);
  mcp.get("/:slug", notAllowed);
  mcp.delete("/:slug", notAllowed);
  app.route("/mcp", mcp);
  return app;
}
