import type { Integration, TokenResult } from "@mcphub/integrations";

export function providerCreds(i: Integration, env: Record<string, string | undefined> = process.env) {
  if (!i.oauth) throw new Error(`${i.name} không dùng OAuth`);
  const id = env[i.oauth.clientIdEnv], secret = env[i.oauth.clientSecretEnv];
  if (!id || !secret) throw new Error(`Chưa cấu hình ${i.oauth.clientIdEnv}/${i.oauth.clientSecretEnv}`);
  return { id, secret };
}

export function buildAuthorizeUrl(i: Integration, redirectUri: string, state: string, env = process.env) {
  const { id } = providerCreds(i, env);
  const o = i.oauth!;
  const u = new URL(o.authorizeUrl);
  u.searchParams.set("client_id", id);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("state", state);
  if (o.scopes.length) u.searchParams.set("scope", o.scopes.join(o.scopeSeparator ?? " "));
  for (const [k, v] of Object.entries(o.authorizeParams ?? {})) u.searchParams.set(k, v);
  return u.toString();
}

async function tokenRequest(i: Integration, params: Record<string, string>, env = process.env) {
  const { id, secret } = providerCreds(i, env);
  const o = i.oauth!;
  const headers: Record<string, string> = { Accept: "application/json" };
  const body: Record<string, string> = { ...params };
  if (o.tokenAuth === "basic") headers.Authorization = `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`;
  else { body.client_id = id; body.client_secret = secret; }
  let payload: string;
  if (o.tokenJson) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
  else { headers["Content-Type"] = "application/x-www-form-urlencoded"; payload = new URLSearchParams(body).toString(); }
  const res = await fetch(o.tokenUrl, { method: "POST", headers, body: payload });
  const raw: any = await res.json().catch(() => ({}));
  if (!res.ok || raw.error) throw new Error(`${i.name} token endpoint ${res.status}: ${raw.error_description ?? raw.error ?? "lỗi"}`);
  return raw;
}

function normalise(i: Integration, raw: any): TokenResult {
  if (i.parseToken) return i.parseToken(raw);
  return {
    accessToken: raw.access_token, refreshToken: raw.refresh_token, expiresInSec: raw.expires_in,
    scopes: raw.scope ? String(raw.scope).split(/[ ,]/).filter(Boolean) : undefined,
  };
}

export async function exchangeCode(i: Integration, code: string, redirectUri: string, env = process.env) {
  const raw = await tokenRequest(i, { grant_type: "authorization_code", code, redirect_uri: redirectUri }, env);
  const t = normalise(i, raw);
  if (!t.accessToken) throw new Error(`${i.name}: token endpoint không trả access_token`);
  t.accountLabel ??= await i.fetchAccountLabel?.(t.accessToken, raw);
  return t;
}

export async function refreshAccessToken(i: Integration, refreshToken: string, env = process.env) {
  const raw = await tokenRequest(i, { grant_type: "refresh_token", refresh_token: refreshToken }, env);
  const t = normalise(i, raw);
  t.refreshToken ??= refreshToken; // providers may omit a rotated refresh token
  return t;
}
