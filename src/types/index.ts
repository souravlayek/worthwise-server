import { MongoClient, ObjectId, Db } from 'mongodb';

// MongoDB client instance
let client: MongoClient | null = null;
let db: Db | null = null;

// Collection names
export const COLLECTIONS = {
  TRANSACTIONS: 'transactions',
  ACCOUNTS: 'accounts',
  CATEGORIES: 'categories',
  BUDGETS: 'budgets',
  BUDGET_ITEMS: 'budget_items',
  PROJECTS: 'projects',
  EMIS: 'emis',
  PIGGY_BANKS: 'piggy_banks',
  SUBSCRIPTIONS: 'subscriptions',
  DEVICES: 'devices',
  SYNC_LOGS: 'sync_logs',
  DELETIONS: 'deletions',
} as const;

// Entity types the server can store. Clients read this from /health and only
// send the types listed, so a newer app keeps working against an older server.
export const ENTITY_TYPES = [
  'transaction',
  'account',
  'category',
  'budget',
  'budgetItem',
  'project',
  'emi',
  'piggyBank',
  'subscription',
] as const;

export type EntityType = (typeof ENTITY_TYPES)[number];

// Get collection name by entity type
export function getCollectionName(entityType: string): string {
  switch (entityType) {
    case 'transaction':
      return COLLECTIONS.TRANSACTIONS;
    case 'account':
      return COLLECTIONS.ACCOUNTS;
    case 'category':
      return COLLECTIONS.CATEGORIES;
    case 'budget':
      return COLLECTIONS.BUDGETS;
    case 'budgetItem':
      return COLLECTIONS.BUDGET_ITEMS;
    case 'project':
      return COLLECTIONS.PROJECTS;
    case 'emi':
      return COLLECTIONS.EMIS;
    case 'piggyBank':
      return COLLECTIONS.PIGGY_BANKS;
    case 'subscription':
      return COLLECTIONS.SUBSCRIPTIONS;
    default:
      throw new Error(`Unknown entity type: ${entityType}`);
  }
}

// Initialize MongoDB connection
export async function connectToDatabase(uri: string): Promise<void> {
  if (db) {
    return;
  }

  try {
    console.log("MONGO URI", uri)
    client = new MongoClient(uri);
    await client.connect();
    db = client.db(process.env.DATABASE_NAME);
    console.log('MongoDB connected successfully');
  } catch (error) {
    console.error('MongoDB connection error:', error);
    throw error;
  }
}

// Get database instance
export function getDb(): any {
  if (!db) {
    throw new Error('Database not initialized. Call connectToDatabase first.');
  }
  return db;
}

// Get MongoDB client
export function getClient(): MongoClient | null {
  return client;
}

// Close database connection
export async function closeDatabase(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    db = null;
  }
}

// Device document type
export interface DeviceDocument {
  _id: string;
  deviceId: string;
  accessCode: string;
  apiKeyHash: string;
  name?: string;
  lastSyncTime?: Date;
  createdAt: Date;
  updatedAt: Date;
}

// Remembers a deleted item so other devices can be told to remove it too.
export interface DeletionDocument {
  _id: string; // accessCode:entityType:entityId
  accessCode: string;
  deviceId: string;
  entityType: EntityType;
  entityId: string;
  deletedAt: number; // when the user deleted it, by their device's clock
  updatedAt: Date; // when the server heard about it
}

// Sync log document type
export interface SyncLogDocument {
  _id?: ObjectId;
  accessCode: string;
  operation: 'push' | 'pull' | 'full';
  entityType?: string;
  entityId?: string;
  timestamp: Date;
  success: boolean;
  error?: string;
  changesCount?: number;
}

// Sync change type
export interface SyncChange {
  deviceId: string;
  entityType: EntityType;
  entityId: string;
  operation: 'create' | 'update' | 'delete';
  payload: Record<string, any>;
  timestamp: number;
}

// Sync request/response types
export interface SyncRequest {
  deviceId: string;
  accessCode: string;
  lastSyncTime: number | null;
  changes: SyncChange[];
}

export interface SyncResponse {
  success: boolean;
  lastSyncTime: number;
  changes: SyncChange[];
  errors: string[];
}

// Extend Hono context types
declare module 'hono' {
  interface ContextVariableMap {
    accessCode: string;
    deviceId: string;
  }
}
