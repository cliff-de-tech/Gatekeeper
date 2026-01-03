export type Algorithm = 'fixed-window' | 'sliding-window';

export type Scope = 'ip' | 'user' | 'ip-user';

export interface RateLimitPolicy {
  id: string;
  algorithm: Algorithm;
  limit: number;
  windowSeconds: number;
  scope: Scope;
  keyPrefix?: string;
  penaltySeconds?: number;
  description?: string;
}

export type EnforcementMode = 'fail-open' | 'fail-closed';

export interface GatekeeperOptions {
  policies: RateLimitPolicy[];
  redisUrl?: string;
  redisClient?: import('ioredis').default;
  redisPrefix?: string;
  mode?: EnforcementMode;
  logger?: GatekeeperLogger;
  identifyUser?: (req: any) => string | undefined;
}

export interface Decision {
  allowed: boolean;
  remaining?: number;
  resetSeconds?: number;
  policyId?: string;
  reason?: string;
}

export interface MetricsEvent {
  policyId: string;
  decision: Decision;
  key: string;
  count: number;
}

export interface GatekeeperLogger {
  info: (msg: string, meta?: Record<string, unknown>) => void;
  warn: (msg: string, meta?: Record<string, unknown>) => void;
  error: (msg: string, meta?: Record<string, unknown>) => void;
}
