"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const src_1 = require("../src");
const app = (0, express_1.default)();
const gatekeeper = new src_1.Gatekeeper({
    policies: [
        {
            id: 'ip-basic',
            algorithm: 'sliding-window',
            limit: 100,
            windowSeconds: 60,
            scope: 'ip',
            description: '100 requests per minute per IP',
        },
        {
            id: 'user-tight',
            algorithm: 'fixed-window',
            limit: 20,
            windowSeconds: 60,
            scope: 'user',
            description: '20 requests per minute per user ID',
        },
    ],
    identifyUser: (req) => req.headers['x-user-id'],
});
app.use(gatekeeper.middleware());
app.get('/health', (_req, res) => res.send({ ok: true }));
app.get('/data', (_req, res) => res.send({ data: 'secured payload' }));
app.listen(3000, () => {
    // eslint-disable-next-line no-console
    console.log('Example app listening on port 3000');
});
