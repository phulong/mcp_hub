import { and, eq, lt, isNotNull, schema, type Db } from "@mcphub/db";
import type { Vault } from "@mcphub/crypto";
import { findIntegration, type TokenResult } from "@mcphub/integrations";
import { refreshAccessToken } from "./provider-oauth.js";

const { connections } = schema;
const SKEW_MS = 60_000;

export class ConnectionError extends Error {
  constructor(message: string, public code: "revoked" | "expired" | "missing") { super(message); }
}

export async function saveConnection(db: Db, vault: Vault, userId: string, provider: string, t: TokenResult) {
  const sealed = await vault.seal(t.accessToken, t.refreshToken);
  const expiresAt = t.expiresInSec ? new Date(Date.now() + t.expiresInSec * 1000) : null;
  const values = { ...sealed, scopes: t.scopes ?? null, expiresAt, status: "active", accountLabel: t.accountLabel ?? null };
  const [existing] = await db.select({ id: connections.id }).from(connections).where(and(
    eq(connections.userId, userId), eq(connections.provider, provider),
    t.accountLabel ? eq(connections.accountLabel, t.accountLabel) : isNotNull(connections.userId),
  ));
  if (existing) {
    await db.update(connections).set(values).where(eq(connections.id, existing.id));
    return existing.id;
  }
  const [row] = await db.insert(connections).values({ userId, provider, ...values }).returning({ id: connections.id });
  return row.id;
}

/** Returns a usable access token, refreshing (and persisting) it if it is about to expire. */
export async function getAccessToken(db: Db, vault: Vault, connectionId: string): Promise<string> {
  const [c] = await db.select().from(connections).where(eq(connections.id, connectionId));
  if (!c) throw new ConnectionError("Connection không tồn tại", "missing");
  if (c.status === "revoked") throw new ConnectionError(`Connection ${c.provider} đã bị thu hồi. Hãy kết nối lại trên dashboard.`, "revoked");
  const secrets = await vault.open(c);
  const needsRefresh = c.expiresAt && c.expiresAt.getTime() - Date.now() < SKEW_MS;
  if (!needsRefresh) return secrets.access;
  return refreshConnection(db, vault, connectionId);
}

export async function refreshConnection(db: Db, vault: Vault, connectionId: string): Promise<string> {
  const [c] = await db.select().from(connections).where(eq(connections.id, connectionId));
  if (!c) throw new ConnectionError("Connection không tồn tại", "missing");
  const secrets = await vault.open(c);
  const integration = findIntegration(c.provider);
  if (!secrets.refresh || !integration) {
    await db.update(connections).set({ status: "expired" }).where(eq(connections.id, c.id));
    throw new ConnectionError(`Connection ${c.provider} đã hết hạn và không có refresh token. Hãy kết nối lại.`, "expired");
  }
  try {
    const t = await refreshAccessToken(integration, secrets.refresh);
    const sealed = await vault.seal(t.accessToken, t.refreshToken);
    await db.update(connections).set({
      ...sealed, status: "active",
      expiresAt: t.expiresInSec ? new Date(Date.now() + t.expiresInSec * 1000) : null,
    }).where(eq(connections.id, c.id));
    return t.accessToken;
  } catch (e) {
    await db.update(connections).set({ status: "expired" }).where(eq(connections.id, c.id));
    throw new ConnectionError(`Refresh token ${c.provider} thất bại: ${(e as Error).message}`, "expired");
  }
}

/** For the worker: refresh every active connection expiring within `withinMs`. */
export async function refreshExpiring(db: Db, vault: Vault, withinMs = 10 * 60_000) {
  const rows = await db.select({ id: connections.id }).from(connections).where(and(
    eq(connections.status, "active"), isNotNull(connections.expiresAt),
    lt(connections.expiresAt, new Date(Date.now() + withinMs)),
  ));
  let ok = 0, failed = 0;
  for (const r of rows) {
    try { await refreshConnection(db, vault, r.id); ok++; } catch { failed++; }
  }
  return { ok, failed };
}
