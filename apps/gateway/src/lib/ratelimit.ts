import { Redis } from "ioredis";

export interface RateLimiter {
  hit(key: string, limit: number, windowMs: number): Promise<{ allowed: boolean; retryAfterMs: number }>;
}

export class MemoryRateLimiter implements RateLimiter {
  private hits = new Map<string, number[]>();
  async hit(key: string, limit: number, windowMs: number) {
    const now = Date.now();
    const arr = (this.hits.get(key) ?? []).filter((t) => t > now - windowMs);
    if (arr.length >= limit) {
      this.hits.set(key, arr);
      return { allowed: false, retryAfterMs: arr[0] + windowMs - now };
    }
    arr.push(now);
    this.hits.set(key, arr);
    return { allowed: true, retryAfterMs: 0 };
  }
}

/** Sliding window over a Redis sorted set. */
export class RedisRateLimiter implements RateLimiter {
  constructor(private redis: Redis) {}
  async hit(key: string, limit: number, windowMs: number) {
    const k = `rl:${key}`, now = Date.now();
    const res = await this.redis.multi()
      .zremrangebyscore(k, 0, now - windowMs)
      .zcard(k)
      .zadd(k, now, `${now}:${Math.random()}`)
      .pexpire(k, windowMs)
      .exec();
    const count = Number(res?.[1]?.[1] ?? 0);
    if (count >= limit) {
      const oldest = await this.redis.zrange(k, 0, 0, "WITHSCORES");
      await this.redis.zremrangebyrank(k, -1, -1); // don't count the rejected hit
      return { allowed: false, retryAfterMs: Math.max(0, Number(oldest[1] ?? now) + windowMs - now) };
    }
    return { allowed: true, retryAfterMs: 0 };
  }
}

export function createRateLimiter(redisUrl?: string): RateLimiter {
  return redisUrl ? new RedisRateLimiter(new Redis(redisUrl, { maxRetriesPerRequest: 2 })) : new MemoryRateLimiter();
}
