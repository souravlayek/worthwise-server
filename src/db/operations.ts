import { ObjectId } from 'mongodb';
import {
  getDb,
  getCollectionName,
  COLLECTIONS,
  ENTITY_TYPES,
  type SyncLogDocument,
  type SyncChange,
  type DeletionDocument,
} from '../types';

// Push changes to database
export async function pushChanges(
  deviceId: string,
  accessCode: string,
  changes: SyncChange[]
): Promise<{ success: boolean; pushedCount: number; errors: string[] }> {
  const db = getDb();
  const errors: string[] = [];
  let pushedCount = 0;
  const deletions = db.collection(COLLECTIONS.DELETIONS);

  for (const change of changes) {
    try {
      const collectionName = getCollectionName(change.entityType);
      const collection = db.collection(collectionName);
      const deletionId = `${accessCode}:${change.entityType}:${change.entityId}`;

      if (change.operation !== 'delete') {
        const deletion = await deletions.findOne({ _id: deletionId });
        if (deletion && change.timestamp <= deletion.deletedAt) {
          // Another device deleted this after the edit was made. Keep it
          // deleted; the pull below tells this device to remove it.
          pushedCount++;
          continue;
        }
        if (deletion) await deletions.deleteOne({ _id: deletionId });
      }

      switch (change.operation) {
        case 'create':
          await collection.insertOne({
            _id: change.entityId,
            deviceId,
            accessCode,
            ...change.payload,
            updatedAt: new Date(),
            createdAt: new Date(),
          });
          pushedCount++;
          break;

        case 'update':
          await collection.updateOne(
            { _id: change.entityId,accessCode },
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
          // Any device on this access code may delete, not only the last editor.
          // The record goes first: if the delete then fails, a retry repeats both.
          await deletions.updateOne(
            { _id: deletionId },
            {
              $set: {
                accessCode,
                deviceId,
                entityType: change.entityType,
                entityId: change.entityId,
                deletedAt: change.timestamp,
                updatedAt: new Date(),
              },
            },
            { upsert: true }
          );
          await collection.deleteOne({ _id: change.entityId, accessCode });
          pushedCount++;
          break;
      }

      // Log successful operation
      await logSyncOperation({
        accessCode,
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
        accessCode,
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
    { deviceId, accessCode },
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
  accessCode: string,
  since?: number,
  excludeSelf: boolean = true
): Promise<{ lastSyncTime: Date; changes: SyncChange[] }> {
  const db = getDb();
  const sinceDate = since ? new Date(since) : new Date(0);
  const changes: SyncChange[] = [];

  // Get all collections to check for changes
  for (const entityType of ENTITY_TYPES) {
    try {
      const collectionName = getCollectionName(entityType);
      const collection = db.collection(collectionName);
      // Build query
      const query: any = {
        updatedAt: { $gt: sinceDate },
        accessCode: { $eq: accessCode },
      };

      // Optionally exclude changes from the same device
      if (excludeSelf) {
        query.deviceId = { $ne: deviceId };
      }

      // Find documents updated since the last sync
      const documents = await collection.find(query).toArray();

      for (const doc of documents) {
        const { _id, deviceId: docDeviceId, accessCode: docAccessCode, createdAt, updatedAt, ...payload } = doc;
        console.log(`CreatedAt: ${new Date(createdAt).toISOString()}, UpdatedAt: ${updatedAt}, Since: ${sinceDate.toISOString()}`);
        changes.push({
          deviceId: docDeviceId,
          entityType: entityType as SyncChange['entityType'],
          entityId: _id as string,
          operation: 'update',
          payload: {...payload, createdAt:new Date(createdAt).getTime(), updatedAt: updatedAt.getTime() },
          timestamp: updatedAt.getTime(),
        });
      }
    } catch (error: any) {
      console.error(`Error pulling ${entityType}:`, error);
    }
  }

  // Items other devices deleted since the last sync
  const deletionQuery: any = { accessCode, updatedAt: { $gt: sinceDate } };
  if (excludeSelf) {
    deletionQuery.deviceId = { $ne: deviceId };
  }
  const deleted: DeletionDocument[] = await db
    .collection(COLLECTIONS.DELETIONS)
    .find(deletionQuery)
    .toArray();
  for (const d of deleted) {
    changes.push({
      deviceId: d.deviceId,
      entityType: d.entityType,
      entityId: d.entityId,
      operation: 'delete',
      payload: {},
      timestamp: d.deletedAt,
    });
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
  accessCode: string,
  changes: SyncChange[],
  lastSyncTime?: number
): Promise<{
  success: boolean;
  lastSyncTime: Date;
  pulledChanges: SyncChange[];
  pushedCount: number;
  errors: string[];
}> {
  console.log(`Starting full sync for device ${deviceId} with access code ${accessCode}`);
  console.log(`Last sync time: ${lastSyncTime ? new Date(lastSyncTime).toISOString() : 'never'}`);
  // Snapshot server time BEFORE push so pulled changes don't include what we just wrote
  const pullSince = new Date(lastSyncTime ?? 0);

  // Push changes first
  const pushResult = await pushChanges(deviceId, accessCode, changes);

  // Pull only changes that existed before this push started
  const pullResult = await pullChanges(deviceId, accessCode, pullSince.getTime());
  console.log(`Pulled ${pullResult.changes.length} changes since ${pullSince.toISOString()}`);
  // Log the full sync operation
  await logSyncOperation({
    accessCode,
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
  apiKey: string,
  deviceId: string,
  accessCode: string
): Promise<{ valid: boolean; accessCode?: string; message?: string }> {
  const db = getDb();
  const bcrypt = await import('bcrypt');

  try {
    // Find device by API key, deviceId and access code
    const device = await db.collection('devices').findOne({
      deviceId,
      accessCode: accessCode.toUpperCase()
    });

    if (!device) {
      return {
        valid: false,
        message: 'Device not found for this access code',
      };
    }

    const match = await bcrypt.compare(apiKey, device.apiKeyHash);
    if (match) {
      return {
        valid: true,
        accessCode: device.accessCode,
      };
    }

    return {
      valid: false,
      message: 'Invalid API key for this device',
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
  accessCode: string,
  apiKey: string,
  name?: string
): Promise<{ success: boolean; message?: string }> {
  const db = getDb();
  const bcrypt = await import('bcrypt');

  try {
    // Check if device with this deviceId already exists
    const existing = await db.collection('devices').findOne({
      deviceId,
      accessCode: accessCode.toUpperCase()
    });
    console.log("EXISTING", existing)
    if (existing) {
      return {
        success: false,
        message: 'Device already registered with this access code',
      };
    }

    // Hash the API key
    const apiKeyHash = await bcrypt.hash(apiKey, 10);

    // Insert new device
    await db.collection('devices').insertOne({
      _id: new ObjectId().toString(),
      deviceId,
      accessCode: accessCode.toUpperCase(),
      apiKeyHash,
      name: name || 'Worthwise Mobile',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    console.log("DB Write Success")
    return {
      success: true,
    };
  } catch (error: any) {
    console.error("DB Write Error:", error)
    return {
      success: false,
      message: error.message,
    };
  }
}
