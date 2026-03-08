
import { Context, Next } from 'hono';
import { validateApiKey } from '../db/operations';

// Auth middleware - validates API key and access code from headers
export async function authMiddleware(c: Context, next: Next) {
  const apiKey = c.req.header('X-API-Key');
  const deviceId = c.req.header('X-Device-Id');
  const accessCode = c.req.header('X-Access-Code');

  if (!apiKey || apiKey !== process.env.API_KEY_SECRET) {
    return c.json(
      { error: 'Missing/Invalid API key', message: 'X-API-Key header is required' },
      401
    );
  }

  if (!deviceId) {
    return c.json(
      { error: 'Missing device ID', message: 'X-Device-Id header is required' },
      401
    );
  }

  if (!accessCode) {
    return c.json(
      { error: 'Missing access code', message: 'X-Access-Code header is required' },
      401
    );
  }

  const result = await validateApiKey(apiKey, deviceId, accessCode.toUpperCase());

  if (!result.valid) {
    return c.json(
      { error: 'Authentication failed', message: result.message },
      401
    );
  }

  // Attach access code and deviceId to context for use in route handlers
  c.set('accessCode', result.accessCode!);
  c.set('deviceId', deviceId);

  await next();
}

// Optional auth middleware - doesn't fail if API key is missing/invalid
export async function optionalAuthMiddleware(c: Context, next: Next) {
  const apiKey = c.req.header('X-API-Key');
  const deviceId = c.req.header('X-Device-Id');
  const accessCode = c.req.header('X-Access-Code');

  if (apiKey && deviceId && accessCode) {
    const result = await validateApiKey(apiKey, deviceId, accessCode.toUpperCase());
    if (result.valid) {
      c.set('accessCode', result.accessCode!);
      c.set('deviceId', deviceId);
    }
  }

  await next();
}
