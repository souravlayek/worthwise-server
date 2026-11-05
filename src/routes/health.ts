import { Hono } from 'hono';
import { ENTITY_TYPES } from '../types';

export const healthRoutes = new Hono();

// GET /api/health - Server health check
healthRoutes.get('/health', (c) => {
  return c.json({
    status: 'ok',
    version: '1.1.0',
    entityTypes: ENTITY_TYPES,
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});
