/**
 * Sync Service - Handles synchronization between local storage and server
 * Implements the "local-first" pattern where local is primary, server is backup
 */

import * as db from './db';
import { sseService } from './SSEService';
import type { StoredList, StoredItem, PendingOperation } from './db';

export interface ShoppingList extends StoredList {
  items: StoredItem[];
}

const API_BASE = '/api';

export type SyncStatus = 'synced' | 'syncing' | 'queue' | 'error';

type SyncStatusListener = (status: SyncStatus, pendingCount: number) => void;
type DataChangeListener = () => void;

class SyncService {
  private isSyncing: boolean = false;
  private statusListeners: Set<SyncStatusListener> = new Set();
  private dataChangeListeners: Set<DataChangeListener> = new Set();
  private nodeId: string | null = null;
  private hasInitialSynced: boolean = false; // Track if initial sync done

  constructor() {
    this.init();
  }

  private async init() {
    this.nodeId = await db.getNodeId();
    console.log('🔄 SyncService initialized, nodeId:', this.nodeId);
    
    // Connect to SSE for real-time updates
    sseService.connect();
    sseService.addListener((event, data) => this.handleSSEUpdate(event, data));
    
    // Initial sync on app load
    this.syncWithServer();
  }

  // ==================== SSE EVENT HANDLING ====================

  private async handleSSEUpdate(event: string, data?: any): Promise<void> {
    if (event === 'sse-connected') {
      // When SSE reconnects, trigger a full sync to push any pending ops
      console.log('✅ Connected to server, syncing...');
      this.syncWithServer();
      return;
    }
    
    if (event === 'sse-disconnected') {
      // When SSE disconnects, update UI status immediately
      this.notifyStatusListeners();
      return;
    }
    
    // Handle real-time updates from server via SSE
    try {
      await this.processSSEUpdate(event, data);
      // After processing SSE update, clear synced operations (server confirmed)
      await db.clearSyncedOperations();
      this.notifyStatusListeners();
      // Notify UI that data has changed
      this.notifyDataChangeListeners();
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
        // Server created a list - add to local storage if newer
        const localList = await db.getList(data.id);
        if (!localList || data.lastUpdated > localList.lastUpdated) {
          await db.saveList({
            id: data.id,
            name: data.name,
            createdAt: data.createdAt,
            lastUpdated: data.lastUpdated,
            vectorClock: data.vectorClock,
          });
          console.log(`📥 Received new list: ${data.name}`);
        }
        break;
      }

      case 'list-deleted': {
        // Server deleted a list - remove from local storage
        await db.deleteList(data.listId);
        console.log(`📥 List deleted: ${data.listId}`);
        break;
      }

      case 'item-added': {
        // Server added an item - add to local storage if newer
        const localItem = await db.getItem(data.item.id);
        if (!localItem || data.item.lastUpdated > localItem.lastUpdated) {
          await db.saveItem({
            id: data.item.id,
            listId: data.item.listId,
            name: data.item.name,
            description: data.item.description,
            category: data.item.category,
            quantity: data.item.quantity,
            acquired: data.item.acquired,
            checked: data.item.checked,
            notes: data.item.notes,
            createdAt: data.item.createdAt,
            lastUpdated: data.item.lastUpdated,
            vectorClock: data.item.vectorClock,
          });
          console.log(`📥 Received new item: ${data.item.name}`);
        }
        break;
      }

      case 'item-removed': {
        // Server removed an item - remove from local storage
        await db.deleteItem(data.itemId);
        console.log(`📥 Item removed: ${data.itemId}`);
        break;
      }

      case 'item-toggled': {
        // Server toggled an item - update local storage if newer
        const localItem = await db.getItem(data.id);
        if (!localItem || data.lastUpdated > localItem.lastUpdated) {
          await db.saveItem({
            ...localItem!,
            checked: data.checked,
            acquired: data.acquired,
            lastUpdated: data.lastUpdated,
            vectorClock: data.vectorClock,
          });
          console.log(`📥 Item toggled: ${data.id}`);
        }
        break;
      }

      case 'item-updated': {
        // Server updated an item - update local storage if newer
        const localItem = await db.getItem(data.id);
        if (!localItem || data.lastUpdated > localItem.lastUpdated) {
          await db.saveItem({
            ...localItem!,
            name: data.name,
            description: data.description,
            category: data.category,
            notes: data.notes,
            lastUpdated: data.lastUpdated,
            vectorClock: data.vectorClock,
          });
          console.log(`📥 Item updated: ${data.id}`);
        }
        break;
      }

      case 'item-quantity-updated': {
        // Server updated item quantity - update local storage if newer
        const localItem = await db.getItem(data.id);
        if (!localItem || data.lastUpdated > localItem.lastUpdated) {
          await db.saveItem({
            ...localItem!,
            quantity: data.quantity,
            acquired: data.acquired,
            lastUpdated: data.lastUpdated,
            vectorClock: data.vectorClock,
          });
          console.log(`📥 Item quantity updated: ${data.id}`);
        }
        break;
      }
    }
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

  private notifyDataChangeListeners() {
    this.dataChangeListeners.forEach(listener => {
      try {
        listener();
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

  // ==================== SYNC TRIGGER ====================

  /**
   * Trigger a sync with the server (e.g., from user action or manual button)
   */
  private triggerSync(): void {
    if (!this.isSyncing) {
      this.syncWithServer();
    }
  }

  /**
   * Force a full sync (e.g., from manual "Sync Now" button)
   */
  async forceFullSync(): Promise<void> {
    await this.syncWithServer();
  }

  getIsOnline(): boolean {
    return sseService.isConnected();
  }

  // ==================== LOCAL OPERATIONS (work offline) ====================

  /**
   * Create a new shopping list
   */
  async createList(name: string): Promise<ShoppingList> {
    const nodeId = await db.getNodeId();
    const now = Date.now();
    
    const list: StoredList = {
      id: crypto.randomUUID(),
      name,
      createdAt: now,
      lastUpdated: now,
      vectorClock: { [nodeId]: now },
    };

    // Save to local storage first
    await db.saveList(list);

    // Queue for sync with server
    await db.addPendingOperation({
      type: 'CREATE_LIST',
      data: { ...list, items: [] },
      timestamp: now,
    });

    this.notifyStatusListeners();
    this.triggerSync();
    return { ...list, items: [] };
  }

  /**
   * Get a list with its items
   */
  async getList(listId: string): Promise<ShoppingList | null> {
    const list = await db.getList(listId);
    if (!list) return null;

    const items = await db.getItemsByList(listId);
    return { ...list, items };
  }

  /**
   * Get all lists
   */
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

  /**
   * Delete a list
   */
  async deleteList(listId: string): Promise<boolean> {
    const list = await db.getList(listId);
    if (!list) return false;

    // Delete locally first
    await db.deleteList(listId);

    // Queue for sync with server
    await db.addPendingOperation({
      type: 'DELETE_LIST',
      data: { listId },
      timestamp: Date.now(),
    });

    this.notifyStatusListeners();
    this.triggerSync();
    return true;
  }

  /**
   * Add item to list
   */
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

    // Save locally first
    await db.saveItem(item);

    // Update list timestamp
    list.lastUpdated = now;
    list.vectorClock[nodeId] = now;
    await db.saveList(list);

    // Queue for sync with server
    await db.addPendingOperation({
      type: 'ADD_ITEM',
      data: item,
      timestamp: now,
    });

    this.notifyStatusListeners();
    this.triggerSync();
    return item;
  }

  /**
   * Toggle item checked status
   */
  async toggleItem(itemId: string): Promise<StoredItem | null> {
    const item = await db.getItem(itemId);
    if (!item) return null;

    const nodeId = await db.getNodeId();
    const now = Date.now();

    // Toggle locally
    item.checked = !item.checked;
    item.acquired = item.checked ? item.quantity : 0;
    item.lastUpdated = now;
    item.vectorClock[nodeId] = (item.vectorClock[nodeId] || 0) + 1;

    await db.saveItem(item);

    // Queue for sync with server
    await db.addPendingOperation({
      type: 'TOGGLE_CHECK',
      data: { id: itemId, checked: item.checked, acquired: item.acquired },
      timestamp: now,
    });

    this.notifyStatusListeners();
    this.triggerSync();
    return item;
  }

  /**
   * Update item quantity
   */
  async updateQuantity(itemId: string, quantity: number, acquired: number): Promise<StoredItem | null> {
    const item = await db.getItem(itemId);
    if (!item) return null;

    const nodeId = await db.getNodeId();
    const now = Date.now();

    item.quantity = quantity;
    item.acquired = acquired;
    item.lastUpdated = now;
    item.vectorClock[nodeId] = (item.vectorClock[nodeId] || 0) + 1;

    await db.saveItem(item);

    // Queue for sync
    await db.addPendingOperation({
      type: 'UPDATE_QUANTITY',
      data: { id: itemId, quantity, acquired },
      timestamp: now,
    });

    this.notifyStatusListeners();
    this.triggerSync();
    return item;
  }

  /**
   * Remove item
   */
  async removeItem(itemId: string): Promise<boolean> {
    const item = await db.getItem(itemId);
    if (!item) return false;

    // Delete locally
    await db.deleteItem(itemId);

    // Queue for sync
    await db.addPendingOperation({
      type: 'REMOVE_ITEM',
      data: { itemId },
      timestamp: Date.now(),
    });

    this.notifyStatusListeners();
    this.triggerSync();
    return true;
  }

  // ==================== SERVER SYNC ====================

  /**
   * Sync pending operations with server
   */
  async syncWithServer(): Promise<void> {
    if (this.isSyncing) return;

    this.isSyncing = true;
    this.notifyStatusListeners();

    try {
      // On first sync (or after reconnection), push all local lists and do initial pull
      if (!this.hasInitialSynced) {
        await this.pushLocalLists();
        await this.pullFromServer(); // Only pull on initial sync
        this.hasInitialSynced = true;
      }
      // After initial sync, only push pending operations (SSE handles pulling)
      await this.pushPendingOperations();
      await db.setLastSyncTime(Date.now());
    } catch (error: any) {
      console.log('⚠️ Sync paused - changes saved locally');
      // Reset on sync failure to retry pushing local lists on next attempt
      this.hasInitialSynced = false;
    } finally {
      this.isSyncing = false;
      this.notifyStatusListeners();
    }
  }

  /**
   * Push all local lists to server (prevent data loss on first sync)
   */
  private async pushLocalLists(): Promise<void> {
    const localLists = await db.getAllLists();
    
    if (localLists.length === 0) {
      return;
    }

    console.log(`📤 Syncing ${localLists.length} list${localLists.length > 1 ? 's' : ''}...`);

    for (const list of localLists) {
      try {
        // Try to create the list (server will handle if it already exists)
        const createResponse = await fetch(`${API_BASE}/lists`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: list.name, id: list.id }),
        });
        
        // 200/201 = created, 409 = already exists (both are OK)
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
            const itemResponse = await fetch(`${API_BASE}/lists/${list.id}/items`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ name: item.name, quantity: item.quantity, id: item.id }),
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
        throw error; // Bubble up to syncWithServer for offline detection
      }
    }
  }

  private async pushPendingOperations(): Promise<void> {
    const pending = await db.getPendingOperations();
    
    if (pending.length === 0) {
      return;
    }

    console.log(`📤 Syncing ${pending.length} change${pending.length > 1 ? 's' : ''}...`);

    for (const operation of pending) {
      try {
        await this.sendOperationToServer(operation);
        await db.markOperationSynced(operation.id);
      } catch (error) {
        // Error - bubble up to trigger offline detection
        throw error;
      }
    }
  }

  private async sendOperationToServer(operation: PendingOperation): Promise<void> {
    const { type, data } = operation;

    switch (type) {
      case 'CREATE_LIST': {
        const response = await fetch(`${API_BASE}/lists`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: data.name, id: data.id }),
        });
        if (!response.ok && response.status !== 409) { // 409 = already exists, which is OK
          throw new Error(`Failed to create list: ${response.status}`);
        }
        break;
      }

      case 'DELETE_LIST': {
        const response = await fetch(`${API_BASE}/lists/${data.listId}`, { method: 'DELETE' });
        if (!response.ok && response.status !== 404) { // 404 = already deleted, which is OK
          throw new Error(`Failed to delete list: ${response.status}`);
        }
        break;
      }

      case 'ADD_ITEM': {
        const response = await fetch(`${API_BASE}/lists/${data.listId}/items`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: data.name, quantity: data.quantity, id: data.id }),
        });
        if (!response.ok && response.status !== 409 && response.status !== 404) {
          throw new Error(`Failed to add item: ${response.status}`);
        }
        break;
      }

      case 'TOGGLE_CHECK': {
        const response = await fetch(`${API_BASE}/items/${data.id}/toggle`, { method: 'PATCH' });
        if (!response.ok && response.status !== 404) {
          throw new Error(`Failed to toggle item: ${response.status}`);
        }
        break;
      }

      case 'UPDATE_QUANTITY': {
        const response = await fetch(`${API_BASE}/items/${data.id}/quantity`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ quantity: data.quantity, acquired: data.acquired }),
        });
        if (!response.ok && response.status !== 404) {
          throw new Error(`Failed to update quantity: ${response.status}`);
        }
        break;
      }

      case 'REMOVE_ITEM': {
        const response = await fetch(`${API_BASE}/items/${data.itemId}`, { method: 'DELETE' });
        if (!response.ok && response.status !== 404) {
          throw new Error(`Failed to remove item: ${response.status}`);
        }
        break;
      }
    }
  }

  private async pullFromServer(): Promise<void> {
    const response = await fetch(`${API_BASE}/lists`);
    if (!response.ok) throw new Error('Failed to fetch lists');

    const serverLists: ShoppingList[] = await response.json();

    // Merge server data with local data
    for (const serverList of serverLists) {
      const localList = await db.getList(serverList.id);

      // If we don't have this list locally, or server is newer, update local
      if (!localList || serverList.lastUpdated > localList.lastUpdated) {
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
      }
    }

    console.log(`📥 Pulled ${serverLists.length} lists from server`);
  }
}

export const syncService = new SyncService();
