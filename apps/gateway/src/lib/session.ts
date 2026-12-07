import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import type { Context } from "hono";
import type { Config } from "./config.js";

const scrypt = promisify(scryptCb) as (p: string, s: Buffer, n: number) => Promise<Buffer>;

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await scrypt(pw, salt, 64)).toString("hex")}`;
}
export async function verifyPassword(pw: string, stored: string | null) {
  if (!stored) return false;
  const [salt, hash] = stored.split(":");
  const got = await scrypt(pw, Buffer.from(salt, "hex"), 64);
  const want = Buffer.from(hash, "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

const mac = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest("base64url");

/** Sign a JSON payload with an expiry. Used for cookies and the OAuth consent transaction. */
export function sign(secret: string, payload: object, ttlSec: number) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec })).toString("base64url");
  return `${body}.${mac(secret, body)}`;
}
export function verify<T>(secret: string, token: string | undefined): (T & { exp: number }) | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const want = Buffer.from(mac(secret, body)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const p = JSON.parse(Buffer.from(body, "base64url").toString());
  return p.exp > Date.now() / 1000 ? p : null;
}

const COOKIE = "mcphub_session";
export function startSession(c: Context, cfg: Config, userId: string) {
  setCookie(c, COOKIE, sign(cfg.authSecret, { uid: userId }, 7 * 86400), {
    httpOnly: true, sameSite: "Lax", secure: cfg.secureCookies, path: "/", maxAge: 7 * 86400, domain: cfg.cookieDomain,
  });
}
export function endSession(c: Context) { deleteCookie(c, COOKIE, { path: "/" }); }
export function sessionUserId(c: Context, cfg: Config): string | null {
  return verify<{ uid: string }>(cfg.authSecret, getCookie(c, COOKIE))?.uid ?? null;
}
