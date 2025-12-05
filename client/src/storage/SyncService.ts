/**
 * Sync Service - Handles synchronization between local storage and server
 * Implements the "local-first" pattern where local is primary, server is backup
 */

import * as db from './db';
import type { StoredList, StoredItem, PendingOperation } from './db';

export interface ShoppingList extends StoredList {
  items: StoredItem[];
}

// API base URL - use relative path for proxy
const API_BASE = '/api';

// Sync status for UI feedback
export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'error';

type SyncStatusListener = (status: SyncStatus, pendingCount: number) => void;

class SyncService {
  private isOnline: boolean = navigator.onLine;
  private isSyncing: boolean = false;
  private syncInterval: number | null = null;
  private statusListeners: Set<SyncStatusListener> = new Set();
  private nodeId: string | null = null;

  constructor() {
    // Listen for online/offline events
    window.addEventListener('online', () => this.handleOnline());
    window.addEventListener('offline', () => this.handleOffline());
    
    // Initialize
    this.init();
  }

  private async init() {
    this.nodeId = await db.getNodeId();
    console.log('🔄 SyncService initialized, nodeId:', this.nodeId);
    
    // Start periodic sync if online
    if (this.isOnline) {
      this.startPeriodicSync();
    }
  }

  // ==================== STATUS LISTENERS ====================

  addStatusListener(listener: SyncStatusListener) {
    this.statusListeners.add(listener);
  }

  removeStatusListener(listener: SyncStatusListener) {
    this.statusListeners.delete(listener);
  }

  private async notifyStatusListeners() {
    const pending = await db.getPendingOperations();
    const status: SyncStatus = !this.isOnline ? 'offline' 
      : this.isSyncing ? 'syncing' 
      : pending.length > 0 ? 'offline' 
      : 'synced';
    
    this.statusListeners.forEach(listener => listener(status, pending.length));
  }

  // ==================== ONLINE/OFFLINE HANDLING ====================

  private handleOnline() {
    console.log('🌐 Back online!');
    this.isOnline = true;
    this.notifyStatusListeners();
    this.syncWithServer(); // Immediately sync pending operations
    this.startPeriodicSync();
  }

  private handleOffline() {
    console.log('📴 Gone offline');
    this.isOnline = false;
    this.notifyStatusListeners();
    this.stopPeriodicSync();
  }

  private startPeriodicSync() {
    if (this.syncInterval) return;
    
    // Sync every 30 seconds
    this.syncInterval = window.setInterval(() => {
      this.syncWithServer();
    }, 30000);
  }

  private stopPeriodicSync() {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
  }

  getIsOnline(): boolean {
    return this.isOnline;
  }

  // ==================== LOCAL OPERATIONS (work offline) ====================

  /**
   * Create a new shopping list (works offline)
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

    // Save to local storage FIRST (local-first!)
    await db.saveList(list);

    // Queue for sync with server
    await db.addPendingOperation({
      type: 'CREATE_LIST',
      data: { ...list, items: [] },
      timestamp: now,
    });

    this.notifyStatusListeners();
    
    // Try to sync immediately if online
    if (this.isOnline) {
      this.syncWithServer();
    }

    return { ...list, items: [] };
  }

  /**
   * Get a list with its items (works offline)
   */
  async getList(listId: string): Promise<ShoppingList | null> {
    const list = await db.getList(listId);
    if (!list) return null;

    const items = await db.getItemsByList(listId);
    return { ...list, items };
  }

  /**
   * Get all lists (works offline)
   */
  async getAllLists(): Promise<ShoppingList[]> {
    const lists = await db.getAllLists();
    const result: ShoppingList[] = [];

    for (const list of lists) {
      const items = await db.getItemsByList(list.id);
      result.push({ ...list, items });
    }

    // Sort by creation date (newest first)
    result.sort((a, b) => b.createdAt - a.createdAt);
    return result;
  }

  /**
   * Delete a list (works offline)
   */
  async deleteList(listId: string): Promise<boolean> {
    const list = await db.getList(listId);
    if (!list) return false;

    // Delete locally FIRST
    await db.deleteList(listId);

    // Queue for sync
    await db.addPendingOperation({
      type: 'DELETE_LIST',
      data: { listId },
      timestamp: Date.now(),
    });

    this.notifyStatusListeners();
    
    if (this.isOnline) {
      this.syncWithServer();
    }

    return true;
  }

  /**
   * Add item to list (works offline)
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

    // Save locally FIRST
    await db.saveItem(item);

    // Update list timestamp
    list.lastUpdated = now;
    list.vectorClock[nodeId] = now;
    await db.saveList(list);

    // Queue for sync
    await db.addPendingOperation({
      type: 'ADD_ITEM',
      data: item,
      timestamp: now,
    });

    this.notifyStatusListeners();
    
    if (this.isOnline) {
      this.syncWithServer();
    }

    return item;
  }

  /**
   * Toggle item checked status (works offline)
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

    // Queue for sync
    await db.addPendingOperation({
      type: 'TOGGLE_CHECK',
      data: { id: itemId, checked: item.checked, acquired: item.acquired },
      timestamp: now,
    });

    this.notifyStatusListeners();
    
    if (this.isOnline) {
      this.syncWithServer();
    }

    return item;
  }

  /**
   * Update item quantity (works offline)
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
    
    if (this.isOnline) {
      this.syncWithServer();
    }

    return item;
  }

  /**
   * Remove item (works offline)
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
    
    if (this.isOnline) {
      this.syncWithServer();
    }

    return true;
  }

  // ==================== SERVER SYNC ====================

  /**
   * Sync pending operations with server
   */
  async syncWithServer(): Promise<void> {
    if (!this.isOnline || this.isSyncing) return;

    this.isSyncing = true;
    this.notifyStatusListeners();

    try {
      // 1. Push pending operations to server
      await this.pushPendingOperations();

      // 2. Pull latest from server
      await this.pullFromServer();

      // 3. Update last sync time
      await db.setLastSyncTime(Date.now());

      // 4. Clear synced operations
      await db.clearSyncedOperations();

      console.log('✅ Sync completed successfully');
    } catch (error) {
      console.error('❌ Sync failed:', error);
    } finally {
      this.isSyncing = false;
      this.notifyStatusListeners();
    }
  }

  private async pushPendingOperations(): Promise<void> {
    const pending = await db.getPendingOperations();
    
    if (pending.length === 0) {
      console.log('📤 No pending operations to push');
      return;
    }

    console.log(`📤 Pushing ${pending.length} pending operations...`);

    for (const operation of pending) {
      try {
        await this.sendOperationToServer(operation);
        await db.markOperationSynced(operation.id);
      } catch (error) {
        console.error(`Failed to sync operation ${operation.type}:`, error);
        // Don't mark as synced, will retry next time
      }
    }
  }

  private async sendOperationToServer(operation: PendingOperation): Promise<void> {
    const { type, data } = operation;

    switch (type) {
      case 'CREATE_LIST':
        await fetch(`${API_BASE}/lists`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: data.name, id: data.id }),
        });
        break;

      case 'DELETE_LIST':
        await fetch(`${API_BASE}/lists/${data.listId}`, { method: 'DELETE' });
        break;

      case 'ADD_ITEM':
        await fetch(`${API_BASE}/lists/${data.listId}/items`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: data.name, quantity: data.quantity, id: data.id }),
        });
        break;

      case 'TOGGLE_CHECK':
        await fetch(`${API_BASE}/items/${data.id}/toggle`, { method: 'PATCH' });
        break;

      case 'UPDATE_QUANTITY':
        await fetch(`${API_BASE}/items/${data.id}/quantity`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ quantity: data.quantity, acquired: data.acquired }),
        });
        break;

      case 'REMOVE_ITEM':
        await fetch(`${API_BASE}/items/${data.itemId}`, { method: 'DELETE' });
        break;
    }
  }

  private async pullFromServer(): Promise<void> {
    console.log('📥 Pulling data from server...');

    try {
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
    } catch (error) {
      console.error('Failed to pull from server:', error);
    }
  }

  /**
   * Force a full sync (useful for initial load)
   */
  async forceFullSync(): Promise<void> {
    if (!this.isOnline) {
      console.log('Cannot force sync while offline');
      return;
    }

    await this.syncWithServer();
  }
}

// Export a singleton instance
export const syncService = new SyncService();
