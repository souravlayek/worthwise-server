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


| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Server port | `3000` |
| `NODE_ENV` | Environment | `development` |
| `MONGODB_URI` | MongoDB connection string | `mongodb://localhost:27017/worthwise` |
| `DATABASE_NAME` | Database name | `worthwise` |
| `API_KEY_SECRET` | Master key for device auth | *(required)* |
| `RATE_LIMIT_MAX` | Max requests per window | `100` |
| `RATE_LIMIT_WINDOW` | Rate limit window (ms) | `60000` |
| `LOG_LEVEL` | Log level (`info`, `debug`) | `info` |

**Generate secure API key:**
```bash
openssl rand -hex 32
```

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

Use this [Postman Collection](./Worthwise%20API.postman_collection.json) for testing all endpoints.

## Deployment

### Docker Compose

Two configurations available:

#### Approach 1: External MongoDB

Use when you have existing MongoDB (local, Atlas, etc.):

```bash
# Configure your MongoDB URI in .env
echo "MONGODB_URI=mongodb+srv://user:pass@cluster.mongodb.net/worthwise" >> .env

# Start server
docker-compose -f docker-compose.yml up -d

# View logs
docker-compose -f docker-compose.yml logs -f
```

#### Approach 2: Full Stack (Server + MongoDB)

Self-contained deployment:

```bash
# Start both server and MongoDB
docker-compose -f docker-compose.full.yml up -d

# View logs
docker-compose -f docker-compose.full.yml logs -f

# Stop
docker-compose -f docker-compose.full.yml down
```

**Services:**
| Service | Port | Description |
|---------|------|-------------|
| worthwise-server | 3000 | API server |
| mongo | 27017 | MongoDB 7 with persistent volume |

### Manual Docker

```bash
# Build image
docker build -t worthwise-server .

# Run with external MongoDB
docker run -d \
  -p 3000:3000 \
  -e MONGODB_URI="mongodb://your-mongo-uri" \
  worthwise-server
```

### Environment Variables

```bash
# Server
NODE_ENV=production
PORT=3000

# MongoDB
MONGODB_URI=mongodb+srv://user:pass@cluster.mongodb.net/worthwise
DATABASE_NAME=worthwise

# Security (generate with: openssl rand -hex 32)
API_KEY_SECRET=<your-secure-random-string>

# Rate Limiting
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
