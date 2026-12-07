import { Hono } from "hono";
import { z } from "zod";
import { eq, schema } from "@mcphub/db";
import type { Deps, Env } from "../lib/deps.js";
import { endSession, hashPassword, startSession, verifyPassword } from "../lib/session.js";
import { requireUser } from "../middleware/auth.js";

const creds = z.object({ email: z.string().email().max(200), password: z.string().min(8).max(200), name: z.string().max(100).optional() });

export function authRoutes(d: Deps) {
  const r = new Hono<Env>();
  const { users } = schema;

  r.post("/register", async (c) => {
    const p = creds.safeParse(await c.req.json().catch(() => null));
    if (!p.success) return c.json({ error: "Email hợp lệ và mật khẩu ≥ 8 ký tự là bắt buộc" }, 400);
    const email = p.data.email.toLowerCase();
    const [dup] = await d.db.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (dup) return c.json({ error: "Email đã được đăng ký" }, 409);
    const [u] = await d.db.insert(users).values({ email, name: p.data.name, passwordHash: await hashPassword(p.data.password) }).returning();
    startSession(c, d.cfg, u.id);
    return c.json({ id: u.id, email: u.email, name: u.name }, 201);
  });

  r.post("/login", async (c) => {
    const p = creds.pick({ email: true }).extend({ password: z.string() }).safeParse(await c.req.json().catch(() => null));
    if (!p.success) return c.json({ error: "Thiếu email hoặc mật khẩu" }, 400);
    const email = p.data.email.toLowerCase();
    const rl = await d.limiter.hit(`login:${email}`, 10, 60_000);
    if (!rl.allowed) return c.json({ error: "Thử lại sau ít phút" }, 429);
    const [u] = await d.db.select().from(users).where(eq(users.email, email));
    if (!u || !(await verifyPassword(p.data.password, u.passwordHash))) return c.json({ error: "Sai email hoặc mật khẩu" }, 401);
    startSession(c, d.cfg, u.id);
    return c.json({ id: u.id, email: u.email, name: u.name });
  });

  r.post("/logout", (c) => { endSession(c); return c.json({ ok: true }); });

  r.get("/me", requireUser(d), async (c) => {
    const [u] = await d.db.select({ id: users.id, email: users.email, name: users.name }).from(users).where(eq(users.id, c.get("userId")));
    return u ? c.json(u) : c.json({ error: "unauthenticated" }, 401);
  });
  return r;
}
