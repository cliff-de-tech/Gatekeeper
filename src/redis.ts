import Redis from 'ioredis';
import { GatekeeperLogger } from './types';

export const createRedisClient = (redisUrl?: string, logger?: GatekeeperLogger): Redis => {
  const client = new Redis(redisUrl ?? 'redis://localhost:6379');

  client.on('error', (err) => {
    logger?.error('Redis error', { err: err.message });
  });

  client.on('connect', () => {
    logger?.info('Redis connected');
  });

  return client;
};
