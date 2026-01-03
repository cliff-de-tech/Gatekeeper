"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const ioredis_mock_1 = __importDefault(require("ioredis-mock"));
const src_1 = require("../src");
const buildRes = () => {
    const res = {
        statusCode: 200,
        body: undefined,
        headers: {},
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        },
        setHeader(name, value) {
            this.headers[name] = value;
        },
    };
    return res;
};
const next = jest.fn(() => Promise.resolve());
const ipPolicy = {
    id: 'ip-demo',
    algorithm: 'sliding-window',
    limit: 2,
    windowSeconds: 60,
    scope: 'ip',
};
describe('Gatekeeper', () => {
    beforeEach(() => next.mockClear());
    test('blocks after exceeding sliding-window limit per IP', async () => {
        const redis = new ioredis_mock_1.default();
        const gatekeeper = new src_1.Gatekeeper({ policies: [ipPolicy], redisClient: redis });
        const middleware = gatekeeper.middleware();
        const req = { headers: {}, ip: '1.1.1.1' };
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
        const redis = new ioredis_mock_1.default();
        const policies = [
            {
                id: 'user-window',
                algorithm: 'fixed-window',
                limit: 1,
                windowSeconds: 60,
                scope: 'user',
            },
        ];
        const gatekeeper = new src_1.Gatekeeper({
            policies,
            redisClient: redis,
            identifyUser: (req) => req.headers['x-user-id'],
        });
        const middleware = gatekeeper.middleware();
        const req = { headers: { 'x-user-id': 'abc' }, ip: '2.2.2.2' };
        const res1 = buildRes();
        const res2 = buildRes();
        await middleware(req, res1, next);
        await middleware(req, res2, next);
        expect(res2.statusCode).toBe(429);
        expect(res2.body.policyId).toBe('user-window');
    });
    test('fails open when Redis throws and mode is fail-open', async () => {
        const redis = new ioredis_mock_1.default();
        const gatekeeper = new src_1.Gatekeeper({ policies: [ipPolicy], redisClient: redis, mode: 'fail-open' });
        const middleware = gatekeeper.middleware();
        jest.spyOn(gatekeeper, 'applyPolicy').mockRejectedValue(new Error('redis down'));
        const req = { headers: {}, ip: '3.3.3.3' };
        const res = buildRes();
        await middleware(req, res, next);
        // next should have been called despite the error
        expect(next).toHaveBeenCalled();
        expect(res.statusCode).toBe(200);
    });
});
