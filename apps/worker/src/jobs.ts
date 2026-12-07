import { and, eq, lt, isNotNull, or, schema, type Db } from "@mcphub/db";
import { refreshExpiring } from "@mcphub/core";
import type { Vault } from "@mcphub/crypto";

export const LOG_RETENTION_DAYS = 30;

export const refreshTokensJob = (db: Db, vault: Vault) => refreshExpiring(db, vault);

/** Drops old tool_calls, expired auth codes and long-dead OAuth tokens. */
export async function cleanupJob(db: Db, now = new Date()) {
  const { toolCalls, oauthCodes, oauthTokens } = schema;
  const logs = await db.delete(toolCalls).where(lt(toolCalls.createdAt, new Date(now.getTime() - LOG_RETENTION_DAYS * 86400_000))).returning({ id: toolCalls.id });
  const codes = await db.delete(oauthCodes).where(lt(oauthCodes.expiresAt, now)).returning({ c: oauthCodes.codeHash });
  // Access tokens expire after 1h but refresh tokens outlive them; only drop revoked tokens and
  // tokens untouched for 60 days past access expiry.
  const stale = new Date(now.getTime() - 60 * 86400_000);
  const tokens = await db.delete(oauthTokens)
    .where(or(and(isNotNull(oauthTokens.revokedAt), lt(oauthTokens.revokedAt, new Date(now.getTime() - 86400_000))), lt(oauthTokens.expiresAt, stale)))
    .returning({ id: oauthTokens.id });
  return { logs: logs.length, codes: codes.length, tokens: tokens.length };
}
