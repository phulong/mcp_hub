import { describe, expect, it } from "vitest";
import { createTestDb } from "@mcphub/db/test";
import { schema } from "@mcphub/db";
import { cleanupJob } from "./jobs.js";

describe("cleanupJob", () => {
  it("removes only old logs, expired codes and dead tokens", async () => {
    const db = await createTestDb();
    const [u] = await db.insert(schema.users).values({ email: "w@x.com" }).returning();
    const [s] = await db.insert(schema.mcpServers).values({ userId: u.id, name: "s", slug: "s-1" }).returning();
    const day = 86400_000, now = new Date();
    await db.insert(schema.toolCalls).values([
      { serverId: s.id, toolName: "old", status: "success", createdAt: new Date(+now - 40 * day) },
      { serverId: s.id, toolName: "new", status: "success", createdAt: new Date(+now - 2 * day) },
    ]);
    await db.insert(schema.oauthClients).values({ clientId: "c", redirectUris: ["http://localhost/cb"] });
    await db.insert(schema.oauthCodes).values({ codeHash: "x", clientId: "c", userId: u.id, serverId: s.id, redirectUri: "r", codeChallenge: "c", expiresAt: new Date(+now - 1000) });
    const tok = (h: string, over: object) => ({ clientId: "c", userId: u.id, serverId: s.id, tokenHash: h, refreshHash: `r-${h}`, expiresAt: new Date(+now + 3600_000), ...over });
    await db.insert(schema.oauthTokens).values([
      tok("live", {}), tok("revoked", { revokedAt: new Date(+now - 2 * day) }), tok("dead", { expiresAt: new Date(+now - 90 * day) }),
    ]);
    expect(await cleanupJob(db, now)).toEqual({ logs: 1, codes: 1, tokens: 2 });
    expect((await db.select().from(schema.toolCalls)).map((r) => r.toolName)).toEqual(["new"]);
    expect((await db.select().from(schema.oauthTokens)).map((r) => r.tokenHash)).toEqual(["live"]);
  });
});
