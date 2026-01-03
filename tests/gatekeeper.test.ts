import Redis from 'ioredis-mock';
import { Gatekeeper } from '../src';
import { RateLimitPolicy } from '../src/types';

const buildRes = () => {
  const res: any = {
    statusCode: 200,
    body: undefined,
    headers: {} as Record<string, string>,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
    setHeader(name: string, value: string) {
      this.headers[name] = value;
    },
  };
  return res;
};

const next = jest.fn(() => Promise.resolve());

const ipPolicy: RateLimitPolicy = {
  id: 'ip-demo',
  algorithm: 'sliding-window',
  limit: 2,
  windowSeconds: 60,
  scope: 'ip',
};

describe('Gatekeeper', () => {
  beforeEach(() => next.mockClear());

  test('blocks after exceeding sliding-window limit per IP', async () => {
    const redis = new Redis();
    const gatekeeper = new Gatekeeper({ policies: [ipPolicy], redisClient: redis });
    const middleware = gatekeeper.middleware();

    const req: any = { headers: {}, ip: '1.1.1.1' };
    const res1 = buildRes();
    const res2 = buildRes();
    const res3 = buildRes();

    await middleware(req, res1, next);
    await middleware(req, res2, next);
    await middleware(req, res3, next);

    expect(res3.statusCode).toBe(429);
    expect(res3.body.policyId).toBe('ip-demo');
    expect(res3.body.error).toBe('rate_limited');
  });

  test('uses user scope when provided', async () => {
    const redis = new Redis();
    const policies: RateLimitPolicy[] = [
      {
        id: 'user-window',
        algorithm: 'fixed-window',
        limit: 1,
        windowSeconds: 60,
        scope: 'user',
      },
    ];
    const gatekeeper = new Gatekeeper({
      policies,
      redisClient: redis,
      identifyUser: (req) => req.headers['x-user-id'],
    });
    const middleware = gatekeeper.middleware();

    const req: any = { headers: { 'x-user-id': 'abc' }, ip: '2.2.2.2' };
    const res1 = buildRes();
    const res2 = buildRes();

    await middleware(req, res1, next);
    await middleware(req, res2, next);

    expect(res2.statusCode).toBe(429);
    expect(res2.body.policyId).toBe('user-window');
  });

  test('fails open when Redis throws and mode is fail-open', async () => {
    const redis = new Redis();
    const gatekeeper = new Gatekeeper({ policies: [ipPolicy], redisClient: redis, mode: 'fail-open' });
    const middleware = gatekeeper.middleware();

    jest.spyOn<any, any>(gatekeeper as any, 'applyPolicy').mockRejectedValue(new Error('redis down'));

    const req: any = { headers: {}, ip: '3.3.3.3' };
    const res = buildRes();

    await middleware(req, res, next);

    // next should have been called despite the error
    expect(next).toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
  });

  test('fails closed when Redis throws and mode is fail-closed', async () => {
    const redis = new Redis();
    const gatekeeper = new Gatekeeper({ policies: [ipPolicy], redisClient: redis, mode: 'fail-closed' });
    const middleware = gatekeeper.middleware();

    // To test fail-closed we need to throw from `check` not from applyPolicy
    jest.spyOn(gatekeeper as any, 'check').mockRejectedValue(new Error('redis down'));

    const req: any = { headers: {}, ip: '4.4.4.4' };
    const res = buildRes();

    await middleware(req, res, next);

    expect(res.statusCode).toBe(503);
    expect(res.body.error).toBe('service_unavailable');
  });

  test('sets X-RateLimit headers on allowed requests', async () => {
    const redis = new Redis();
    const gatekeeper = new Gatekeeper({ policies: [ipPolicy], redisClient: redis });
    const middleware = gatekeeper.middleware();

    const req: any = { headers: {}, ip: '5.5.5.5' };
    const res = buildRes();

    await middleware(req, res, next);

    expect(res.headers['X-RateLimit-Remaining']).toBeDefined();
    expect(res.headers['X-RateLimit-Reset']).toBeDefined();
    expect(next).toHaveBeenCalled();
  });
});
