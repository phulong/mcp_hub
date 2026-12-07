import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { serve } from "@hono/node-server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@mcphub/db/test";
import { Vault, LocalKms } from "@mcphub/crypto";
import { saveConnection } from "@mcphub/core";
import { createApp } from "./app.js";
import { loadConfig } from "./lib/config.js";
import { MemoryRateLimiter } from "./lib/ratelimit.js";
import type { Db } from "@mcphub/db";

let base = "", db: Db, vault: Vault, close: () => void, cookie = "";
const freePort = () => new Promise<number>((res) => { const s = createServer().listen(0, () => { const p = (s.address() as any).port; s.close(() => res(p)); }); });
const realFetch = globalThis.fetch;
const githubCalls: string[] = [];

const j = async (path: string, init: RequestInit & { json?: unknown } = {}) => {
  const { json, ...rest } = init;
  const res = await realFetch(base + path, {
    redirect: "manual", ...rest,
    headers: { ...(json ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(rest.headers ?? {}) },
    body: json ? JSON.stringify(json) : rest.body,
  });
  const sc = res.headers.get("set-cookie");
  if (sc && /mcphub_session=[^;]+/.test(sc)) cookie = /mcphub_session=[^;]+/.exec(sc)![0];
  return res;
};
const form = (o: Record<string, string>) => ({ method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o).toString() });

async function mcp(slug: string, token: string | null, method: string, params?: unknown) {
  const res = await realFetch(`${base}/mcp/${slug}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return { res, body: res.status === 200 ? await res.json() as any : null };
}

async function oauthToken(slug: string, redirect = "http://localhost:9999/cb") {
  const reg = await (await j("/oauth/register", { method: "POST", json: { client_name: "Claude", redirect_uris: [redirect] } })).json() as any;
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const q = new URLSearchParams({
    response_type: "code", client_id: reg.client_id, redirect_uri: redirect, code_challenge: challenge,
    code_challenge_method: "S256", state: "xyz", resource: `${base}/mcp/${slug}`,
  });
  const page = await (await j(`/oauth/authorize?${q}`)).text();
  const txn = /name="txn" value="([^"]+)"/.exec(page)![1].replace(/&amp;/g, "&");
  const dec = await j("/oauth/decision", form({ txn, decision: "allow" }));
  const loc = new URL(dec.headers.get("location")!);
  return { reg, verifier, redirect, code: loc.searchParams.get("code")!, state: loc.searchParams.get("state"), loc };
}
const exchange = (c: { reg: any; verifier: string; redirect: string; code: string }, over: Record<string, string> = {}) =>
  j("/oauth/token", form({ grant_type: "authorization_code", client_id: c.reg.client_id, code: c.code, redirect_uri: c.redirect, code_verifier: c.verifier, ...over }));

describe("MCP Hub end to end", () => {
  let userId = "", serverId = "", slug = "", connId = "", token = "", refresh = "";

  beforeAll(async () => {
    db = await createTestDb();
    vault = new Vault(new LocalKms(randomBytes(32).toString("base64")));
    const port = await freePort();
    base = `http://localhost:${port}`;
    const cfg = loadConfig({ AUTH_SECRET: "test-secret-test-secret", GATEWAY_URL: base, RATE_LIMIT_TOKEN_PER_MIN: "1000" });
    const srv = serve({ fetch: createApp({ db, vault, cfg, limiter: new MemoryRateLimiter() }).fetch, port });
    await new Promise((r) => srv.once("listening", r));
    close = () => srv.close();
    vi.stubGlobal("fetch", (url: any, init?: any) => {
      const u = String(url);
      if (u.startsWith("https://api.github.com")) {
        githubCalls.push(`${init?.method ?? "GET"} ${u}`);
        return Promise.resolve(new Response(JSON.stringify(u.includes("/user/repos")
          ? [{ full_name: "o/r", private: false, html_url: "https://x", description: "d" }] : { number: 7, html_url: "https://x/7" }), { status: 200 }));
      }
      return realFetch(url, init);
    });
  });
  afterAll(() => { vi.unstubAllGlobals(); close(); });

  it("protects /api and validates registration", async () => {
    expect((await j("/api/servers")).status).toBe(401);
    expect((await j("/api/auth/register", { method: "POST", json: { email: "bad", password: "x" } })).status).toBe(400);
  });

  it("registers, rejects duplicates and wrong passwords", async () => {
    const r = await j("/api/auth/register", { method: "POST", json: { email: "A@x.com", password: "password123" } });
    expect(r.status).toBe(201);
    userId = ((await r.json()) as any).id;
    expect((await j("/api/auth/register", { method: "POST", json: { email: "a@x.com", password: "password123" } })).status).toBe(409);
    expect((await j("/api/auth/login", { method: "POST", json: { email: "a@x.com", password: "wrongwrong" } })).status).toBe(401);
    expect(((await (await j("/api/auth/me")).json()) as any).email).toBe("a@x.com");
  });

  it("serves the integration catalog", async () => {
    const cat = await (await j("/api/integrations")).json() as any[];
    expect(cat.map((i) => i.id)).toEqual(["github", "gmail", "slack", "notion", "telegram"]);
  });

  it("creates a server and enables tools", async () => {
    connId = await saveConnection(db, vault, userId, "github", { accessToken: "gho_secret_token", accountLabel: "octo" });
    const s = await (await j("/api/servers", { method: "POST", json: { name: "Công việc" } })).json() as any;
    serverId = s.id; slug = s.slug;
    expect(s.url).toBe(`${base}/mcp/${slug}`);
    expect(slug).toMatch(/^cong-viec-[0-9a-f]{6}$/);
    const put = (tools: any[]) => j(`/api/servers/${serverId}/tools`, { method: "PUT", json: { tools } });
    expect((await put([{ toolName: "nope_tool", connectionId: connId }])).status).toBe(400);
    expect((await put([{ toolName: "slack_post_message", connectionId: connId }])).status).toBe(400); // provider mismatch
    expect((await put([{ toolName: "github_list_repos", connectionId: randomUUID() }])).status).toBe(400); // not my connection
    expect((await put([
      { toolName: "github_list_repos", connectionId: connId },
      { toolName: "github_create_issue", connectionId: connId },
    ])).status).toBe(200);
  });

  it("stores provider tokens encrypted at rest", async () => {
    const { schema } = await import("@mcphub/db");
    const [row] = await db.select().from(schema.connections);
    expect(row.encryptedAccess.toString()).not.toContain("gho_secret_token");
    expect(row.encryptedAccess.toString("hex")).not.toContain(Buffer.from("gho_secret_token").toString("hex"));
  });

  it("serves OAuth metadata", async () => {
    const as = await (await j("/.well-known/oauth-authorization-server")).json() as any;
    expect(as.code_challenge_methods_supported).toEqual(["S256"]);
    const pr = await (await j(`/.well-known/oauth-protected-resource/mcp/${slug}`)).json() as any;
    expect(pr.resource).toBe(`${base}/mcp/${slug}`);
  });

  it("challenges unauthenticated MCP calls with WWW-Authenticate", async () => {
    const { res } = await mcp(slug, null, "tools/list");
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain(`/.well-known/oauth-protected-resource/mcp/${slug}`);
    expect((await mcp(slug, "garbage", "tools/list")).res.status).toBe(401);
  });

  it("rejects unsafe redirect URIs and bad authorize requests", async () => {
    expect((await j("/oauth/register", { method: "POST", json: { redirect_uris: ["javascript:alert(1)"] } })).status).toBe(400);
    expect((await j("/oauth/register", { method: "POST", json: { redirect_uris: ["http://evil.com/cb"] } })).status).toBe(400);
    expect((await j("/oauth/authorize?client_id=nope&redirect_uri=http://localhost/cb")).status).toBe(400);
    const reg = await (await j("/oauth/register", { method: "POST", json: { redirect_uris: ["http://localhost:1/cb"] } })).json() as any;
    const q = (o: Record<string, string>) => new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: "http://localhost:1/cb", state: "s", ...o });
    expect((await j(`/oauth/authorize?${q({ redirect_uri: "http://localhost:2/other" })}`)).status).toBe(400);
    const noPkce = await j(`/oauth/authorize?${q({ resource: `${base}/mcp/${slug}` })}`);
    expect(noPkce.headers.get("location")).toContain("error=invalid_request");
    const noRes = await j(`/oauth/authorize?${q({ code_challenge: "x", code_challenge_method: "S256" })}`);
    expect(noRes.headers.get("location")).toContain("error=invalid_target");
  });

  it("completes the OAuth 2.1 + PKCE flow", async () => {
    const c = await oauthToken(slug);
    expect(c.state).toBe("xyz");
    expect((await exchange(c, { code_verifier: "wrong-verifier" })).status).toBe(400);
    const c2 = await oauthToken(slug);
    const ok = await exchange(c2);
    expect(ok.status).toBe(200);
    const t = await ok.json() as any;
    expect(t.token_type).toBe("Bearer");
    token = t.access_token; refresh = t.refresh_token;
    expect((await exchange(c2)).status).toBe(400); // authorization code is single-use
  });

  it("denies consent", async () => {
    const reg = await (await j("/oauth/register", { method: "POST", json: { redirect_uris: ["http://localhost:1/cb"] } })).json() as any;
    const q = new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: "http://localhost:1/cb", code_challenge: "c", code_challenge_method: "S256", resource: `${base}/mcp/${slug}` });
    const txn = /name="txn" value="([^"]+)"/.exec(await (await j(`/oauth/authorize?${q}`)).text())![1].replace(/&amp;/g, "&");
    const d = await j("/oauth/decision", form({ txn, decision: "deny" }));
    expect(d.headers.get("location")).toContain("error=access_denied");
  });

  it("lists exactly the enabled tools", async () => {
    const { body } = await mcp(slug, token, "tools/list");
    expect(body.result.tools.map((t: any) => t.name).sort()).toEqual(["github_create_issue", "github_list_repos"]);
  });

  it("calls a tool through the stored token and logs it", async () => {
    const { body } = await mcp(slug, token, "tools/call", { name: "github_list_repos", arguments: {} });
    expect(body.result.isError).toBeFalsy();
    expect(JSON.parse(body.result.content[0].text)[0].full_name).toBe("o/r");
    expect(githubCalls.at(-1)).toContain("/user/repos");
    await new Promise((r) => setTimeout(r, 100));
    const logs = await (await j("/api/logs")).json() as any[];
    expect(logs[0]).toMatchObject({ toolName: "github_list_repos", status: "success" });
    expect(JSON.stringify(logs)).not.toContain("gho_secret_token");
  });

  it("validates tool input", async () => {
    const { body } = await mcp(slug, token, "tools/call", { name: "github_create_issue", arguments: { owner: "o" } });
    expect(body.result.isError).toBe(true);
  });

  it("requires confirmation for flagged tools", async () => {
    await j(`/api/servers/${serverId}/tools`, { method: "PUT", json: { tools: [{ toolName: "github_create_issue", connectionId: connId, requireConfirm: true }] } });
    const args = { owner: "o", repo: "r", title: "t" };
    const before = githubCalls.length;
    const a = await mcp(slug, token, "tools/call", { name: "github_create_issue", arguments: args });
    expect(a.body.result.content[0].text).toContain("xác nhận");
    expect(githubCalls.length).toBe(before); // not executed
    const b = await mcp(slug, token, "tools/call", { name: "github_create_issue", arguments: { ...args, confirm: true } });
    expect(JSON.parse(b.body.result.content[0].text).number).toBe(7);
  });

  it("hides a tool immediately after it is disabled", async () => {
    await j(`/api/servers/${serverId}/tools`, { method: "PUT", json: { tools: [{ toolName: "github_create_issue", connectionId: connId, enabled: false }] } });
    const { body } = await mcp(slug, token, "tools/list");
    expect(body.result.tools.map((t: any) => t.name)).toEqual(["github_list_repos"]);
  });

  it("does not accept a token on a different server (audience check)", async () => {
    const other = await (await j("/api/servers", { method: "POST", json: { name: "Khác" } })).json() as any;
    expect((await mcp(other.slug, token, "tools/list")).res.status).toBe(401);
  });

  it("refuses refresh tokens from another client and unknown grants", async () => {
    const reg = await (await j("/oauth/register", { method: "POST", json: { redirect_uris: ["http://localhost:9999/cb"] } })).json() as any;
    const bad = await j("/oauth/token", form({ grant_type: "refresh_token", client_id: reg.client_id, refresh_token: refresh }));
    expect(bad.status).toBe(400); // belongs to another client
    expect((await j("/oauth/token", form({ grant_type: "weird", client_id: reg.client_id }))).status).toBe(400);
  });

  it("revokes OAuth tokens", async () => {
    const c = await oauthToken(slug);
    const t = await (await exchange(c)).json() as any;
    expect((await mcp(slug, t.access_token, "tools/list")).res.status).toBe(200);
    await j("/oauth/revoke", form({ token: t.access_token }));
    expect((await mcp(slug, t.access_token, "tools/list")).res.status).toBe(401);
    const c2 = await oauthToken(slug);
    const t2 = await (await exchange(c2)).json() as any;
    const r = await j("/oauth/token", form({ grant_type: "refresh_token", client_id: c2.reg.client_id, refresh_token: t2.refresh_token }));
    const t3 = await r.json() as any;
    expect(r.status).toBe(200);
    expect((await mcp(slug, t2.access_token, "tools/list")).res.status).toBe(401); // rotated out
    expect((await mcp(slug, t3.access_token, "tools/list")).res.status).toBe(200);
  });

  it("returns a clear error for a revoked connection", async () => {
    expect((await j(`/api/connections/${connId}/revoke`, { method: "POST" })).status).toBe(200);
    const { body } = await mcp(slug, token, "tools/call", { name: "github_list_repos", arguments: {} });
    expect(body.result.isError).toBe(true);
    expect(body.result.content[0].text).toContain("thu hồi");
  });

  it("reports stats", async () => {
    const s = await (await j("/api/stats")).json() as any;
    expect(s.total).toBeGreaterThan(0);
    expect(s.errors).toBeGreaterThan(0);
    expect(s.topTools[0].toolName).toBe("github_list_repos");
  });

  it("isolates data between users", async () => {
    const mine = cookie; cookie = "";
    await j("/api/auth/register", { method: "POST", json: { email: "b@x.com", password: "password123" } });
    expect((await j(`/api/servers/${serverId}`)).status).toBe(404);
    expect(await (await j("/api/connections")).json()).toEqual([]);
    expect((await j(`/api/connections/${connId}`, { method: "DELETE" })).status).toBe(404);
    expect((await j(`/api/servers/${serverId}`, { method: "DELETE" })).status).toBe(404);
    cookie = mine;
  });

  it("runs the third-party connect flow with state protection", async () => {
    process.env.GITHUB_CLIENT_ID = "cid"; process.env.GITHUB_CLIENT_SECRET = "sec";
    const anon = await realFetch(`${base}/connect/github/start`, { redirect: "manual" });
    expect(anon.headers.get("location")).toContain("/login");
    expect((await j("/connect/nope/start")).status).toBe(404);

    const start = await j("/connect/github/start");
    const loc = new URL(start.headers.get("location")!);
    expect(loc.origin + loc.pathname).toBe("https://github.com/login/oauth/authorize");
    const state = loc.searchParams.get("state")!;
    const stateCookie = /mcphub_oauth_state=[^;]+/.exec(start.headers.get("set-cookie")!)![0];
    const callback = (st: string, extra = "&code=abc") => realFetch(`${base}/connect/github/callback?state=${st}${extra}`, { redirect: "manual", headers: { Cookie: `${cookie}; ${stateCookie}` } });

    expect((await callback("forged")).headers.get("location")).toContain("error=state_invalid");
    expect((await callback(state, "&error=access_denied")).headers.get("location")).toContain("error=access_denied");

    const f = vi.fn((url: any, init?: any) => String(url).includes("login/oauth/access_token")
      ? Promise.resolve(new Response(JSON.stringify({ access_token: "gho_new", scope: "repo,read:user" })))
      : String(url).endsWith("/user") ? Promise.resolve(new Response(JSON.stringify({ login: "newbie" }))) : realFetch(url, init));
    vi.stubGlobal("fetch", f);
    const ok = await callback(state);
    expect(ok.headers.get("location")).toContain("connected=github");
    const conns = await (await j("/api/connections")).json() as any[];
    expect(conns.find((c) => c.accountLabel === "newbie")).toMatchObject({ provider: "github", status: "active", scopes: ["repo", "read:user"] });
    expect(JSON.stringify(conns)).not.toContain("gho_new");
  });

  it("rate limits tool calls per token", async () => {
    const lim = new MemoryRateLimiter();
    expect((await lim.hit("k", 2, 1000)).allowed).toBe(true);
    expect((await lim.hit("k", 2, 1000)).allowed).toBe(true);
    const third = await lim.hit("k", 2, 1000);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterMs).toBeGreaterThan(0);
    expect((await lim.hit("other", 2, 1000)).allowed).toBe(true);
  });

  it("connects a token-based provider (Telegram) and rejects bad tokens", async () => {
    const f = vi.fn((url: any, init?: any) => String(url).startsWith("https://api.telegram.org/botGOOD:")
      ? Promise.resolve(new Response(JSON.stringify({ ok: true, result: { username: "hub_bot" } })))
      : String(url).startsWith("https://api.telegram.org/")
        ? Promise.resolve(new Response(JSON.stringify({ ok: false, description: "Unauthorized" }), { status: 401 }))
        : realFetch(url, init));
    vi.stubGlobal("fetch", f);
    expect((await j("/api/connections/token", { method: "POST", json: { provider: "github", token: "whatever-token" } })).status).toBe(400);
    const bad = await j("/api/connections/token", { method: "POST", json: { provider: "telegram", token: "BAD-token-123" } });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(await bad.json())).not.toContain("BAD-token-123");
    const ok = await j("/api/connections/token", { method: "POST", json: { provider: "telegram", token: "GOOD:token-123" } });
    expect(ok.status).toBe(201);
    expect(((await ok.json()) as any).accountLabel).toBe("@hub_bot");
  });

  it("deletes a server", async () => {
    expect((await j(`/api/servers/${serverId}`, { method: "DELETE" })).status).toBe(200);
    expect((await mcp(slug, token, "tools/list")).res.status).toBe(401);
  });
});
