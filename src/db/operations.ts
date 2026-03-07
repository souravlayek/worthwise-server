import { ObjectId } from 'mongodb';
import { getDb, getCollectionName, type SyncLogDocument } from '../types';

// Sync operation payload type
export interface SyncChange {
  entityType: string;
  entityId: string;
  operation: 'create' | 'update' | 'delete';
  payload: Record<string, any>;
  timestamp: number;
}

// Push changes to database
export async function pushChanges(
  deviceId: string,
  changes: SyncChange[]
): Promise<{ success: boolean; pushedCount: number; errors: string[] }> {
  const db = getDb();
  const errors: string[] = [];
  let pushedCount = 0;

  for (const change of changes) {
    try {
      const collectionName = getCollectionName(change.entityType);
      const collection = db.collection(collectionName);

      switch (change.operation) {
        case 'create':
          await collection.insertOne({
            _id: change.entityId,
            deviceId,
            ...change.payload,
            updatedAt: new Date(),
            createdAt: new Date(),
          });
          pushedCount++;
          break;

        case 'update':
          await collection.updateOne(
            { _id: change.entityId },
            {
              $set: {
                ...change.payload,
                deviceId,
                updatedAt: new Date(),
              },
            },
            { upsert: true }
          );
          pushedCount++;
          break;

        case 'delete':
          await collection.deleteOne({ _id: change.entityId });
          pushedCount++;
          break;
      }

      // Log successful operation
      await logSyncOperation({
        deviceId,
        operation: 'push',
        entityType: change.entityType,
        entityId: change.entityId,
        timestamp: new Date(),
        success: true,
        changesCount: 1,
      });
    } catch (error: any) {
      errors.push(`Failed to ${change.operation} ${change.entityType}/${change.entityId}: ${error.message}`);
      
      // Log failed operation
      await logSyncOperation({
        deviceId,
        operation: 'push',
        entityType: change.entityType,
        entityId: change.entityId,
        timestamp: new Date(),
        success: false,
        error: error.message,
      });
    }
  }

  // Update device last sync time
  await db.collection('devices').updateOne(
    { deviceId },
    { $set: { lastSyncTime: new Date(), updatedAt: new Date() } },
    { upsert: true }
  );

  return {
    success: errors.length === 0,
    pushedCount,
    errors,
  };
}

// Pull changes from database since a timestamp
export async function pullChanges(
  deviceId: string,
  since?: number
): Promise<{ lastSyncTime: Date; changes: SyncChange[] }> {
  const db = getDb();
  const sinceDate = since ? new Date(since) : new Date(0);
  const changes: SyncChange[] = [];

  // Get all collections to check for changes
  const entityTypes = ['transaction', 'account', 'category', 'budget', 'project', 'emi'];

  for (const entityType of entityTypes) {
    try {
      const collectionName = getCollectionName(entityType);
      const collection = db.collection(collectionName);

      // Find documents updated since the last sync
      const documents = await collection
        .find({
          updatedAt: { $gt: sinceDate },
          deviceId: { $ne: deviceId }, // Exclude changes from this device
        })
        .toArray();

      for (const doc of documents) {
        const { _id, deviceId: docDeviceId, createdAt, updatedAt, ...payload } = doc;
        
        changes.push({
          entityType,
          entityId: _id as string,
          operation: 'update', // Could be create or update, treat as update
          payload,
          timestamp: updatedAt.getTime(),
        });
      }
    } catch (error: any) {
      console.error(`Error pulling ${entityType}:`, error);
    }
  }

  // Get current server time as last sync time
  const lastSyncTime = new Date();

  return {
    lastSyncTime,
    changes,
  };
}

// Full sync operation (push and pull)
export async function fullSync(
  deviceId: string,
  changes: SyncChange[],
  lastSyncTime?: number
): Promise<{
  success: boolean;
  lastSyncTime: Date;
  pulledChanges: SyncChange[];
  pushedCount: number;
  errors: string[];
}> {
  // Push changes first
  const pushResult = await pushChanges(deviceId, changes);

  // Then pull changes from other devices
  const pullResult = await pullChanges(deviceId, lastSyncTime);

  // Log the full sync operation
  await logSyncOperation({
    deviceId,
    operation: 'full',
    timestamp: new Date(),
    success: pushResult.success,
    changesCount: pushResult.pushedCount + pullResult.changes.length,
    error: pushResult.errors.length > 0 ? pushResult.errors.join('; ') : undefined,
  });

  return {
    success: pushResult.success,
    lastSyncTime: pullResult.lastSyncTime,
    pulledChanges: pullResult.changes,
    pushedCount: pushResult.pushedCount,
    errors: pushResult.errors,
  };
}

// Log sync operation
export async function logSyncOperation(log: SyncLogDocument): Promise<void> {
  try {
    const db = getDb();
    await db.collection('sync_logs').insertOne(log);
  } catch (error) {
    console.error('Failed to log sync operation:', error);
  }
}

// Validate API key
export async function validateApiKey(
  apiKey: string
): Promise<{ valid: boolean; deviceId?: string; message?: string }> {
  const db = getDb();
  const bcrypt = await import('bcrypt');

  try {
    // Find device by API key hash
    const devices = await db.collection('devices').find({}).toArray();
    
    for (const device of devices) {
      const match = await bcrypt.compare(apiKey, device.apiKeyHash);
      if (match) {
        return {
          valid: true,
          deviceId: device.deviceId,
        };
      }
    }

    return {
      valid: false,
      message: 'Invalid API key',
    };
  } catch (error: any) {
    return {
      valid: false,
      message: error.message,
    };
  }
}

// Register new device with API key
export async function registerDevice(
  deviceId: string,
  apiKey: string,
  name?: string
): Promise<{ success: boolean; message?: string }> {
  const db = getDb();
  const bcrypt = await import('bcrypt');

  try {
    // Check if device already exists
    const existing = await db.collection('devices').findOne({ deviceId });
    if (existing) {
      return {
        success: false,
        message: 'Device already registered',
      };
    }

    // Hash the API key
    const apiKeyHash = await bcrypt.hash(apiKey, 10);

    // Insert new device
    await db.collection('devices').insertOne({
      _id: new ObjectId().toString(),
      deviceId,
      apiKeyHash,
      name,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    return {
      success: true,
    };
  } catch (error: any) {
    return {
      success: false,
      message: error.message,
    };
  }
}
