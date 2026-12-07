import type { Db } from "@mcphub/db";
import type { Vault } from "@mcphub/crypto";
import type { Config } from "./config.js";
import type { RateLimiter } from "./ratelimit.js";

export interface Deps { db: Db; vault: Vault; cfg: Config; limiter: RateLimiter }
export type Env = { Variables: { userId: string } };
