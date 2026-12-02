import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { healthRoutes } from './routes/health';
import { authRoutes } from './routes/auth';
import { syncRoutes } from './routes/sync';
import { mcpRoutes } from './routes/mcp';
import { connectToDatabase, closeDatabase } from './types';
import { rateLimitMiddleware } from './middleware/rate-limit';
import { detailedLogger } from './middleware/logger';
import { authMiddleware } from './middleware/auth';

// Create Hono app
const app = new Hono();

// Global middleware
app.use('*', detailedLogger);
app.use('*', cors());
app.use('*', secureHeaders());

// Environment variables
const PORT = parseInt(process.env.PORT || '3000', 10);
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/worthwise';
const RATE_LIMIT_MAX = parseInt(process.env.RATE_LIMIT_MAX || '100', 10);
const RATE_LIMIT_WINDOW = parseInt(process.env.RATE_LIMIT_WINDOW || '60000', 10);

// Connect to MongoDB on startup
async function initializeServer() {
  try {
    await connectToDatabase(MONGODB_URI);
    console.log('Server initialization complete');
    return true;
  } catch (error) {
    console.error('Failed to initialize server:', error);
    return false;
  }
}

// API routes
const api = new Hono();

// Health check (no rate limiting)
api.route('', healthRoutes);

// Auth routes (no rate limiting for registration/validation)
api.route('/auth', authRoutes);

// Sync routes (with rate limiting)
api.use('/sync/*', rateLimitMiddleware(RATE_LIMIT_MAX, RATE_LIMIT_WINDOW));
api.use('/sync/*', authMiddleware);
api.route('/sync', syncRoutes);

// MCP endpoint (same auth headers as sync)
api.use('/mcp', rateLimitMiddleware(RATE_LIMIT_MAX, RATE_LIMIT_WINDOW));
api.use('/mcp', authMiddleware);
api.route('/mcp', mcpRoutes);

// Mount API routes
app.route('/api', api);

// 404 handler
app.notFound((c) => {
  return c.json({ error: 'Not found', path: c.req.path }, 404);
});

// Error handler
app.onError((err, c) => {
  console.error('Unhandled error:', err);
  return c.json(
    { error: 'Internal server error', message: err.message },
    500
  );
});

// Start server
console.log(`Starting Worthwise Server v1.0.0...`);

const initialized = await initializeServer();
if (!initialized) {
  console.error('Server failed to start');
  process.exit(1);
}

console.log(`Server listening on port ${PORT}`);

// // Graceful shutdown
// process.on('SIGTERM', () => {
//   console.log('Shutting down...');
//   closeDatabase();
//   process.exit(0);
// });

// process.on('SIGINT', () => {
//   console.log('Shutting down...');
//   closeDatabase();
//   process.exit(0);
// });

export default {
  port: PORT,
  fetch: app.fetch,
};
