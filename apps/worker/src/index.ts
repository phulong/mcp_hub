import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { createDb } from "@mcphub/db";
import { Vault, createKms } from "@mcphub/crypto";
import { cleanupJob, refreshTokensJob } from "./jobs.js";

const url = process.env.DATABASE_URL, redisUrl = process.env.REDIS_URL;
if (!url || !redisUrl) throw new Error("DATABASE_URL và REDIS_URL là bắt buộc");
const db = createDb(url);
const vault = new Vault(createKms(process.env));
const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });

const queue = new Queue("maintenance", { connection });
await queue.upsertJobScheduler("refresh-tokens", { every: 5 * 60_000 }, { name: "refresh-tokens" });
await queue.upsertJobScheduler("cleanup", { pattern: "0 3 * * *" }, { name: "cleanup" });

const worker = new Worker("maintenance", async (job) => {
  const result = job.name === "refresh-tokens" ? await refreshTokensJob(db, vault) : await cleanupJob(db);
  console.log(JSON.stringify({ job: job.name, ...result }));
  return result;
}, { connection });
worker.on("failed", (job, err) => console.error(`job ${job?.name} failed:`, err.message));
console.log("worker started");
