import { Hono } from 'hono';
import { z } from 'zod';
import { fullSync } from '../db/operations';

export const syncRoutes = new Hono();

// Request validation schema for sync change
const syncChangeSchema = z.object({
  deviceId: z.string().min(1, 'Device ID is required'),
  entityType: z.enum(['transaction', 'account', 'category', 'budget', 'budgetItem', 'project', 'emi']),
  entityId: z.string().min(1, 'Entity ID is required'),
  operation: z.enum(['create', 'update', 'delete']),
  payload: z.record(z.any()),
  timestamp: z.number(),
});

// Request validation schema for sync endpoint
const syncRequestSchema = z.object({
  lastSyncTime: z.number().nullable(),
  changes: z.array(syncChangeSchema).default([]),
});

// POST /api/sync - Unified sync endpoint
syncRoutes.post('/', async (c) => {
  try {
    const deviceId = c.get('deviceId');
    const accessCode = c.get('accessCode');
    const body = await c.req.json();
    const result = syncRequestSchema.safeParse(body);

    if (!result.success) {
      return c.json(
        { 
          success: false,
          lastSyncTime: Date.now(),
          changes: [],
          errors: [`Invalid request: ${result.error.errors[0].message}`],
        },
        400
      );
    }

    const { lastSyncTime, changes } = result.data;

    // Perform full sync
    const syncResult = await fullSync(
      deviceId,
      accessCode,
      changes,
      lastSyncTime ?? undefined
    );
    return c.json({
      success: syncResult.success,
      lastSyncTime: syncResult.lastSyncTime.getTime(),
      changes: syncResult.pulledChanges,
      errors: syncResult.errors,
    });
  } catch (error: any) {
    return c.json(
      { 
        success: false,
        lastSyncTime: Date.now(),
        changes: [],
        errors: [`Sync failed: ${error.message}`],
      },
      500
    );
  }
});
