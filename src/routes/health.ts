import { Hono } from 'hono';

export const healthRoutes = new Hono();

// GET /api/health - Server health check
healthRoutes.get('/health', (c) => {
  return c.json({
    status: 'ok',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});
