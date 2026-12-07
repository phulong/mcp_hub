import { createHash } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import { and, eq, isNull, schema } from "@mcphub/db";
import { randomToken, sha256 } from "@mcphub/crypto";
import type { Deps, Env } from "../lib/deps.js";
import { esc, page } from "../lib/util.js";
import { sessionUserId, sign, startSession, verify, verifyPassword } from "../lib/session.js";

const { oauthClients, oauthCodes, oauthTokens, mcpServers, users } = schema;

const oerr = (c: any, status: number, error: string, description?: string) =>
  c.json({ error, ...(description ? { error_description: description } : {}) }, status);

/** https, loopback http, or a custom app scheme; never a fragment. */
export function validRedirectUri(u: string) {
  try {
    const x = new URL(u);
    if (x.hash) return false;
    if (x.protocol === "https:") return true;
    if (x.protocol === "http:") return ["localhost", "127.0.0.1", "[::1]"].includes(x.hostname);
    return !["javascript:", "data:", "file:", "vbscript:", "ftp:"].includes(x.protocol);
  } catch { return false; }
}

interface Txn { clientId: string; redirectUri: string; codeChallenge: string; serverId: string; ownerId: string; state?: string; scope?: string; resource: string }

export function wellKnownRoutes(d: Deps) {
  const r = new Hono<Env>();
  const g = d.cfg.gatewayUrl;
  const protectedResource = (c: any) => {
    const slug = c.req.param("slug");
    return c.json({
      resource: slug ? `${g}/mcp/${slug}` : g,
      authorization_servers: [g],
      bearer_methods_supported: ["header"],
    });
  };
  r.get("/oauth-protected-resource", protectedResource);
  r.get("/oauth-protected-resource/mcp/:slug", protectedResource);
  r.get("/oauth-authorization-server", (c) => c.json({
    issuer: g,
    authorization_endpoint: `${g}/oauth/authorize`,
    token_endpoint: `${g}/oauth/token`,
    registration_endpoint: `${g}/oauth/register`,
    revocation_endpoint: `${g}/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["mcp"],
  }));
  return r;
}

export function oauthRoutes(d: Deps) {
  const r = new Hono<Env>();

  r.post("/register", async (c) => {
    const p = z.object({
      client_name: z.string().max(100).optional(),
      redirect_uris: z.array(z.string()).min(1).max(10),
    }).passthrough().safeParse(await c.req.json().catch(() => null));
    if (!p.success || !p.data.redirect_uris.every(validRedirectUri))
      return oerr(c, 400, "invalid_redirect_uri", "redirect_uris không hợp lệ");
    const clientId = `mcp_${randomToken(16)}`;
    await d.db.insert(oauthClients).values({ clientId, clientName: p.data.client_name ?? null, redirectUris: p.data.redirect_uris });
    return c.json({
      client_id: clientId, client_name: p.data.client_name, redirect_uris: p.data.redirect_uris,
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none",
    }, 201);
  });

  const consentPage = (txn: string, clientName: string, serverName: string) => page("Cấp quyền", `
    <h1>Cho phép truy cập?</h1>
    <p><b>${esc(clientName)}</b> muốn dùng MCP server <b>${esc(serverName)}</b> của bạn — gồm các tool bạn đã bật trên MCP Hub.</p>
    <form method="post" action="/oauth/decision"><input type="hidden" name="txn" value="${esc(txn)}">
    <button name="decision" value="allow">Allow</button> <button class="alt" name="decision" value="deny">Từ chối</button></form>`);
  const loginPage = (txn: string, error?: string) => page("Đăng nhập", `
    <h1>Đăng nhập MCP Hub</h1>${error ? `<p class="err">${esc(error)}</p>` : ""}
    <form method="post" action="/oauth/login"><input type="hidden" name="txn" value="${esc(txn)}">
    <input name="email" type="email" placeholder="Email" required><input name="password" type="password" placeholder="Mật khẩu" required>
    <button>Đăng nhập</button></form><p class="muted">Chưa có tài khoản? Đăng ký tại ${esc(d.cfg.appUrl)}/login</p>`);
  const ctx = async (t: Txn) => {
    const [client] = await d.db.select().from(oauthClients).where(eq(oauthClients.clientId, t.clientId));
    const [server] = await d.db.select().from(mcpServers).where(eq(mcpServers.id, t.serverId));
    return { client, server };
  };

  r.get("/authorize", async (c) => {
    const q = c.req.query();
    const [client] = q.client_id ? await d.db.select().from(oauthClients).where(eq(oauthClients.clientId, q.client_id)) : [];
    // Errors before the redirect URI is trusted must NOT redirect.
    if (!client || !q.redirect_uri || !client.redirectUris.includes(q.redirect_uri))
      return c.html(page("Lỗi", "<h1>Yêu cầu không hợp lệ</h1><p>client_id hoặc redirect_uri không hợp lệ.</p>"), 400);
    const fail = (error: string, desc: string) => {
      const u = new URL(q.redirect_uri); u.searchParams.set("error", error); u.searchParams.set("error_description", desc);
      if (q.state) u.searchParams.set("state", q.state);
      return c.redirect(u.toString());
    };
    if (q.response_type !== "code") return fail("unsupported_response_type", "chỉ hỗ trợ response_type=code");
    if (!q.code_challenge || q.code_challenge_method !== "S256") return fail("invalid_request", "PKCE S256 là bắt buộc");
    const prefix = `${d.cfg.gatewayUrl}/mcp/`;
    if (!q.resource?.startsWith(prefix)) return fail("invalid_target", "thiếu hoặc sai tham số resource");
    const [server] = await d.db.select().from(mcpServers).where(eq(mcpServers.slug, q.resource.slice(prefix.length)));
    if (!server) return fail("invalid_target", "MCP server không tồn tại");
    const txn = sign(d.cfg.authSecret, {
      clientId: client.clientId, redirectUri: q.redirect_uri, codeChallenge: q.code_challenge, serverId: server.id,
      ownerId: server.userId, state: q.state, scope: q.scope, resource: q.resource,
    } satisfies Txn, 600);
    const uid = sessionUserId(c, d.cfg);
    if (!uid) return c.html(loginPage(txn));
    if (uid !== server.userId) return c.html(page("Từ chối", "<h1>Không có quyền</h1><p>Bạn đang đăng nhập bằng tài khoản không sở hữu MCP server này.</p>"), 403);
    return c.html(consentPage(txn, client.clientName ?? client.clientId, server.name));
  });

  r.post("/login", async (c) => {
    const b = await c.req.parseBody();
    const t = verify<Txn>(d.cfg.authSecret, String(b.txn));
    if (!t) return c.html(page("Hết hạn", "<h1>Phiên cấp quyền đã hết hạn</h1><p>Hãy thử kết nối lại từ Claude.</p>"), 400);
    const email = String(b.email ?? "").toLowerCase();
    const rl = await d.limiter.hit(`login:${email}`, 10, 60_000);
    const [u] = rl.allowed ? await d.db.select().from(users).where(eq(users.email, email)) : [];
    if (!rl.allowed) return c.html(loginPage(String(b.txn), "Thử lại sau ít phút"), 429);
    if (!u || !(await verifyPassword(String(b.password ?? ""), u.passwordHash))) return c.html(loginPage(String(b.txn), "Sai email hoặc mật khẩu"), 401);
    if (u.id !== t.ownerId) return c.html(page("Từ chối", "<h1>Không có quyền</h1><p>Tài khoản này không sở hữu MCP server.</p>"), 403);
    startSession(c, d.cfg, u.id);
    const { client, server } = await ctx(t);
    return c.html(consentPage(String(b.txn), client?.clientName ?? t.clientId, server?.name ?? ""));
  });

  r.post("/decision", async (c) => {
    const b = await c.req.parseBody();
    const t = verify<Txn>(d.cfg.authSecret, String(b.txn));
    const uid = sessionUserId(c, d.cfg);
    if (!t || !uid || uid !== t.ownerId) return c.html(page("Lỗi", "<h1>Phiên không hợp lệ</h1>"), 400);
    const u = new URL(t.redirectUri);
    if (t.state) u.searchParams.set("state", t.state);
    if (b.decision !== "allow") { u.searchParams.set("error", "access_denied"); return c.redirect(u.toString()); }
    const code = randomToken(32);
    await d.db.insert(oauthCodes).values({
      codeHash: sha256(code), clientId: t.clientId, userId: uid, serverId: t.serverId, redirectUri: t.redirectUri,
      codeChallenge: t.codeChallenge, scopes: t.scope ? t.scope.split(" ") : ["mcp"], expiresAt: new Date(Date.now() + 5 * 60_000),
    });
    u.searchParams.set("code", code);
    u.searchParams.set("iss", d.cfg.gatewayUrl);
    return c.redirect(u.toString());
  });

  const issue = async (clientId: string, userId: string, serverId: string, scopes: string[] | null) => {
    const access = randomToken(32), refresh = randomToken(32);
    const row = {
      clientId, userId, serverId, scopes, tokenHash: sha256(access), refreshHash: sha256(refresh),
      expiresAt: new Date(Date.now() + d.cfg.accessTtlSec * 1000),
    };
    return { row, body: { access_token: access, token_type: "Bearer", expires_in: d.cfg.accessTtlSec, refresh_token: refresh, scope: (scopes ?? ["mcp"]).join(" ") } };
  };

  r.post("/token", async (c) => {
    c.header("Cache-Control", "no-store");
    const b = await c.req.parseBody() as Record<string, string>;
    const [client] = b.client_id ? await d.db.select().from(oauthClients).where(eq(oauthClients.clientId, b.client_id)) : [];
    if (!client) return oerr(c, 401, "invalid_client");

    if (b.grant_type === "authorization_code") {
      // Single use: delete atomically and use what we deleted.
      const [code] = b.code ? await d.db.delete(oauthCodes).where(eq(oauthCodes.codeHash, sha256(b.code))).returning() : [];
      if (!code || code.clientId !== client.clientId || code.expiresAt < new Date() || code.redirectUri !== b.redirect_uri)
        return oerr(c, 400, "invalid_grant");
      const challenge = createHash("sha256").update(b.code_verifier ?? "").digest("base64url");
      if (!b.code_verifier || challenge !== code.codeChallenge) return oerr(c, 400, "invalid_grant", "PKCE không khớp");
      if (b.resource && b.resource !== `${d.cfg.gatewayUrl}/mcp/${(await d.db.select().from(mcpServers).where(eq(mcpServers.id, code.serverId)))[0]?.slug}`)
        return oerr(c, 400, "invalid_target");
      const t = await issue(client.clientId, code.userId, code.serverId, code.scopes);
      await d.db.insert(oauthTokens).values(t.row);
      return c.json(t.body);
    }

    if (b.grant_type === "refresh_token") {
      const [old] = b.refresh_token
        ? await d.db.select().from(oauthTokens).where(and(eq(oauthTokens.refreshHash, sha256(b.refresh_token)), isNull(oauthTokens.revokedAt)))
        : [];
      if (!old || old.clientId !== client.clientId) return oerr(c, 400, "invalid_grant");
      const t = await issue(client.clientId, old.userId, old.serverId, old.scopes);
      await d.db.update(oauthTokens).set({ tokenHash: t.row.tokenHash, refreshHash: t.row.refreshHash, expiresAt: t.row.expiresAt }).where(eq(oauthTokens.id, old.id));
      return c.json(t.body);
    }
    return oerr(c, 400, "unsupported_grant_type");
  });

  r.post("/revoke", async (c) => {
    const b = await c.req.parseBody() as Record<string, string>;
    if (b.token) {
      const h = sha256(b.token);
      const set = { revokedAt: new Date() };
      const hit = await d.db.update(oauthTokens).set(set).where(eq(oauthTokens.tokenHash, h)).returning({ id: oauthTokens.id });
      if (!hit.length) await d.db.update(oauthTokens).set(set).where(eq(oauthTokens.refreshHash, h));
    }
    return c.body(null, 200); // RFC 7009: always 200
  });
  return r;
}
