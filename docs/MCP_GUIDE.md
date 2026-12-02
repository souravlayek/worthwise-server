# Connecting an AI assistant to Worthwise (MCP)

Worthwise's sync server has a [Model Context Protocol](https://modelcontextprotocol.io) endpoint. Once connected, an AI assistant such as Claude can work with your synced data:

- *"What did I spend on shopping this month?"*
- *"Add shirt 300 from SBI under shopping."*
- *"Change yesterday's lunch to 280."*

Balances and budgets update the way the app updates them, and your phones receive the changes on their next sync.

There are two ways to connect:

- **[Quick setup with a prompt](#quick-setup-with-a-prompt).** Paste one prompt into an AI coding assistant (Claude Code, Cursor, VS Code Copilot agent…) and it does the setup for you.
- **[Manual setup](#manual-setup).** Follow the steps yourself for your client.

---

## Contents

- [Before you start](#before-you-start)
- [Quick setup with a prompt](#quick-setup-with-a-prompt)
- [Manual setup](#manual-setup)
  - [1. Check the server](#1-check-the-server)
  - [2. Register a device for the assistant](#2-register-a-device-for-the-assistant)
  - [3. Add the server to your client](#3-add-the-server-to-your-client)
  - [4. Check it works](#4-check-it-works)
- [Tools](#tools)
- [How writes behave](#how-writes-behave)
- [Reaching your server from elsewhere](#reaching-your-server-from-elsewhere)
- [Security](#security)
- [Troubleshooting](#troubleshooting)
- [Protocol reference](#protocol-reference)

---

## Before you start

You need:

| What | Where to find it | Example |
|---|---|---|
| **Server URL** | Where your worthwise-server runs. Same value as *Server URL* in the app's sync settings | `https://sync.example.com` or `http://localhost:3000` |
| **API key** | `API_KEY_SECRET` in the server's `.env`. Same value as *API key* in the app | `3f9c…` (long random string) |
| **Access code** | The code your phones sync with (Settings → Sync in the app) | `ABC12345` |
| **Device ID for the assistant** | You choose it. Use a new one per assistant, never a phone's ID | `claude-mcp` |

> **Why a separate device ID?** Sync skips a device's own writes when it pulls. If the assistant used your phone's device ID, that phone would never receive what the assistant added.

The MCP endpoint is `<server URL>/api/mcp`. Every request carries three headers:

```
X-API-Key: <API key>
X-Device-Id: <device ID for the assistant>
X-Access-Code: <access code>
```

> **Client rejects a header name?** The server accepts aliases on every endpoint, including `/api/auth/register`:
>
> | Header | Alias |
> |---|---|
> | `X-Device-Id` | `X-Tenant-Id` |
> | `X-Access-Code` | `X-Access-Token` |
>
> Send the same value under the alias. If both names are sent, the original wins.

---

## Quick setup with a prompt

Copy the prompt below into an AI coding assistant that can run shell commands and edit files, such as **Claude Code**, **Cursor** (agent mode) or **VS Code** (Copilot agent mode). It asks you for the three values, registers the device, adds the server to that client, and checks the connection.

````text
Connect this AI client to my Worthwise sync server's MCP endpoint.

1. Ask me for: (a) the server URL, (b) the API key, (c) the access code.
   Suggest "claude-mcp" as the device ID for this assistant unless I give another.
   Treat the API key as a secret: don't write it into any file that is committed to git,
   and don't echo it back in full.

2. Check the server is reachable:
     curl -s <SERVER_URL>/api/health
   It must return JSON with "status": "ok". If not, stop and tell me what failed.

3. Register the device ID (safe to repeat; "already registered" also counts as success):
     curl -s -X POST <SERVER_URL>/api/auth/register \
       -H "X-API-Key: <API_KEY>" -H "X-Device-Id: <DEVICE_ID>" \
       -H "Content-Type: application/json" -d '{"accessCode":"<ACCESS_CODE>"}'

4. Add an MCP server named "worthwise" to the client you are running in, with
   URL <SERVER_URL>/api/mcp, HTTP (streamable HTTP) transport, and these headers:
     X-API-Key: <API_KEY>
     X-Device-Id: <DEVICE_ID>
     X-Access-Code: <ACCESS_CODE>
   - Claude Code: claude mcp add --scope local --transport http worthwise <SERVER_URL>/api/mcp
       --header "X-API-Key: <API_KEY>" --header "X-Device-Id: <DEVICE_ID>"
       --header "X-Access-Code: <ACCESS_CODE>"
   - Cursor: add it to ~/.cursor/mcp.json under "mcpServers" with "url" and "headers".
   - VS Code: add it to the user mcp.json under "servers" with "type": "http", "url" and "headers".
   - Anything else: follow https://github.com/souravlayek/worthwise-server/blob/main/docs/MCP_GUIDE.md
   Prefer user-level or local config over a project file, so the key stays out of git.

5. Verify the connection with an MCP "initialize" request:
     curl -s -o /dev/null -w "%{http_code}\n" <SERVER_URL>/api/mcp \
       -H "X-API-Key: <API_KEY>" -H "X-Device-Id: <DEVICE_ID>" -H "X-Access-Code: <ACCESS_CODE>" \
       -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
       -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"setup","version":"1"}}}'
   200 means it works. 401 means a header is wrong; read the response body and tell me which.

6. Tell me how to reload MCP servers in this client (e.g. /mcp in Claude Code, or restart),
   then, once reloaded, call list_accounts and show me my accounts to confirm.
````

> If your copy of worthwise-server lives somewhere else, change the guide link in step 4.

---

## Manual setup

The examples below use these placeholders. Replace them with your values:

```
SERVER_URL=https://sync.example.com
API_KEY=your-api-key
ACCESS_CODE=ABC12345
DEVICE_ID=claude-mcp
```

### 1. Check the server

```bash
curl -s $SERVER_URL/api/health
```

Expect `{"status":"ok", ...}`. If this fails, fix the server or the URL before going on.

### 2. Register a device for the assistant

```bash
curl -s -X POST $SERVER_URL/api/auth/register \
  -H "X-API-Key: $API_KEY" \
  -H "X-Device-Id: $DEVICE_ID" \
  -H "Content-Type: application/json" \
  -d "{\"accessCode\":\"$ACCESS_CODE\"}"
```

Expect `{"success":true, ...}`. `Device already registered with this access code` is fine too.

You need to do this once per access code. Do it again if the server's database is reset.

### 3. Add the server to your client

#### Claude Code

```bash
claude mcp add --scope local --transport http worthwise $SERVER_URL/api/mcp \
  --header "X-API-Key: $API_KEY" \
  --header "X-Device-Id: $DEVICE_ID" \
  --header "X-Access-Code: $ACCESS_CODE"
```

- `--scope local` keeps the config (and the key) private to you in the current project. Use `--scope user` to have it in every project.
- Check it: `claude mcp get worthwise` should say `✔ Connected`.
- In a session that was already open, run `/mcp` to load the tools.
- Remove it: `claude mcp remove worthwise -s local`.

#### Cursor

Edit `~/.cursor/mcp.json` (all projects) or `.cursor/mcp.json` (one project):

```json
{
  "mcpServers": {
    "worthwise": {
      "url": "https://sync.example.com/api/mcp",
      "headers": {
        "X-API-Key": "${env:WORTHWISE_API_KEY}",
        "X-Device-Id": "cursor-mcp",
        "X-Access-Code": "ABC12345"
      }
    }
  }
}
```

`${env:WORTHWISE_API_KEY}` reads the key from an environment variable, so the file can be shared without the secret. You can also paste the key in directly if the file is only on your machine. Then enable the server under Cursor Settings → MCP.

#### VS Code (GitHub Copilot)

Run **MCP: Open User Configuration** (or create `.vscode/mcp.json` for one workspace):

```json
{
  "inputs": [
    {
      "type": "promptString",
      "id": "worthwise-api-key",
      "description": "Worthwise API key",
      "password": true
    }
  ],
  "servers": {
    "worthwise": {
      "type": "http",
      "url": "https://sync.example.com/api/mcp",
      "headers": {
        "X-API-Key": "${input:worthwise-api-key}",
        "X-Device-Id": "vscode-mcp",
        "X-Access-Code": "ABC12345"
      }
    }
  }
}
```

VS Code asks for the key the first time and stores it securely. Note the wrapper key is `servers` (not `mcpServers`), and `"type": "http"` is required.

#### Claude Desktop

Claude Desktop's config file only starts local programs, so connect through the [`mcp-remote`](https://github.com/geelen/mcp-remote) bridge (needs Node.js). Edit `claude_desktop_config.json`:

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "worthwise": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://sync.example.com/api/mcp",
        "--header",
        "X-API-Key:${WORTHWISE_API_KEY}",
        "--header",
        "X-Device-Id:claude-desktop",
        "--header",
        "X-Access-Code:ABC12345"
      ],
      "env": {
        "WORTHWISE_API_KEY": "your-api-key"
      }
    }
  }
}
```

- Write the headers with no space after the colon (`X-API-Key:${...}`). Claude Desktop on Windows splits arguments at spaces.
- For an `http://` server that isn't `localhost`, add `"--allow-http"` after the URL.
- Restart Claude Desktop. If it doesn't connect, check the logs in `~/Library/Logs/Claude/` (macOS).

#### Any other MCP client

Use these settings:

| Setting | Value |
|---|---|
| Transport | Streamable HTTP (sometimes called "HTTP"; not SSE, not stdio) |
| URL | `<server URL>/api/mcp` |
| Headers | `X-API-Key`, `X-Device-Id` (or `X-Tenant-Id`), `X-Access-Code` (or `X-Access-Token`) |
| Auth | None beyond the headers (no OAuth) |

If the client can't send custom headers, use `mcp-remote` as shown for Claude Desktop.

### 4. Check it works

Ask the assistant: *"List my Worthwise accounts."* It should call `list_accounts` and show your accounts with balances.

To test without any client:

```bash
curl -s $SERVER_URL/api/mcp \
  -H "X-API-Key: $API_KEY" -H "X-Device-Id: $DEVICE_ID" -H "X-Access-Code: $ACCESS_CODE" \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_accounts","arguments":{}}}'
```

---

## Tools

| Tool | What it does | Main inputs |
|---|---|---|
| `list_accounts` | Accounts with IDs and balances | — |
| `list_categories` | Categories with this month's budget (planned and spent) | — |
| `get_transactions` | Transactions, newest first | `id`, `from`, `to` (ISO dates), `type`, `accountId`, `category`, `search`, `limit` (default 50, max 500) |
| `add_transaction` | Adds a transaction | `type` (`expense`, `income`, `transfer`, `emi`), `amount`, `purpose`, `accountId`; `toAccountId` for transfer/EMI; optional `date`, `category` |
| `edit_transaction` | Changes only the fields given | `id`, plus any of the add fields; `category: ""` removes the category |

Amounts are sent in normal currency units (`250.50`) and returned in paise (`25050`), the app's storage format. Dates accept `2026-12-02` or a full ISO date-time.

## How writes behave

- **Balances.** The paying account goes down (up for income). For transfers and EMIs the receiving account goes up, including the invested amount for investment accounts.
- **Categories.** A category links an expense to that category's budget item for the transaction's month and adds to its spent amount, as the app's form does. If the category has no budget that month, the call fails with a message saying so.
- **All or nothing.** Validation errors (unknown account, unknown category, missing destination account…) are caught before anything is written.
- **Sync.** Your phones pull the new or changed transaction, balances and budget on their next sync.
- **Not supported yet:** deleting transactions; splitting across accounts; linking projects, goals or EMI records. Edits can't change the amount or account of a split transaction.

---

## Reaching your server from elsewhere

- `http://localhost:3000` only works for clients running on the same computer as the server.
- On your home network, use the computer's LAN address, e.g. `http://192.168.1.5:3000`. `mcp-remote` needs `--allow-http` for this.
- From anywhere else, put the server behind HTTPS: a reverse proxy (Caddy, nginx) with a domain, or a tunnel (Cloudflare Tunnel, Tailscale). Avoid exposing plain HTTP to the internet, because the headers carry your API key.

## Security

- **The headers are the keys to your money data.** Anyone with the server URL, API key and access code can read your transactions and add or change them.
- **The API key is shared** by every device that syncs with the server. Give each assistant its own device ID so its changes are traceable in the server logs (`deviceId` on each document).
- **Keep secrets out of git.** Use Claude Code's `local` scope, Cursor's `${env:...}`, VS Code's `inputs`, or an `env` block. Don't commit an `mcp.json` that contains the key.
- **Review what the assistant writes.** Assistants can misread a request. Writes appear on your phone after the next sync, where you can edit or delete them.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Client says `X-Device-Id` or `X-Access-Code` is not a valid header | Some clients block those header names | Use `X-Tenant-Id` or `X-Access-Token` with the same value |
| `401` with `Device not found for this access code` | The assistant's device ID isn't registered for this access code (or the database was reset) | Run [step 2](#2-register-a-device-for-the-assistant) again |
| `401` with `Missing/Invalid API key` | Wrong or missing `X-API-Key` | Copy `API_KEY_SECRET` from the server's `.env` exactly |
| `401` with `Missing access code` / `Missing device ID` | A header is missing | Check all three headers are set |
| Client says *Dynamic Client Registration rejected* or tries to open a browser to sign in | The server answered 401 (or couldn't be reached), so the client fell back to OAuth, which this server doesn't use | Fix the 401 cause above, or start the server, then reconnect |
| Connection refused / timeout | Server not running, wrong port, or not reachable from the client's machine | `curl $SERVER_URL/api/health` from the same machine as the client |
| Tools don't appear | The client loaded its MCP list before the server was added | Claude Code: `/mcp`. Others: restart the client |
| `429 Rate limit exceeded` | More than `RATE_LIMIT_MAX` requests per window | Wait, or raise the limit in `.env` |
| *"X has no budget for 2026-11"* | Category isn't in that month's budget | Add it to the month's budget in the app, or leave the category out |
| Transaction lands in the wrong month's budget | Server time zone differs from yours | Set `TZ` (e.g. `TZ=Asia/Kolkata`) for the server, especially in Docker |
| The phone doesn't show the change | The assistant used that phone's device ID, or the phone hasn't synced | Use a separate device ID; pull to sync on the phone |

## Protocol reference

- **Endpoint:** `POST <server URL>/api/mcp`
- **Transport:** Streamable HTTP, stateless (no session ID). Responses are plain JSON (`enableJsonResponse`), so clients must send `Accept: application/json, text/event-stream`.
- **Auth:** the three headers on every request, checked by the same middleware as `/api/sync`. No OAuth.
- **Rate limit:** shared with sync (`RATE_LIMIT_MAX` per `RATE_LIMIT_WINDOW` ms).
- **Code:** `src/routes/mcp.ts` (tools) and `src/db/transactions.ts` (data operations).
