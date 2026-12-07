import { randomBytes } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@mcphub/db/test";
import { schema, eq, type Db } from "@mcphub/db";
import { LocalKms, Vault } from "@mcphub/crypto";
import { findIntegration } from "@mcphub/integrations";
import { buildAuthorizeUrl, exchangeCode, getAccessToken, refreshExpiring, saveConnection, ConnectionError } from "./index.js";

const env = { GITHUB_CLIENT_ID: "cid", GITHUB_CLIENT_SECRET: "sec", GOOGLE_CLIENT_ID: "g", GOOGLE_CLIENT_SECRET: "gs", NOTION_CLIENT_ID: "n", NOTION_CLIENT_SECRET: "ns" };
let db: Db, vault: Vault, userId: string;
const tokenReply = (body: any, status = 200) => vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status }))));

beforeAll(async () => {
  Object.assign(process.env, env);
  db = await createTestDb();
  vault = new Vault(new LocalKms(randomBytes(32).toString("base64")));
  [{ id: userId }] = await db.insert(schema.users).values({ email: "u@x.com" }).returning();
});
afterEach(() => vi.unstubAllGlobals());

describe("provider oauth", () => {
  it("builds authorize URLs with state, scopes and provider params", () => {
    const u = new URL(buildAuthorizeUrl(findIntegration("gmail")!, "http://cb", "st1", env));
    expect(u.searchParams.get("state")).toBe("st1");
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(u.searchParams.get("scope")).toContain("gmail.readonly");
  });
  it("fails clearly when credentials are missing", () => {
    expect(() => buildAuthorizeUrl(findIntegration("slack")!, "http://cb", "s", {})).toThrow(/SLACK_CLIENT_ID/);
  });
  it("uses HTTP Basic + JSON for Notion", async () => {
    const f = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ access_token: "n", workspace_name: "W" }))));
    vi.stubGlobal("fetch", f);
    await exchangeCode(findIntegration("notion")!, "code", "http://cb", env);
    const init: any = (f.mock.calls[0] as any)[1];
    expect(init.headers.Authorization).toMatch(/^Basic /);
    expect(JSON.parse(init.body).grant_type).toBe("authorization_code");
  });
  it("surfaces provider errors even on HTTP 200 (GitHub style)", async () => {
    tokenReply({ error: "bad_verification_code", error_description: "expired" });
    await expect(exchangeCode(findIntegration("github")!, "c", "http://cb", env)).rejects.toThrow(/expired/);
  });
});

describe("connection vault", () => {
  it("round-trips a non-expiring token and upserts by account", async () => {
    const a = await saveConnection(db, vault, userId, "github", { accessToken: "t1", accountLabel: "octo" });
    expect(await getAccessToken(db, vault, a)).toBe("t1");
    const b = await saveConnection(db, vault, userId, "github", { accessToken: "t2", accountLabel: "octo" });
    expect(b).toBe(a);
    expect(await getAccessToken(db, vault, a)).toBe("t2");
  });
  it("refreshes an expired token, persists it, and keeps the refresh token", async () => {
    const id = await saveConnection(db, vault, userId, "gmail", { accessToken: "old", refreshToken: "r1", expiresInSec: -10, accountLabel: "me@x" });
    tokenReply({ access_token: "new", expires_in: 3600 });
    expect(await getAccessToken(db, vault, id)).toBe("new");
    const [row] = await db.select().from(schema.connections).where(eq(schema.connections.id, id));
    expect((await vault.open(row)).refresh).toBe("r1");
    expect(row.expiresAt!.getTime()).toBeGreaterThan(Date.now());
  });
  it("marks a connection expired when refresh fails", async () => {
    const id = await saveConnection(db, vault, userId, "gmail", { accessToken: "old", refreshToken: "bad", expiresInSec: -10, accountLabel: "x@x" });
    tokenReply({ error: "invalid_grant" }, 400);
    await expect(getAccessToken(db, vault, id)).rejects.toBeInstanceOf(ConnectionError);
    const [row] = await db.select().from(schema.connections).where(eq(schema.connections.id, id));
    expect(row.status).toBe("expired");
  });
  it("expires connections that cannot be refreshed", async () => {
    const id = await saveConnection(db, vault, userId, "gmail", { accessToken: "old", expiresInSec: -10, accountLabel: "y@x" });
    await expect(getAccessToken(db, vault, id)).rejects.toMatchObject({ code: "expired" });
  });
  it("refuses revoked connections", async () => {
    const id = await saveConnection(db, vault, userId, "github", { accessToken: "t", accountLabel: "rev" });
    await db.update(schema.connections).set({ status: "revoked" }).where(eq(schema.connections.id, id));
    await expect(getAccessToken(db, vault, id)).rejects.toMatchObject({ code: "revoked" });
  });
  it("worker sweep refreshes only soon-to-expire active connections", async () => {
    const soon = await saveConnection(db, vault, userId, "gmail", { accessToken: "a", refreshToken: "r", expiresInSec: 120, accountLabel: "soon" });
    await saveConnection(db, vault, userId, "gmail", { accessToken: "a", refreshToken: "r", expiresInSec: 7200, accountLabel: "later" });
    tokenReply({ access_token: "fresh", expires_in: 3600 });
    const r = await refreshExpiring(db, vault, 10 * 60_000);
    expect(r.ok).toBe(1);
    expect(await getAccessToken(db, vault, soon)).toBe("fresh");
  });
});
