
import { Context, Next } from 'hono';
import { validateApiKey } from '../db/operations';

// Device ID header. X-Tenant-Id is accepted as an alias for clients that
// can't send X-Device-Id; X-Device-Id wins if both are present.
export const DEVICE_ID_HEADER_MESSAGE = 'X-Device-Id (or X-Tenant-Id) header is required';

export function getDeviceId(c: Context): string | undefined {
  return c.req.header('X-Device-Id') || c.req.header('X-Tenant-Id') || undefined;
}

// Access code header. X-Access-Token is accepted as an alias;
// X-Access-Code wins if both are present.
export const ACCESS_CODE_HEADER_MESSAGE = 'X-Access-Code (or X-Access-Token) header is required';

export function getAccessCode(c: Context): string | undefined {
  return c.req.header('X-Access-Code') || c.req.header('X-Access-Token') || undefined;
}

// Auth middleware - validates API key and access code from headers
export async function authMiddleware(c: Context, next: Next) {
  const apiKey = c.req.header('X-API-Key');
  const deviceId = getDeviceId(c);
  const accessCode = getAccessCode(c);

  if (!apiKey || apiKey !== process.env.API_KEY_SECRET) {
    return c.json(
      { error: 'Missing/Invalid API key', message: 'X-API-Key header is required' },
      401
    );
  }

  if (!deviceId) {
    return c.json(
      { error: 'Missing device ID', message: DEVICE_ID_HEADER_MESSAGE },
      401
    );
  }

  if (!accessCode) {
    return c.json(
      { error: 'Missing access code', message: ACCESS_CODE_HEADER_MESSAGE },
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
  const deviceId = getDeviceId(c);
  const accessCode = getAccessCode(c);

  if (apiKey && deviceId && accessCode) {
    const result = await validateApiKey(apiKey, deviceId, accessCode.toUpperCase());
    if (result.valid) {
      c.set('accessCode', result.accessCode!);
      c.set('deviceId', deviceId);
    }
  }

  await next();
}
