
import { Hono } from 'hono';
import { z } from 'zod';
import { validateApiKey, registerDevice } from '../db/operations';
import { getDeviceId, getAccessCode, DEVICE_ID_HEADER_MESSAGE } from '../middleware/auth';

export const authRoutes = new Hono();

// Request validation schemas

const registerDeviceSchema = z.object({
  accessCode: z.string().min(1, 'Access code is required'),
});

// POST /api/auth/validate - Validate API key with access code from header
authRoutes.post('/validate', async (c) => {
  try {
    const apiKey = c.req.header('x-api-key');
    const deviceId = getDeviceId(c);
    const accessCode = getAccessCode(c);
    if (!apiKey || apiKey !== process.env.API_KEY_SECRET) {
         return c.json(
        { valid: false, message: 'Missing x-api-key header' },
        400
      );
    }
    if (!deviceId) {
      return c.json(
        { valid: false, message: 'Missing x-device-id (or x-tenant-id) header' },
        400
      );
    }

    if (!accessCode) {
      return c.json(
        { valid: false, message: 'Missing x-access-code (or x-access-token) header' },
        400
      );
    }

    const authResult = await validateApiKey(apiKey, deviceId, accessCode.toUpperCase());
    return c.json({
      valid: authResult.valid,
      accessCode: authResult.accessCode,
      message: authResult.message,
    });
  } catch (error: any) {
    return c.json(
      { error: 'Validation failed', message: error.message },
      500
    );
  }
});

// POST /api/auth/register - Register access code
authRoutes.post('/register', async (c) => {
  try {
    const body = await c.req.json();
    const result = registerDeviceSchema.safeParse(body);

    if (!result.success) {
      return c.json(
        { error: 'Invalid request', message: result.error.errors[0].message },
        400
      );
    }

    const { accessCode } = result.data;
    const deviceId = getDeviceId(c);
    const apiKey = c.req.header('X-API-Key');

    if (!deviceId) {
      return c.json(
        { error: 'Missing device ID', message: DEVICE_ID_HEADER_MESSAGE },
        400
      );
    }

    if (!apiKey || apiKey !== process.env.API_KEY_SECRET) {
      return c.json(
        { error: 'Missing/Invalid API key', message: 'X-API-Key header is required' },
        400
      );
    }

    const registerResult = await registerDevice(deviceId, accessCode.toUpperCase(), apiKey);

    if (!registerResult.success) {
      return c.json(
        { error: 'Registration failed', message: registerResult.message },
        400
      );
    }

    return c.json({
      success: true,
      message: 'Device registered successfully',
      deviceId,
      accessCode: accessCode.toUpperCase(),
    });
  } catch (error: any) {
    return c.json(
      { error: 'Registration failed', message: error.message },
      500
    );
  }
});