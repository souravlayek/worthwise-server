import { Context, Next } from 'hono';
import { validateApiKey } from '../db/operations';

// Auth middleware - validates API key from X-API-Key header
export async function authMiddleware(c: Context, next: Next) {
  const apiKey = c.req.header('X-API-Key');

  if (!apiKey) {
    return c.json(
      { error: 'Missing API key', message: 'X-API-Key header is required' },
      401
    );
  }

  const result = await validateApiKey(apiKey);

  if (!result.valid) {
    return c.json(
      { error: 'Authentication failed', message: result.message },
      401
    );
  }

  // Attach device ID to context for use in route handlers
  c.set('deviceId', result.deviceId!);

  await next();
}

// Optional auth middleware - doesn't fail if API key is missing/invalid
export async function optionalAuthMiddleware(c: Context, next: Next) {
  const apiKey = c.req.header('X-API-Key');

  if (apiKey) {
    const result = await validateApiKey(apiKey);
    if (result.valid) {
      c.set('deviceId', result.deviceId!);
    }
  }

  await next();
}
