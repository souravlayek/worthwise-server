import { Context, Next } from 'hono';

// Simple in-memory rate limiter (for production, use Redis)
const rateLimitStore = new Map<string, { count: number; resetTime: number }>();

// Rate limit middleware
export function rateLimitMiddleware(maxRequests: number = 100, windowMs: number = 60000) {
  return async (c: Context, next: Next) => {
    const accessCode = c.get('accessCode') || c.req.header('X-API-Key') || c.req.header('CF-Connecting-IP') || 'unknown';
    const key = `ratelimit:${accessCode}`;
    const now = Date.now();

    let record = rateLimitStore.get(key);

    // Create new record or reset expired one
    if (!record || now > record.resetTime) {
      record = {
        count: 0,
        resetTime: now + windowMs,
      };
    }

    record.count++;
    rateLimitStore.set(key, record);

    // Set rate limit headers
    c.header('X-RateLimit-Limit', maxRequests.toString());
    c.header('X-RateLimit-Remaining', Math.max(0, maxRequests - record.count).toString());
    c.header('X-RateLimit-Reset', Math.ceil(record.resetTime / 1000).toString());

    // Check if limit exceeded
    if (record.count > maxRequests) {
      return c.json(
        {
          error: 'Rate limit exceeded',
          message: `Too many requests. Maximum ${maxRequests} requests per ${windowMs / 1000} seconds.`,
          retryAfter: Math.ceil((record.resetTime - now) / 1000),
        },
        429
      );
    }

    await next();
  };
}

// Cleanup old rate limit entries periodically (every hour)
setInterval(() => {
  const now = Date.now();
  for (const [key, record] of rateLimitStore.entries()) {
    if (now > record.resetTime) {
      rateLimitStore.delete(key);
    }
  }
}, 3600000);
