import { Hono } from 'hono';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import {
  listAccounts,
  listCategories,
  getTransactions,
  addTransaction,
  editTransaction,
} from '../db/transactions';

export const mcpRoutes = new Hono();

const transactionType = z.enum(['income', 'expense', 'transfer', 'emi']);

// Amounts come in as major units (100.50) and are stored as paise (10050)
const amount = z
  .number()
  .positive()
  .describe('Amount in major currency units, e.g. 100.50')
  .transform((value) => Math.round(value * 100));

const date = z
  .string()
  .describe('ISO 8601 date or date-time, e.g. 2026-12-02 or 2026-12-02T18:30:00+05:30')
  .transform((value, ctx) => {
    const ms = Date.parse(value);
    if (Number.isNaN(ms)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Invalid date: ${value}` });
      return z.NEVER;
    }
    return ms;
  });

function result(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}

function failure(error: any) {
  return { content: [{ type: 'text' as const, text: error.message }], isError: true };
}

// One server per request, scoped to the authenticated access code
function createServer(accessCode: string, deviceId: string) {
  const server = new McpServer({ name: 'worthwise', version: '1.0.0' });

  server.registerTool(
    'list_accounts',
    {
      description:
        'List accounts with their IDs and balances. Balances are in paise (divide by 100). Use the IDs for add_transaction.',
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        return result(await listAccounts(accessCode));
      } catch (error) {
        return failure(error);
      }
    }
  );

  server.registerTool(
    'list_categories',
    {
      description:
        "List categories with this month's budget (planned and spent, in paise). Use the names for the category field.",
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        return result(await listCategories(accessCode));
      } catch (error) {
        return failure(error);
      }
    }
  );

  server.registerTool(
    'get_transactions',
    {
      description:
        'Get transactions, newest first. Filter by id, date range, type, account or text in the purpose. Amounts are in paise (divide by 100).',
      inputSchema: {
        id: z.string().optional().describe('Return only this transaction'),
        from: date.optional().describe('Earliest transaction date (inclusive), ISO 8601'),
        to: date.optional().describe('Latest transaction date (inclusive), ISO 8601'),
        type: transactionType.optional(),
        accountId: z.string().optional().describe('Transactions paid from or into this account'),
        search: z.string().optional().describe('Case-insensitive text to match in the purpose'),
        category: z.string().optional().describe('Only transactions in this category'),
        limit: z.number().int().min(1).max(500).optional().describe('Default 50'),
      },
      annotations: { readOnlyHint: true },
    },
    async (filter) => {
      try {
        return result(await getTransactions(accessCode, filter));
      } catch (error) {
        return failure(error);
      }
    }
  );

  server.registerTool(
    'add_transaction',
    {
      description:
        "Add a transaction and update account balances (and the category's budget). transfer and emi need toAccountId. Changes reach the app on its next sync.",
      inputSchema: {
        type: transactionType,
        amount,
        purpose: z.string().min(1).describe('What the transaction was for'),
        accountId: z.string().describe('Account the money comes from (or goes into, for income)'),
        toAccountId: z.string().optional().describe('Destination account for transfer or emi'),
        date: date.optional().describe('Defaults to now'),
        category: z
          .string()
          .optional()
          .describe("Expenses only: a category name from list_categories. It must have a budget in the transaction's month"),
      },
    },
    async (input) => {
      try {
        return result(await addTransaction(accessCode, deviceId, input));
      } catch (error) {
        return failure(error);
      }
    }
  );

  server.registerTool(
    'edit_transaction',
    {
      description:
        'Edit a transaction. Only the fields given change; account balances are corrected for the difference. Amount and account cannot change on split transactions.',
      inputSchema: {
        id: z.string().describe('Transaction ID'),
        type: transactionType.optional(),
        amount: amount.optional(),
        purpose: z.string().min(1).optional(),
        accountId: z.string().optional(),
        toAccountId: z.string().optional(),
        date: date.optional(),
        category: z
          .string()
          .optional()
          .describe('Expenses only: a category name from list_categories, or "" to remove it'),
      },
      annotations: { idempotentHint: true },
    },
    async ({ id, ...edit }) => {
      try {
        return result(await editTransaction(accessCode, deviceId, id, edit));
      } catch (error) {
        return failure(error);
      }
    }
  );

  return server;
}

// Streamable HTTP, stateless: auth headers are checked on every request
mcpRoutes.all('/', async (c) => {
  const server = createServer(c.get('accessCode'), c.get('deviceId'));
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(c.req.raw);
});
