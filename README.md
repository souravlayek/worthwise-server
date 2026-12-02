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
| `TZ` | Time zone for budget months (MCP) | system |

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

## MCP Endpoint (AI assistant access)

`/api/mcp` is a [Model Context Protocol](https://modelcontextprotocol.io) server, so an AI assistant such as Claude can read and change your synced data. It speaks Streamable HTTP and is stateless: the auth headers are checked on every request.

> 📘 **[MCP setup guide](docs/MCP_GUIDE.md)**: a copy-paste prompt that lets an AI coding assistant connect itself, plus manual steps for Claude Code, Cursor, VS Code, Claude Desktop and other clients, and troubleshooting.

### Tools

| Tool | Description |
|------|-------------|
| `list_accounts` | Accounts with IDs and balances |
| `list_categories` | Categories with this month's budget (planned and spent) |
| `get_transactions` | Newest first; filter by id, date range, type, account, category, purpose text |
| `add_transaction` | Adds an income, expense, transfer or EMI and updates account balances. An expense can take a `category` |
| `edit_transaction` | Changes only the given fields; balances and budgets are corrected for the difference. `category: ""` removes the category |

Writes behave like the app's own add form:

- **Balances:** the paying account goes down (up for income); for transfers and EMIs the receiving account goes up, including `investedAmount` for investment accounts.
- **Categories:** a category links the expense to that category's budget item for the transaction's month and adds to its spent amount. If the category has no budget that month, the call fails with a message saying so, and nothing is written.
- **Sync:** documents keep the app's sync shape, so phones pull the transaction, the new balances and the budget on their next sync.

Not supported yet: deleting transactions, splitting across accounts, and linking projects, goals or EMI records. Edits can't change the amount or account of a split transaction.

### Setup

**Fastest:** paste the [setup prompt](docs/MCP_GUIDE.md#quick-setup-with-a-prompt) into Claude Code, Cursor or VS Code's agent mode. It asks for your server URL, API key and access code, then does the rest.

**Manual, Claude Code example.** First register a device ID for the assistant, so your phones pull its changes (sync skips a device's own writes). Then add the server:

```bash
curl -X POST https://your-server/api/auth/register \
  -H "X-API-Key: $API_KEY_SECRET" -H "X-Device-Id: claude-mcp" \
  -H "Content-Type: application/json" -d '{"accessCode":"YOURCODE"}'

claude mcp add --scope local --transport http worthwise https://your-server/api/mcp \
  --header "X-API-Key: $API_KEY_SECRET" \
  --header "X-Device-Id: claude-mcp" \
  --header "X-Access-Code: YOURCODE"
```

If your client won't send `X-Device-Id` or `X-Access-Code`, use `X-Tenant-Id` or `X-Access-Token` with the same value; the server treats each pair as the same header.

For other clients, see [manual setup](docs/MCP_GUIDE.md#manual-setup).

Then ask things like *"what did I spend on shopping this month?"* or *"add shirt 300 from SBI under shopping"*.

### Notes

- Amounts are given in major units (`100.50`) and stored as paise (`10050`).
- Budget months use the server's time zone. Set `TZ` to your users' zone (e.g. `TZ=Asia/Kolkata`), especially in Docker, which defaults to UTC.
- If the database is reset, register the device again (see Setup), otherwise calls fail with `Device not found for this access code`.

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
