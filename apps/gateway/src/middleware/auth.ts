import type { MiddlewareHandler } from "hono";
import type { Deps, Env } from "../lib/deps.js";
import { sessionUserId } from "../lib/session.js";

export const requireUser = (d: Deps): MiddlewareHandler<Env> => async (c, next) => {
  const uid = sessionUserId(c, d.cfg);
  if (!uid) return c.json({ error: "unauthenticated" }, 401);
  c.set("userId", uid);
  await next();
};
