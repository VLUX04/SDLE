/**
 * SyncService - Manages synchronization between local IndexedDB and cloud server.
 * Implements local-first pattern: local storage is primary, server provides backup and sync.
 */

import * as db from './db';
import { sseService } from './SSEService';
import { VectorClockOps } from '../crdt/VectorClock';
import { serverPool } from './ServerPool';
import { config } from '../config';
import type { StoredList, StoredItem, PendingOperation } from './db';

export interface ShoppingList extends StoredList {
  items: StoredItem[];
}

export type SyncStatus = 'synced' | 'syncing' | 'queue' | 'error';

type SyncStatusListener = (status: SyncStatus, pendingCount: number) => void;
type DataChangeListener = (event?: string, data?: any) => void | Promise<void>;

class SyncService {
  private isSyncing: boolean = false;
  private statusListeners: Set<SyncStatusListener> = new Set();
  private dataChangeListeners: Set<DataChangeListener> = new Set();
  private hasInitialSynced: boolean = false;

  constructor() {
    this.init();
  }

  private async init() {
    const nodeId = await db.getNodeId();
    console.log('🔄 SyncService initialized, nodeId:', nodeId);
    console.log('🌐 Server pool:', serverPool.getAllServers());
    
    sseService.connect();
    sseService.addListener((event, data) => this.handleSSEUpdate(event, data));
    this.syncWithServer();

    // Auto-retry pending queue when online so user doesn't need manual sync TODO
    setInterval(async () => {
      try {
        const isConnected = sseService.isConnected();
        const pending = await db.getPendingOperations();
        if (isConnected && pending.length > 0 && !this.isSyncing) {
          console.log(`⏳ Auto-sync retry: pending=${pending.length}`);
          await this.syncWithServer();
        }
      } catch (err) {
        // Ignore transient errors
      }
    }, 3000);
  }

  private async handleSSEUpdate(event: string, data?: any): Promise<void> {
    if (event === 'sse-connected') {
      console.log('✅ Connected to server, syncing...');
      this.syncWithServer();
      return;
    }
    
    if (event === 'sse-disconnected') {
      this.notifyStatusListeners();
      return;
    }
    
    try {
      await this.processSSEUpdate(event, data);
      await db.clearSyncedOperations();
      this.notifyStatusListeners();
      this.notifyDataChangeListeners(event, data);
    } catch (error) {
      console.error('Error processing SSE update:', error);
    }
  }

  /**
   * Process SSE updates and apply them to local storage
   */
  private async processSSEUpdate(event: string, data: any): Promise<void> {
    if (!data) return;

    switch (event) {
      case 'list-created': {
        const localList = await db.getList(data.id);
        if (!localList) {
          // Save new list if we don't have it (might have been loaded by another frontend)
          await db.saveList({
            id: data.id,
            name: data.name,
            createdAt: data.createdAt,
            lastUpdated: data.lastUpdated,
            vectorClock: data.vectorClock,
          });
          console.log(`📥 Received new list: ${data.name}`);
        } else {
          // Update existing list if we have it
          const comparison = VectorClockOps.compare(data.vectorClock, localList.vectorClock);
          if (comparison === 'after') {
            await db.saveList({
              id: data.id,
              name: data.name,
              createdAt: data.createdAt,
              lastUpdated: data.lastUpdated,
              vectorClock: data.vectorClock,
            });
            console.log(`📥 Updated list: ${data.name}`);
          } else if (comparison === 'concurrent') {
            const mergedClock = { ...localList.vectorClock };
            for (const [node, timestamp] of Object.entries(data.vectorClock)) {
              mergedClock[node] = Math.max(mergedClock[node] || 0, timestamp as number);
            }
            await db.saveList({
              id: data.id,
              name: data.name,
              createdAt: data.createdAt,
              lastUpdated: Math.max(data.lastUpdated, localList.lastUpdated),
              vectorClock: mergedClock,
            });
            console.log(`🔀 Merged concurrent update for list: ${data.name}`);
          }
        }
        break;
      }

      case 'list-deleted': {
        // Only delete if we have this list locally
        const localList = await db.getList(data.listId);
        if (localList) {
          await db.deleteList(data.listId);
          console.log(`📥 List deleted: ${data.listId}`);
        }
        break;
      }

      case 'item-added': {
        // Check if we have the list, if not try to load it
        let list = await db.getList(data.item.listId);
        if (!list) {
          try {
            // Try to load the list from server
            await this.loadListById(data.item.listId);
            console.log(`📥 Auto-loaded list ${data.item.listId} to process item update`);
          } catch (error) {
            console.log(`📭 Ignoring item for unknown list: ${data.item.listId}`);
            return;
          }
        }

        const localItem = await db.getItem(data.item.id);
        if (!localItem) {
          await db.saveItem({
            id: data.item.id,
            listId: data.item.listId,
            name: data.item.name,
            quantity: data.item.quantity,
            acquired: data.item.acquired,
            checked: data.item.checked,
            createdAt: data.item.createdAt,
            lastUpdated: data.item.lastUpdated,
            vectorClock: data.item.vectorClock,
          });
          console.log(`📥 Received new item: ${data.item.name}`);
        } else {
          const comparison = VectorClockOps.compare(data.item.vectorClock, localItem.vectorClock);
          if (comparison === 'after') {
            await db.saveItem({
              id: data.item.id,
              listId: data.item.listId,
              name: data.item.name,
              quantity: data.item.quantity,
              acquired: data.item.acquired,
              checked: data.item.checked,
              createdAt: data.item.createdAt,
              lastUpdated: data.item.lastUpdated,
              vectorClock: data.item.vectorClock,
            });
            console.log(`📥 Updated item: ${data.item.name}`);
          } else if (comparison === 'concurrent') {
            const mergedClock = { ...localItem.vectorClock };
            for (const [node, timestamp] of Object.entries(data.item.vectorClock)) {
              mergedClock[node] = Math.max(mergedClock[node] || 0, timestamp as number);
            }
            await db.saveItem({
              id: data.item.id,
              listId: data.item.listId,
              name: data.item.name,
              quantity: data.item.quantity,
              acquired: data.item.acquired,
              checked: data.item.checked,
              createdAt: data.item.createdAt,
              lastUpdated: Math.max(data.item.lastUpdated, localItem.lastUpdated),
              vectorClock: mergedClock,
            });
            console.log(`🔀 Merged concurrent update for item: ${data.item.name}`);
          }
        }
        break;
      }

      case 'item-removed': {
        // Only delete items for lists we have loaded
        const item = await db.getItem(data.itemId);
        if (item) {
          const list = await db.getList(item.listId);
          if (list) {
            await db.deleteItem(data.itemId);
            console.log(`📥 Item removed: ${data.itemId}`);
          }
        }
        break;
      }

      case 'item-toggled':
      case 'item-updated':
      case 'item-quantity-updated': {
        console.log(`📭 Received ${event}:`, data);
        // Get the listId from the update data
        const listId = data.listId;
        if (!listId) {
          console.log(`📭 Item update missing listId: ${data.id}`);
          break;
        }

        // Ensure we have the list loaded
        let list = await db.getList(listId);
        if (!list) {
          try {
            await this.loadListById(listId);
            console.log(`📥 Auto-loaded list ${listId} to process item update`);
          } catch (error) {
            console.log(`📭 Failed to load list ${listId} for item update`);
            break;
          }
        }

        // Now check for the item
        const localItem = await db.getItem(data.id);
        if (!localItem) {
          // Item doesn't exist locally, save it as new
          await db.saveItem(data);
          console.log(`📥 Received new item via ${event}: ${data.name || data.id}`);
          break;
        }
        
        const comparison = VectorClockOps.compare(data.vectorClock, localItem.vectorClock);
        if (comparison === 'after') {
          await db.saveItem({ ...localItem, ...data });
          console.log(`📥 Item ${event.replace('item-', '')}: ${data.id}`);
        } else if (comparison === 'concurrent') {
          const mergedClock = { ...localItem.vectorClock };
          for (const [node, timestamp] of Object.entries(data.vectorClock)) {
            mergedClock[node] = Math.max(mergedClock[node] || 0, timestamp as number);
          }
          await db.saveItem({ 
            ...localItem, 
            ...data,
            vectorClock: mergedClock,
            lastUpdated: Math.max(data.lastUpdated, localItem.lastUpdated)
          });
          console.log(`🔀 Merged concurrent ${event.replace('item-', '')}: ${data.id}`);
        }
        break;
      }
    }
  }

  getIsOnline(): boolean {
    return sseService.isConnected();
  }

  // ==================== STATUS LISTENERS ====================

  addStatusListener(listener: SyncStatusListener) {
    this.statusListeners.add(listener);
  }

  removeStatusListener(listener: SyncStatusListener) {
    this.statusListeners.delete(listener);
  }

  addDataChangeListener(listener: DataChangeListener) {
    this.dataChangeListeners.add(listener);
  }

  removeDataChangeListener(listener: DataChangeListener) {
    this.dataChangeListeners.delete(listener);
  }

  private notifyDataChangeListeners(event?: string, data?: any) {
    console.log(`🔄 Notifying ${this.dataChangeListeners.size} data change listeners`);
    this.dataChangeListeners.forEach(listener => {
      try {
        const result = listener(event, data);
        // If listener returns a Promise, handle error
        if (result instanceof Promise) {
          result.catch(error => console.error('Error in async data change listener:', error));
        }
      } catch (error) {
        console.error('Error in data change listener:', error);
      }
    });
  }

  private async notifyStatusListeners() {
    const pending = await db.getPendingOperations();
    
    const status: SyncStatus = this.isSyncing ? 'syncing' 
      : pending.length > 0 ? 'queue' 
      : 'synced';
    
    this.statusListeners.forEach(listener => listener(status, pending.length));
  }

  // ==================== LOCAL OPERATIONS (work offline) ====================

  async createList(name: string): Promise<ShoppingList> {
    const nodeId = await db.getNodeId();
    const now = Date.now();
    
    const list: StoredList = {
      id: crypto.randomUUID(),
      name,
      createdAt: now,
      lastUpdated: now,
      vectorClock: { [nodeId]: 1 },
    };

    await db.saveList(list);

    await db.addPendingOperation({
      type: 'CREATE_LIST',
      data: { ...list, items: [] },
      timestamp: now,
    });

    this.notifyStatusListeners();
    this.syncWithServer();
    return { ...list, items: [] };
  }

  async getList(listId: string): Promise<ShoppingList | null> {
    const list = await db.getList(listId);
    if (!list) return null;

    const items = await db.getItemsByList(listId);
    return { ...list, items };
  }

  /**
   * Fetches a list by ID from the server and saves it locally.
   * Enables users to access lists shared with them via ID.
   */
  async loadListById(listId: string): Promise<ShoppingList | null> {
    try {
      // Try to fetch from server using quorum read
      const response = await fetch(`${config.coordinator.url}/api/quorum/list/${listId}`);
      
      if (!response.ok) {
        if (response.status === 404) {
          throw new Error('List not found on server');
        }
        throw new Error(`Server error: ${response.status}`);
      }

      const data = await response.json();
      
      // Save list and items locally
      await db.saveList({
        id: data.id,
        name: data.name,
        createdAt: data.createdAt,
        lastUpdated: data.lastUpdated,
        vectorClock: data.vectorClock,
      });

      // Save all items
      for (const item of data.items) {
        await db.saveItem(item);
      }

      console.log(`📥 Loaded list from server: ${data.name} (${listId})`);
      
      // Return the loaded list
      return { ...data, items: data.items };
    } catch (error) {
      console.error('Error loading list from server:', error);
      
      // Fallback to local if server fails
      const localList = await this.getList(listId);
      if (localList) {
        console.log('Using local copy of list');
        return localList;
      }
      
      throw error;
    }
  }

  async getAllLists(): Promise<ShoppingList[]> {
    const lists = await db.getAllLists();
    const result: ShoppingList[] = [];

    for (const list of lists) {
      const items = await db.getItemsByList(list.id);
      result.push({ ...list, items });
    }

    result.sort((a, b) => b.createdAt - a.createdAt);
    return result;
  }

  async deleteList(listId: string): Promise<boolean> {
    const list = await db.getList(listId);
    if (!list) return false;

    await db.deleteList(listId);

    await db.addPendingOperation({
      type: 'DELETE_LIST',
      data: { listId },
      timestamp: Date.now(),
    });

    this.notifyStatusListeners();
    this.syncWithServer();
    return true;
  }

  async addItem(listId: string, itemData: { name: string; quantity?: number }): Promise<StoredItem | null> {
    const list = await db.getList(listId);
    if (!list) return null;

    const nodeId = await db.getNodeId();
    const now = Date.now();

    const item: StoredItem = {
      id: crypto.randomUUID(),
      listId,
      name: itemData.name,
      quantity: itemData.quantity || 1,
      acquired: 0,
      checked: false,
      createdAt: now,
      lastUpdated: now,
      vectorClock: { [nodeId]: 1 },
    };

   await db.saveItem(item);

    list.lastUpdated = now;
    list.vectorClock = { ...list.vectorClock };
    list.vectorClock[nodeId] = (list.vectorClock[nodeId] || 0) + 1;
    await db.saveList(list);

    await db.addPendingOperation({
      type: 'ADD_ITEM',
      data: item,
      timestamp: now,
    });

    this.notifyStatusListeners();
    this.syncWithServer();
    return item;
  }

  async toggleItem(itemId: string): Promise<StoredItem | null> {
    const item = await db.getItem(itemId);
    if (!item) return null;

    const nodeId = await db.getNodeId();
    const now = Date.now();

    item.checked = !item.checked;
    item.acquired = item.checked ? item.quantity : 0;
    item.lastUpdated = now;
    item.vectorClock = { ...item.vectorClock };
    item.vectorClock[nodeId] = (item.vectorClock[nodeId] || 0) + 1;

    await db.saveItem(item);

    await db.addPendingOperation({
      type: 'TOGGLE_CHECK',
      data: {
        id: itemId,
        listId: item.listId,
        checked: item.checked,
        acquired: item.acquired,
        vectorClock: item.vectorClock,
        lastUpdated: item.lastUpdated
      },
      timestamp: now,
    });

    this.notifyStatusListeners();
    this.syncWithServer();
    return item;
  }

  async updateQuantity(itemId: string, quantity: number, acquired: number, checked?: boolean): Promise<StoredItem | null> {
    const item = await db.getItem(itemId);
    if (!item) return null;

    const nodeId = await db.getNodeId();
    const now = Date.now();

    console.log('✏️ Local updateQuantity', { itemId, listId: item.listId, quantity, acquired, checked, before: { quantity: item.quantity, acquired: item.acquired, checked: item.checked } });

    item.quantity = quantity;
    item.acquired = acquired;

    item.checked = checked !== undefined ? checked : (acquired === quantity);
    item.lastUpdated = now;
    item.vectorClock = { ...item.vectorClock };
    item.vectorClock[nodeId] = (item.vectorClock[nodeId] || 0) + 1;

    await db.saveItem(item);

    await db.addPendingOperation({
      type: 'UPDATE_QUANTITY',
      data: {
        id: itemId,
        listId: item.listId,
        quantity,
        acquired,
        checked: item.checked,
        vectorClock: item.vectorClock,
        lastUpdated: item.lastUpdated
      },
      timestamp: now,
    });

    this.notifyStatusListeners();
    this.syncWithServer();
    return item;
  }

  async removeItem(itemId: string): Promise<boolean> {
    const item = await db.getItem(itemId);
    if (!item) return false;

    await db.deleteItem(itemId);

    await db.addPendingOperation({
      type: 'REMOVE_ITEM',
      data: { itemId, listId: item.listId },
      timestamp: Date.now(),
    });

    this.notifyStatusListeners();
    this.syncWithServer();
    return true;
  }

  // ==================== SERVER SYNC ====================

  async syncWithServer(): Promise<void> {
    if (this.isSyncing) return;

    this.isSyncing = true;
    this.notifyStatusListeners();

    try {
      // On first sync (or after reconnection), push local
      if (!this.hasInitialSynced) {
        await this.pushLocalLists(); 
        await this.pushPendingOperations();
        await this.pullFromServer(); 
        this.hasInitialSynced = true;
      } else {
        await this.pushPendingOperations();
      }
      await db.setLastSyncTime(Date.now());
    } catch (error: any) {
      console.log('⚠️ Sync paused - changes saved locally');
      this.hasInitialSynced = false;
    } finally {
      this.isSyncing = false;
      this.notifyStatusListeners();
    }
  }

  private async pushLocalLists(): Promise<void> {
    const localLists = await db.getAllLists();
    
    if (localLists.length === 0) {
      return;
    }

    console.log(`📤 Syncing ${localLists.length} list${localLists.length > 1 ? 's' : ''}...`);

    for (const list of localLists) {
      try {
        console.log(`📡 Creating list "${list.name}" via quorum write`);
        const createResponse = await fetch(`${config.coordinator.url}/api/quorum/write`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            key: list.id,
            update: {
              type: 'CREATE_LIST',
              list: {
                name: list.name, 
                id: list.id,
                vectorClock: list.vectorClock,
                createdAt: list.createdAt,
                lastUpdated: list.lastUpdated,
                items: []
              }
            }
          }),
        });
        
        // 200/201 = created, 409 = already exists
        if (createResponse.ok || createResponse.status === 409) {
          if (createResponse.ok) {
            console.log(`✅ Created list "${list.name}" on server`);
          }
          
          // Mark any pending CREATE_LIST operation for this list as synced
          const pending = await db.getPendingOperations();
          for (const op of pending) {
            if (op.type === 'CREATE_LIST' && op.data.id === list.id) {
              await db.markOperationSynced(op.id);
            }
          }
          
          // Sync items for this list
          const items = await db.getItemsByList(list.id);
          for (const item of items) {
            console.log(`📡 Creating item "${item.name}" via quorum write`);
            const itemResponse = await fetch(`${config.coordinator.url}/api/quorum/write`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ 
                key: item.id,
                update: {
                  type: 'ADD_ITEM',
                  item: {
                    name: item.name, 
                    quantity: item.quantity, 
                    id: item.id,
                    listId: list.id,
                    vectorClock: item.vectorClock,
                    createdAt: item.createdAt,
                    lastUpdated: item.lastUpdated,
                    acquired: item.acquired,
                    checked: item.checked
                  }
                }
              }),
            });
            // 200/201 = created, 409 = already exists (both are OK)
            if (itemResponse.ok) {
              console.log(`✅ Created item "${item.name}" on server`);
            }
            
            // Mark any pending ADD_ITEM operation for this item as synced
            for (const op of pending) {
              if (op.type === 'ADD_ITEM' && op.data.id === item.id) {
                await db.markOperationSynced(op.id);
              }
            }
          }
        } else if (createResponse.status >= 500) {
          throw new Error(`Server error: ${createResponse.status}`);
        }
      } catch (error) {
        throw error;
      }
    }
  }

  private async pushPendingOperations(): Promise<void> {
    const pending = await db.getPendingOperations();
    if (pending.length === 0) {
      return;
    }

    // Coalesce multiple ops for the same item/list to avoid replay storms on reconnect
    const compacted: PendingOperation[] = [];
    const lastByItem: Map<string, PendingOperation> = new Map();
    const lastByList: Map<string, PendingOperation> = new Map();

    for (const op of pending) {
      if (op.type === 'UPDATE_QUANTITY' || op.type === 'TOGGLE_CHECK') {
        const itemId = op.data?.id;
        if (!itemId) {
          compacted.push(op);
          continue;
        }
        const existing = lastByItem.get(itemId);
        // Keep the latest by timestamp
        if (!existing || existing.timestamp <= op.timestamp) {
          lastByItem.set(itemId, op);
        }
      } else if (op.type === 'ADD_ITEM' || op.type === 'REMOVE_ITEM') {
        // Items ops: removing should override prior updates
        const itemId = op.data?.id || op.data?.itemId;
        if (!itemId) {
          compacted.push(op);
          continue;
        }
        const existing = lastByItem.get(itemId);
        if (!existing || existing.timestamp <= op.timestamp || op.type === 'REMOVE_ITEM') {
          lastByItem.set(itemId, op);
        }
      } else if (op.type === 'CREATE_LIST' || op.type === 'DELETE_LIST') {
        const listId = op.data?.id || op.data?.listId;
        if (!listId) {
          compacted.push(op);
          continue;
        }
        const existing = lastByList.get(listId);
        if (!existing || existing.timestamp <= op.timestamp || op.type === 'DELETE_LIST') {
          lastByList.set(listId, op);
        }
      } else {
        compacted.push(op);
      }
    }

    // Merge maps into compacted array, preserving timestamp order
    compacted.push(...Array.from(lastByItem.values()));
    compacted.push(...Array.from(lastByList.values()));
    compacted.sort((a, b) => a.timestamp - b.timestamp);

    console.log(`📦 Pending ops: original=${pending.length}, compacted=${compacted.length}`);

    for (const operation of compacted) {
      try {
        const result = await this.sendOperationToServer(operation);
        
        // 404 on DELETE means already deleted, which is OK
        if (result.status === 404 && (operation.type === 'DELETE_LIST' || operation.type === 'REMOVE_ITEM')) {
          console.log(`✓ ${operation.type === 'DELETE_LIST' ? 'List' : 'Item'} already deleted on server`);
        }
        
        await db.markOperationSynced(operation.id);
      } catch (error: any) {
        throw error;
      }
    }
  }

  private async sendOperationToServer(operation: PendingOperation): Promise<{ status: number }> {
    const { type, data } = operation;

    switch (type) {
      case 'CREATE_LIST': {
        console.log(`📡 [${type}] "${data.name}" → quorum write`);
        const response = await fetch(`${config.coordinator.url}/api/quorum/write`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            key: data.id,
            update: {
              type: 'CREATE_LIST',
              list: data
            }
          }),
        });
        if (!response.ok && response.status !== 409) { // 409 = already exists, which is OK
          throw new Error(`Failed to create list: ${response.status}`);
        }
        return { status: response.status };
      }

      case 'DELETE_LIST': {
        console.log(`📡 [${type}] ${data.listId} → quorum write`);
        const response = await fetch(`${config.coordinator.url}/api/quorum/write`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            key: data.listId,
            update: {
              type: 'DELETE_LIST',
              listId: data.listId
            }
          })
        });
        if (!response.ok && response.status !== 404) {
          throw new Error(`Failed to delete list: ${response.status}`);
        }
        return { status: response.status };
      }

      case 'ADD_ITEM': {
        console.log(`📡 [${type}] "${data.name}" → quorum write`);
        const response = await fetch(`${config.coordinator.url}/api/quorum/write`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            key: data.listId,
            update: {
              type: 'ADD_ITEM',
              item: data
            }
          }),
        });
        if (!response.ok && response.status !== 409 && response.status !== 404) {
          throw new Error(`Failed to add item: ${response.status}`);
        }
        return { status: response.status };
      }

      case 'TOGGLE_CHECK': {
        console.log(`📡 [${type}] ${data.id} → quorum write`);
        const response = await fetch(`${config.coordinator.url}/api/quorum/write`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            key: data.listId,
            update: {
              type: 'TOGGLE_CHECK',
              item: data
            }
          })
        });
        if (!response.ok && response.status !== 404) {
          throw new Error(`Failed to toggle item: ${response.status}`);
        }
        return { status: response.status };
      }

      case 'UPDATE_QUANTITY': {
        console.log(`📡 [${type}] qty=${data.quantity} → quorum write`);
        console.log('📦 Sending UPDATE_QUANTITY payload:', {
          key: data.listId,
          update: { type: 'UPDATE_QUANTITY', item: data }
        });
        const response = await fetch(`${config.coordinator.url}/api/quorum/write`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            key: data.listId,
            update: {
              type: 'UPDATE_QUANTITY',
              item: data
            }
          }),
        });
        if (!response.ok && response.status !== 404) {
          throw new Error(`Failed to update quantity: ${response.status}`);
        }
        return { status: response.status };
      }

      case 'REMOVE_ITEM': {
        console.log(`📡 [${type}] ${data.itemId} → quorum write`);
        const response = await fetch(`${config.coordinator.url}/api/quorum/write`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            key: data.listId,
            update: {
              type: 'REMOVE_ITEM',
              itemId: data.itemId
            }
          })
        });
        if (!response.ok && response.status !== 404) {
          throw new Error(`Failed to remove item: ${response.status}`);
        }
        return { status: response.status };
      }
      
      default:
        return { status: 200 };
    }
  }

  /**
   * Pulls updates from server for lists the client already has locally.
   * Only syncs known lists to maintain privacy - clients don't fetch the entire server catalog.
   */
  private async pullFromServer(): Promise<void> {
    const localLists = await db.getAllLists();
    
    if (localLists.length === 0) {
      console.log('📭 No local lists to sync');
      return;
    }

    console.log(`📡 [PULL] Syncing ${localLists.length} list(s) from server via quorum read`);
    

    for (const localList of localLists) {
      try {
        const response = await fetch(`${config.coordinator.url}/api/quorum/list/${localList.id}`);
        if (!response.ok) {
          if (response.status === 404) {
            console.log(`⚠️ List ${localList.id} not found on server`);
          }
          continue;
        }

        const serverList: ShoppingList = await response.json();

        // Update local list if server version is newer
        if (serverList.lastUpdated > localList.lastUpdated) {
          await db.saveList({
            id: serverList.id,
            name: serverList.name,
            createdAt: serverList.createdAt,
            lastUpdated: serverList.lastUpdated,
            vectorClock: serverList.vectorClock,
          });

          // Update items
          for (const item of serverList.items || []) {
            const localItem = await db.getItem(item.id);
            if (!localItem || item.lastUpdated > localItem.lastUpdated) {
              await db.saveItem(item);
            }
          }
          
          console.log(`📥 Updated list: ${serverList.name}`);
        }
      } catch (error) {
        console.error(`Error pulling list ${localList.id}:`, error);
      }
    }
  }
}

export const syncService = new SyncService();
