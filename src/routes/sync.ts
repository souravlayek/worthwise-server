import { Hono } from 'hono';
import { z } from 'zod';
import { authMiddleware } from '../middleware/auth';
import { pushChanges, pullChanges, fullSync } from '../db/operations';

export const syncRoutes = new Hono();

// Apply auth middleware to all sync routes
syncRoutes.use('/*', authMiddleware);

// Request validation schemas
const syncChangeSchema = z.object({
  entityType: z.string(),
  entityId: z.string(),
  operation: z.enum(['create', 'update', 'delete']),
  payload: z.record(z.any()),
  timestamp: z.number(),
});

const pushRequestSchema = z.object({
  deviceId: z.string(),
  changes: z.array(syncChangeSchema).default([]),
});

const pullRequestSchema = z.object({
  deviceId: z.string(),
  since: z.number().optional(),
});

const fullSyncRequestSchema = z.object({
  deviceId: z.string(),
  lastSyncTime: z.number().nullable().optional(),
  changes: z.array(syncChangeSchema).default([]),
});

// POST /api/sync/push - Push local changes to server
syncRoutes.post('/push', async (c) => {
  try {
    const body = await c.req.json();
    const result = pushRequestSchema.safeParse(body);

    if (!result.success) {
      return c.json(
        { error: 'Invalid request', message: result.error.errors[0].message },
        400
      );
    }

    const { deviceId, changes } = result.data;
    const pushResult = await pushChanges(deviceId, changes);

    return c.json({
      success: pushResult.success,
      pushedCount: pushResult.pushedCount,
      errors: pushResult.errors,
    });
  } catch (error: any) {
    return c.json(
      { error: 'Sync failed', message: error.message },
      500
    );
  }
});

// GET /api/sync/pull - Pull changes from server
syncRoutes.get('/pull', async (c) => {
  try {
    const deviceId = c.get('deviceId');
    const since = c.req.query('since');
    const sinceNum = since ? parseInt(since, 10) : undefined;

    const pullResult = await pullChanges(deviceId, sinceNum);

    return c.json({
      lastSyncTime: pullResult.lastSyncTime.toISOString(),
      changes: pullResult.changes,
      count: pullResult.changes.length,
    });
  } catch (error: any) {
    return c.json(
      { error: 'Sync failed', message: error.message },
      500
    );
  }
});

// POST /api/sync/full - Full bidirectional sync
syncRoutes.post('/full', async (c) => {
  try {
    const deviceId = c.get('deviceId');
    const body = await c.req.json();
    const result = fullSyncRequestSchema.safeParse(body);

    if (!result.success) {
      return c.json(
        { error: 'Invalid request', message: result.error.errors[0].message },
        400
      );
    }

    const { lastSyncTime, changes } = result.data;
    // Convert null to undefined for the sync function
    const syncResult = await fullSync(deviceId, changes, lastSyncTime ?? undefined);

    return c.json({
      success: syncResult.success,
      lastSyncTime: syncResult.lastSyncTime.toISOString(),
      pulledChanges: syncResult.pulledChanges,
      pushedCount: syncResult.pushedCount,
      errors: syncResult.errors,
    });
  } catch (error: any) {
    return c.json(
      { error: 'Sync failed', message: error.message },
      500
    );
  }
});
