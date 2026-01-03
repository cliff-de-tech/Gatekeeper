import type { Request, Response, NextFunction } from 'express';
import { Decision, GatekeeperLogger, GatekeeperOptions, RateLimitPolicy, Scope } from './types';
import { RedisRateLimiter } from './counter';
import { createRedisClient } from './redis';
import Redis from 'ioredis';

const defaultLogger: GatekeeperLogger = {
  info: (msg, meta) => console.log(msg, meta ?? {}),
  warn: (msg, meta) => console.warn(msg, meta ?? {}),
  error: (msg, meta) => console.error(msg, meta ?? {}),
};

export class Gatekeeper {
  private policies: RateLimitPolicy[];
  private redis: Redis;
  private limiter: RedisRateLimiter;
  private logger: GatekeeperLogger;
  private mode: 'fail-open' | 'fail-closed';
  private identifyUser?: (req: Request) => string | undefined;

  constructor(options: GatekeeperOptions) {
    this.policies = options.policies;
    this.logger = options.logger ?? defaultLogger;
    this.mode = options.mode ?? 'fail-open';
    this.redis = (options.redisClient as Redis | undefined) ?? createRedisClient(options.redisUrl, this.logger);
    this.limiter = new RedisRateLimiter(this.redis, options.redisPrefix);
    this.identifyUser = options.identifyUser as (req: Request) => string | undefined;
  }

  middleware = () => async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const decision = await this.check(req);
      if (decision.allowed) {
        res.setHeader('X-RateLimit-Remaining', String(decision.remaining ?? ''));
        res.setHeader('X-RateLimit-Reset', String(decision.resetSeconds ?? ''));
        return next();
      }

      res.status(429).json({
        error: 'rate_limited',
        policyId: decision.policyId,
        reason: decision.reason,
        retryAfterSeconds: decision.resetSeconds,
      });
    } catch (err) {
      this.logger.error('Gatekeeper middleware failed', { err });
      if (this.mode === 'fail-open') {
        return next();
      }
      res.status(503).json({ error: 'service_unavailable' });
    }
  };

  async check(req: Request): Promise<Decision> {
    const ip = this.extractIp(req);
    const userId = this.identifyUser?.(req);

    for (const policy of this.policies) {
      const key = this.buildKey(policy, ip, userId);
      if (!key) {
        continue;
      }

      try {
        const result = await this.applyPolicy(policy, key);
        if (!result.allowed) {
          const decision: Decision = {
            allowed: false,
            remaining: result.remaining,
            resetSeconds: result.resetSeconds,
            policyId: policy.id,
            reason: 'threshold_exceeded',
          };
          this.logger.warn('Gatekeeper deny', { policyId: policy.id, key, count: result.count });
          return decision;
        }
      } catch (err) {
        this.logger.error('Gatekeeper policy error', { policyId: policy.id, err });
        if (this.mode === 'fail-closed') {
          return { allowed: false, policyId: policy.id, reason: 'redis_failure' };
        }
      }
    }

    return { allowed: true };
  }

  private async applyPolicy(policy: RateLimitPolicy, key: string) {
    if (policy.algorithm === 'fixed-window') {
      return this.limiter.fixedWindow(key, policy.windowSeconds, policy.limit);
    }
    return this.limiter.slidingWindow(key, policy.windowSeconds, policy.limit);
  }

  private buildKey(policy: RateLimitPolicy, ip?: string, userId?: string): string | undefined {
    const parts = [policy.keyPrefix ?? policy.id];
    const scope = policy.scope;

    if (scope === 'ip' && ip) parts.push(`ip:${ip}`);
    else if (scope === 'user' && userId) parts.push(`user:${userId}`);
    else if (scope === 'ip-user' && ip && userId) parts.push(`ip:${ip}`, `user:${userId}`);
    else return undefined;

    return parts.join(':');
  }

  private extractIp(req: Request): string | undefined {
    const xfwd = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim();
    return xfwd || req.ip || req.socket.remoteAddress || undefined;
  }
}
