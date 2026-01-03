import Redis from 'ioredis';

export interface CounterResult {
  count: number;
  allowed: boolean;
  remaining: number;
  resetSeconds: number;
}

export class RedisRateLimiter {
  private redis: Redis;
  private prefix: string;

  constructor(redis: Redis, prefix = 'gatekeeper') {
    this.redis = redis;
    this.prefix = prefix;
  }

  private key(name: string): string {
    return `${this.prefix}:${name}`;
  }

  async fixedWindow(name: string, windowSeconds: number, limit: number): Promise<CounterResult> {
    const key = this.key(name);
    const multi = this.redis.multi();
    multi.incr(key);
    multi.ttl(key);
    const result = await multi.exec();
    if (!result) {
      throw new Error('Redis multi exec returned null');
    }
    const countRaw = result[0]?.[1] as number;
    let ttl = result[1]?.[1] as number;

    if (ttl === -1) {
      await this.redis.expire(key, windowSeconds);
      ttl = windowSeconds;
    } else if (ttl === -2) {
      // key was missing during ttl fetch; set expiration
      await this.redis.expire(key, windowSeconds);
      ttl = windowSeconds;
    }

    const allowed = countRaw <= limit;
    return { count: countRaw, allowed, remaining: Math.max(0, limit - countRaw), resetSeconds: ttl };
  }

  async slidingWindow(name: string, windowSeconds: number, limit: number): Promise<CounterResult> {
    const key = this.key(name);
    const nowMs = Date.now();
    const windowStart = nowMs - windowSeconds * 1000;

    const multi = this.redis.multi();
    multi.zremrangebyscore(key, 0, windowStart);
    multi.zadd(key, nowMs, nowMs.toString());
    multi.zcard(key);
    multi.expire(key, windowSeconds);
    const result = await multi.exec();
    if (!result) {
      throw new Error('Redis multi exec returned null');
    }
    const count = result[2]?.[1] as number;
    const ttl = result[3]?.[1] as number;

    const allowed = count <= limit;
    return { count, allowed, remaining: Math.max(0, limit - count), resetSeconds: ttl };
  }
}
