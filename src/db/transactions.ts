import { getDb, COLLECTIONS } from '../types';

// Transaction operations for direct (non-sync) clients such as the MCP endpoint.
// Documents keep the exact shape the app syncs (Transaction.toMap in Flutter),
// and account balances and budget actuals move the same way TransactionStore
// moves them, so phones pull all of it on their next sync.

export type TransactionType = 'income' | 'expense' | 'transfer' | 'emi';

export interface TransactionFilter {
  id?: string;
  from?: number;
  to?: number;
  type?: TransactionType;
  accountId?: string;
  search?: string;
  category?: string;
  limit?: number;
}

export interface NewTransaction {
  type: TransactionType;
  amount: number; // paise
  purpose: string;
  accountId: string;
  toAccountId?: string;
  date?: number;
  category?: string; // expenses only; links the month's budget item
}

// category: '' removes it
export type TransactionEdit = Partial<NewTransaction>;

// Strip server bookkeeping so callers see the app's payload shape
function toPayload(doc: any) {
  const { _id, deviceId, accessCode, createdAt, updatedAt, ...payload } = doc;
  return {
    ...payload,
    id: _id,
    createdAt: new Date(createdAt).getTime(),
    updatedAt: new Date(updatedAt).getTime(),
  };
}

async function getAccount(accessCode: string, accountId: string) {
  const account = await getDb()
    .collection(COLLECTIONS.ACCOUNTS)
    .findOne({ _id: accountId, accessCode });
  if (!account) {
    throw new Error(`Account not found: ${accountId}`);
  }
  return account;
}

// Account snapshot as embedded in a transaction (Account.toMap in Flutter)
function accountSnapshot(account: any) {
  return {
    id: account._id,
    name: account.name,
    openingBalance: account.openingBalance ?? 0,
    currentBalance: account.currentBalance ?? 0,
    investedAmount: account.investedAmount ?? 0,
    type: account.type,
    isActive: account.isActive ?? true,
    isVisibleForTransaction: account.isVisibleForTransaction ?? true,
    createdAt: new Date(account.createdAt).getTime(),
    updatedAt: new Date(account.updatedAt).getTime(),
  };
}

async function incrementAccount(
  accessCode: string,
  deviceId: string,
  accountId: string,
  inc: Record<string, number>
) {
  await getDb()
    .collection(COLLECTIONS.ACCOUNTS)
    .updateOne(
      { _id: accountId, accessCode },
      { $inc: inc, $set: { deviceId, updatedAt: new Date() } }
    );
}

// Mirrors TransactionStore._updateAccountBalances; sign -1 reverses it
async function applyBalances(
  accessCode: string,
  deviceId: string,
  txn: any,
  sign: 1 | -1
) {
  for (const split of txn.splits ?? []) {
    const fromId = split.fromAccount?.id;
    if (!fromId) continue;
    const delta = split.amount * sign;

    const fromDelta = txn.type === 'income' ? delta : -delta;
    await incrementAccount(accessCode, deviceId, fromId, { currentBalance: fromDelta });

    const toId = txn.toAccount?.id;
    if (!toId || (txn.type !== 'transfer' && txn.type !== 'emi')) continue;

    const toAccount = await getDb()
      .collection(COLLECTIONS.ACCOUNTS)
      .findOne({ _id: toId, accessCode });
    if (!toAccount) continue;

    const inc: Record<string, number> = { currentBalance: delta };
    if (txn.type === 'transfer' && toAccount.type === 'investment') {
      inc.investedAmount = delta;
    }
    await incrementAccount(accessCode, deviceId, toId, inc);
  }
}

function escapeRegex(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Budgets are keyed by month ("2026-12"). Uses the server's local time zone,
// so set TZ to the users' zone (e.g. Asia/Kolkata).
function monthKey(dateMs: number) {
  const d = new Date(dateMs);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

async function findCategory(accessCode: string, name: string) {
  const db = getDb();
  const category = await db.collection(COLLECTIONS.CATEGORIES).findOne({
    accessCode,
    name: { $regex: `^${escapeRegex(name.trim())}$`, $options: 'i' },
  });
  if (category) return category;

  const names = await db
    .collection(COLLECTIONS.CATEGORIES)
    .find({ accessCode })
    .map((c: any) => c.name)
    .toArray();
  throw new Error(`No category called "${name}". Categories: ${names.join(', ') || 'none'}`);
}

// A transaction's category is the budget item for that category in the
// transaction's month (BudgetItem.toMap snapshot), as in the app's form.
async function budgetItemSnapshot(accessCode: string, categoryId: string, categoryName: string, dateMs: number) {
  const db = getDb();
  const month = monthKey(dateMs);
  const budget = await db.collection(COLLECTIONS.BUDGETS).findOne({ accessCode, month });
  const item = budget
    ? await db.collection(COLLECTIONS.BUDGET_ITEMS).findOne({
        accessCode,
        budgetID: budget._id,
        'category.id': categoryId,
      })
    : null;
  if (!item) {
    throw new Error(
      `"${categoryName}" has no budget for ${month}, so it can't be tagged. Add it to that month's budget in the app, or leave the category out.`
    );
  }
  return {
    id: item._id,
    budgetID: item.budgetID,
    category: item.category,
    plannedAmount: item.plannedAmount ?? 0,
    actualAmount: item.actualAmount ?? 0,
    createdAt: new Date(item.createdAt).getTime(),
    updatedAt: new Date(item.updatedAt).getTime(),
  };
}

async function resolveBudgetItem(accessCode: string, categoryName: string, dateMs: number) {
  const category = await findCategory(accessCode, categoryName);
  return budgetItemSnapshot(accessCode, category._id, category.name, dateMs);
}

// Mirrors TransactionStore._updateBudgetActuals; sign -1 reverses it
async function applyBudget(accessCode: string, deviceId: string, txn: any, sign: 1 | -1) {
  if (txn.type !== 'expense' || !txn.budgetItem?.id) return;
  await getDb()
    .collection(COLLECTIONS.BUDGET_ITEMS)
    .updateOne(
      { _id: txn.budgetItem.id, accessCode },
      { $inc: { actualAmount: txn.amount * sign }, $set: { deviceId, updatedAt: new Date() } }
    );
}

function validateCategory(type: TransactionType, category?: string) {
  if (category && type !== 'expense') {
    throw new Error('Categories apply to expenses only');
  }
}

function validateAccounts(type: TransactionType, accountId: string, toAccountId?: string) {
  const needsTo = type === 'transfer' || type === 'emi';
  if (needsTo && !toAccountId) {
    throw new Error(`toAccountId is required for ${type} transactions`);
  }
  if (needsTo && toAccountId === accountId) {
    throw new Error('accountId and toAccountId must be different');
  }
}

export async function listAccounts(accessCode: string) {
  const accounts = await getDb()
    .collection(COLLECTIONS.ACCOUNTS)
    .find({ accessCode })
    .sort({ name: 1 })
    .toArray();
  return accounts.map(toPayload);
}

// Categories with this month's budget, so a client knows valid names
export async function listCategories(accessCode: string) {
  const db = getDb();
  const categories = await db
    .collection(COLLECTIONS.CATEGORIES)
    .find({ accessCode })
    .sort({ name: 1 })
    .toArray();
  const month = monthKey(Date.now());
  const budget = await db.collection(COLLECTIONS.BUDGETS).findOne({ accessCode, month });
  const items = budget
    ? await db.collection(COLLECTIONS.BUDGET_ITEMS).find({ accessCode, budgetID: budget._id }).toArray()
    : [];

  return categories.map((c: any) => {
    const item = items.find((i: any) => i.category?.id === c._id);
    return {
      id: c._id,
      name: c.name,
      icon: c.icon,
      budget: item
        ? { month, plannedAmount: item.plannedAmount ?? 0, actualAmount: item.actualAmount ?? 0 }
        : null,
    };
  });
}

export async function getTransactions(accessCode: string, filter: TransactionFilter) {
  const query: any = { accessCode };
  if (filter.id) query._id = filter.id;
  if (filter.type) query.type = filter.type;
  if (filter.from !== undefined || filter.to !== undefined) {
    query.date = {};
    if (filter.from !== undefined) query.date.$gte = filter.from;
    if (filter.to !== undefined) query.date.$lte = filter.to;
  }
  if (filter.accountId) {
    query.$or = [
      { 'splits.fromAccount.id': filter.accountId },
      { 'toAccount.id': filter.accountId },
    ];
  }
  if (filter.category) {
    query['budgetItem.category.name'] = {
      $regex: `^${escapeRegex(filter.category.trim())}$`,
      $options: 'i',
    };
  }
  if (filter.search) {
    query.purpose = { $regex: escapeRegex(filter.search), $options: 'i' };
  }

  const docs = await getDb()
    .collection(COLLECTIONS.TRANSACTIONS)
    .find(query)
    .sort({ date: -1 })
    .limit(filter.limit ?? 50)
    .toArray();
  return docs.map(toPayload);
}

export async function addTransaction(
  accessCode: string,
  deviceId: string,
  input: NewTransaction
) {
  validateAccounts(input.type, input.accountId, input.toAccountId);
  validateCategory(input.type, input.category);
  const date = input.date ?? Date.now();
  const budgetItem = input.category
    ? await resolveBudgetItem(accessCode, input.category, date)
    : null;
  const fromAccount = await getAccount(accessCode, input.accountId);
  const toAccount = input.toAccountId
    ? await getAccount(accessCode, input.toAccountId)
    : null;

  const id = crypto.randomUUID();
  const now = new Date();
  const doc: any = {
    _id: id,
    deviceId,
    accessCode,
    id,
    date,
    purpose: input.purpose,
    amount: input.amount,
    type: input.type,
    splits: [
      {
        id: crypto.randomUUID(),
        transactionID: id,
        fromAccount: accountSnapshot(fromAccount),
        amount: input.amount,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
  if (toAccount) doc.toAccount = accountSnapshot(toAccount);
  if (budgetItem) doc.budgetItem = budgetItem;

  await getDb().collection(COLLECTIONS.TRANSACTIONS).insertOne(doc);
  await applyBalances(accessCode, deviceId, doc, 1);
  await applyBudget(accessCode, deviceId, doc, 1);
  return toPayload(doc);
}

export async function editTransaction(
  accessCode: string,
  deviceId: string,
  id: string,
  edit: TransactionEdit
) {
  const collection = getDb().collection(COLLECTIONS.TRANSACTIONS);
  const existing = await collection.findOne({ _id: id, accessCode });
  if (!existing) {
    throw new Error(`Transaction not found: ${id}`);
  }

  const splits = existing.splits ?? [];
  const changesSplits = edit.amount !== undefined || edit.accountId !== undefined;
  if (changesSplits && splits.length > 1) {
    throw new Error('Amount and account cannot be changed on a split transaction; edit it in the app');
  }

  const type: TransactionType = edit.type ?? existing.type;
  const accountId = edit.accountId ?? splits[0]?.fromAccount?.id;
  const toAccountId =
    edit.toAccountId ?? (type === 'transfer' || type === 'emi' ? existing.toAccount?.id : undefined);
  validateAccounts(type, accountId, toAccountId);

  const amount = edit.amount ?? existing.amount;
  const updated: any = {
    ...existing,
    type,
    amount,
    purpose: edit.purpose ?? existing.purpose,
    date: edit.date ?? existing.date,
    deviceId,
    updatedAt: new Date(),
  };

  if (changesSplits || splits.length === 0) {
    const fromAccount = await getAccount(accessCode, accountId);
    updated.splits = [
      {
        id: splits[0]?.id ?? crypto.randomUUID(),
        transactionID: id,
        fromAccount: accountSnapshot(fromAccount),
        amount,
      },
    ];
  }

  if (toAccountId) {
    updated.toAccount =
      toAccountId === existing.toAccount?.id
        ? existing.toAccount
        : accountSnapshot(await getAccount(accessCode, toAccountId));
  } else {
    delete updated.toAccount;
  }

  // Category: an explicit one wins; otherwise keep the current one, moved to
  // the new month's budget item if the date changed months.
  validateCategory(type, edit.category);
  if (type !== 'expense' || edit.category === '') {
    delete updated.budgetItem;
  } else if (edit.category) {
    updated.budgetItem = await resolveBudgetItem(accessCode, edit.category, updated.date);
  } else if (existing.budgetItem && monthKey(updated.date) !== monthKey(existing.date)) {
    const category = existing.budgetItem.category;
    updated.budgetItem = await budgetItemSnapshot(accessCode, category.id, category.name, updated.date);
  }

  await applyBalances(accessCode, deviceId, existing, -1);
  await applyBudget(accessCode, deviceId, existing, -1);
  await collection.replaceOne({ _id: id, accessCode }, updated);
  await applyBalances(accessCode, deviceId, updated, 1);
  await applyBudget(accessCode, deviceId, updated, 1);
  return toPayload(updated);
}
