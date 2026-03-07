import { Hono } from 'hono';
import { z } from 'zod';
import { validateApiKey, registerDevice } from '../db/operations';

export const authRoutes = new Hono();

// Request validation schemas
const validateApiKeySchema = z.object({
  apiKey: z.string().min(1, 'API key is required'),
});

const registerDeviceSchema = z.object({
  deviceId: z.string().min(1, 'Device ID is required'),
  apiKey: z.string().min(8, 'API key must be at least 8 characters'),
  name: z.string().optional(),
});

// POST /api/auth/validate - Validate API key
authRoutes.post('/validate', async (c) => {
  try {
    const body = await c.req.json();
    const result = validateApiKeySchema.safeParse(body);

    if (!result.success) {
      return c.json(
        { error: 'Invalid request', message: result.error.errors[0].message },
        400
      );
    }

    const { apiKey } = result.data;
    const authResult = await validateApiKey(apiKey);
    console.log({
      body: body,
      valid: authResult.valid,
      deviceId: authResult.deviceId,
      message: authResult.message,
    })
    return c.json({
      valid: authResult.valid,
      deviceId: authResult.deviceId,
      message: authResult.message,
    });
  } catch (error: any) {
    return c.json(
      { error: 'Validation failed', message: error.message },
      500
    );
  }
});

// POST /api/auth/register - Register new device
authRoutes.post('/register', async (c) => {
  try {
    const body = await c.req.json();
    const result = registerDeviceSchema.safeParse(body);

    if (!result.success) {
      console.log(result, body)
      return c.json(
        { error: 'Invalid request', message: result.error.errors[0].message },
        400
      );
    }

    const { deviceId, apiKey, name } = result.data;
    const registerResult = await registerDevice(deviceId, apiKey, name);

    if (!registerResult.success) {
      console.log(registerResult)
      return c.json(
        { error: 'Registration failed', message: registerResult.message },
        400
      );
    }

    return c.json({
      success: true,
      message: 'Device registered successfully',
      deviceId,
    });
  } catch (error: any) {
    return c.json(
      { error: 'Registration failed', message: error.message },
      500
    );
  }
});
