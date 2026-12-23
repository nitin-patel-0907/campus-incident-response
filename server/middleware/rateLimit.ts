import type { NextFunction, Request, Response } from 'express';
import { loadServerConfig } from '../config/env';

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  label: string;
  keyPrefix: string;
}

interface RateLimitDecision {
  allowed: boolean;
  retryAfterSec: number;
}

function createInMemorySlidingWindow(windowMs: number, max: number) {
  const hits = new Map<string, number[]>();
  const cleanupInterval = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of hits.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        hits.delete(key);
      } else {
        hits.set(key, active);
      }
    }
  }, windowMs);

  if (typeof cleanupInterval.unref === 'function') {
    cleanupInterval.unref();
  }

  return (key: string): RateLimitDecision => {
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(key) || []).filter((ts) => ts > cutoff);

    if (recent.length >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
      return { allowed: false, retryAfterSec };
    }

    recent.push(now);
    hits.set(key, recent);
    return { allowed: true, retryAfterSec: 0 };
  };
}

async function checkUpstashFixedWindow(
  redisUrl: string,
  redisToken: string,
  bucketKey: string,
  windowSec: number,
  max: number
): Promise<RateLimitDecision> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1500);
  if (typeof timeout.unref === 'function') timeout.unref();

  try {
    const res = await fetch(`${redisUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${redisToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', bucketKey],
        ['EXPIRE', bucketKey, String(windowSec), 'NX'],
        ['TTL', bucketKey],
      ]),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`Upstash HTTP ${res.status}`);
    }

    const payload = (await res.json()) as Array<{ result?: number }>;
    const count = Number(payload?.[0]?.result ?? 0);
    const ttl = Math.max(1, Number(payload?.[2]?.result ?? windowSec));

    if (count > max) {
      return { allowed: false, retryAfterSec: ttl };
    }
    return { allowed: true, retryAfterSec: 0 };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Distributed-ready rate limiter: uses Upstash Redis REST when UPSTASH_REDIS_REST_URL
 * and UPSTASH_REDIS_REST_TOKEN are configured, with a safe in-memory fallback.
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const checkMemory = createInMemorySlidingWindow(options.windowMs, options.max);
  const windowSec = Math.max(1, Math.ceil(options.windowMs / 1000));

  return async (req: Request, res: Response, next: NextFunction) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `rl:${options.keyPrefix}:${clientIp}`;
    const config = loadServerConfig();

    let decision: RateLimitDecision;
    if (config.upstashRedisUrl && config.upstashRedisToken) {
      try {
        decision = await checkUpstashFixedWindow(
          config.upstashRedisUrl,
          config.upstashRedisToken,
          key,
          windowSec,
          options.max
        );
      } catch {
        // Fail safely to local sliding window if Redis is transiently unreachable
        decision = checkMemory(key);
      }
    } else {
      decision = checkMemory(key);
    }

    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfterSec));
      return res.status(429).json({
        error: `Too many ${options.label} requests. Please try again in ${decision.retryAfterSec} seconds.`,
      });
    }

    return next();
  };
}
