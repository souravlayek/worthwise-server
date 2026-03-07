# Worthwise Server

Backend server for Worthwise cloud synchronization using Bun, Hono, and MongoDB.

## Prerequisites

- [Bun](https://bun.sh/) (v1.0.0 or later)
- MongoDB (v6.0 or later)

## Installation

1. Install dependencies:
```bash
bun install
```

2. Create environment file:
```bash
cp .env.example .env
```

3. Edit `.env` and configure:
- `MONGODB_URI`: Your MongoDB connection string
- `API_KEY_SECRET`: A secure random string for API key hashing
- `PORT`: Server port (default: 3000)

## Development

Run in development mode with hot reload:
```bash
bun run dev
```

## Production

Run in production mode:
```bash
bun run start
```

## API Endpoints

### Health Check
```
GET /api/health
```
Response:
```json
{
  "status": "ok",
  "version": "1.0.0",
  "timestamp": "2024-03-07T10:00:00.000Z",
  "uptime": 123.45
}
```

### Authentication

#### Validate API Key
```
POST /api/auth/validate
Content-Type: application/json

{
  "apiKey": "your-api-key"
}
```

#### Register Device
```
POST /api/auth/register
Content-Type: application/json

{
  "deviceId": "unique-device-id",
  "apiKey": "your-secure-api-key",
  "name": "My Phone"
}
```

### Sync Operations

#### Push Changes
```
POST /api/sync/push
X-API-Key: your-api-key
Content-Type: application/json

{
  "deviceId": "device-id",
  "changes": [
    {
      "entityType": "transaction",
      "entityId": "txn_123",
      "operation": "create",
      "payload": { "amount": 1000, "purpose": "Lunch" },
      "timestamp": 1709856000000
    }
  ]
}
```

#### Pull Changes
```
GET /api/sync/pull?deviceId=device-id&since=1709856000000
X-API-Key: your-api-key
```

#### Full Sync
```
POST /api/sync/full
X-API-Key: your-api-key
Content-Type: application/json

{
  "deviceId": "device-id",
  "lastSyncTime": 1709856000000,
  "changes": [...]
}
```

## Rate Limiting

- Default: 100 requests per minute per device
- Configured via `RATE_LIMIT_MAX` and `RATE_LIMIT_WINDOW` environment variables
- Rate limit headers included in responses:
  - `X-RateLimit-Limit`: Maximum requests allowed
  - `X-RateLimit-Remaining`: Requests remaining
  - `X-RateLimit-Reset`: Unix timestamp when limit resets

## Security

- API key authentication required for all sync operations
- API keys are hashed with bcrypt before storage
- CORS enabled for cross-origin requests
- Secure headers added to all responses

## Database Collections

The server creates and uses the following MongoDB collections:

- `transactions` - Transaction records
- `accounts` - Account records
- `categories` - Category records
- `budgets` - Budget records
- `budget_items` - Budget item records
- `projects` - Project records
- `emis` - EMI records
- `devices` - Registered devices with API keys
- `sync_logs` - Audit log of sync operations

## Deployment

### Docker (Optional)

Create a `Dockerfile`:
```dockerfile
FROM oven/bun:1
WORKDIR /app
COPY package.json bun.lockb ./
RUN bun install --frozen-lockfile
COPY . .
EXPOSE 3000
CMD ["bun", "run", "start"]
```

### Environment Variables for Production

```bash
NODE_ENV=production
PORT=3000
MONGODB_URI=mongodb+srv://user:pass@cluster.mongodb.net/worthwise
API_KEY_SECRET=<generate-secure-random-string>
RATE_LIMIT_MAX=100
RATE_LIMIT_WINDOW=60000
```

## Troubleshooting

### MongoDB Connection Failed
- Check MongoDB is running and accessible
- Verify `MONGODB_URI` in `.env`
- Check network connectivity and firewall rules

### API Key Validation Fails
- Ensure API key was properly registered
- Check API key is at least 8 characters
- Verify `X-API-Key` header is included in requests

### Rate Limit Exceeded
- Wait for the reset time (see `X-RateLimit-Reset` header)
- Reduce request frequency
- Increase limits in `.env` if needed
