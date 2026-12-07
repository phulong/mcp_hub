import { serve } from "@hono/node-server";
import { createDb } from "@mcphub/db";
import { Vault, createKms } from "@mcphub/crypto";
import { createApp } from "./app.js";
import { loadConfig } from "./lib/config.js";
import { createRateLimiter } from "./lib/ratelimit.js";

const cfg = loadConfig();
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL chưa được đặt");
const app = createApp({
  cfg, db: createDb(process.env.DATABASE_URL),
  vault: new Vault(createKms(process.env)), limiter: createRateLimiter(process.env.REDIS_URL),
});
const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, () => console.log(`gateway listening on :${port}`));
