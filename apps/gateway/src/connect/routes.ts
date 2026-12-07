import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { buildAuthorizeUrl, exchangeCode, saveConnection } from "@mcphub/core";
import { findIntegration } from "@mcphub/integrations";
import { randomToken } from "@mcphub/crypto";
import type { Deps, Env } from "../lib/deps.js";
import { sessionUserId, sign, verify } from "../lib/session.js";

export function connectRoutes(d: Deps) {
  const r = new Hono<Env>();
  const redirectUri = (p: string) => `${d.cfg.gatewayUrl}/connect/${p}/callback`;
  const back = (q: string) => `${d.cfg.appUrl}/connections?${q}`;

  r.get("/:provider/start", (c) => {
    const uid = sessionUserId(c, d.cfg);
    if (!uid) return c.redirect(`${d.cfg.appUrl}/login`);
    const integ = findIntegration(c.req.param("provider"));
    if (!integ) return c.json({ error: "provider không hỗ trợ" }, 404);
    const state = randomToken(16);
    setCookie(c, "mcphub_oauth_state", sign(d.cfg.authSecret, { state, uid, p: integ.id }, 600), {
      httpOnly: true, sameSite: "Lax", secure: d.cfg.secureCookies, path: "/connect", maxAge: 600,
    });
    try { return c.redirect(buildAuthorizeUrl(integ, redirectUri(integ.id), state)); }
    catch (e) { return c.redirect(back(`error=${encodeURIComponent((e as Error).message)}`)); }
  });

  r.get("/:provider/callback", async (c) => {
    const integ = findIntegration(c.req.param("provider"));
    const st = verify<{ state: string; uid: string; p: string }>(d.cfg.authSecret, getCookie(c, "mcphub_oauth_state"));
    deleteCookie(c, "mcphub_oauth_state", { path: "/connect" });
    if (!integ || !st || st.p !== integ.id || st.state !== c.req.query("state") || sessionUserId(c, d.cfg) !== st.uid)
      return c.redirect(back("error=state_invalid"));
    const code = c.req.query("code");
    if (!code) return c.redirect(back(`error=${encodeURIComponent(c.req.query("error") ?? "denied")}`));
    try {
      const t = await exchangeCode(integ, code, redirectUri(integ.id));
      await saveConnection(d.db, d.vault, st.uid, integ.id, t);
      return c.redirect(back(`connected=${integ.id}`));
    } catch (e) {
      return c.redirect(back(`error=${encodeURIComponent((e as Error).message)}`));
    }
  });
  return r;
}
