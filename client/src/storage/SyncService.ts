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
  private hasInitialSynced: boolean = false; // Track if initial sync done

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

  /**
   * Check if server is available and reconnect if so
   */
  private async checkServerAvailability(): Promise<boolean> {
    try {
      const response = await fetch(`${API_BASE}/health`, { method: 'GET' });
      if (response.ok) {
        console.log('🌐 Server is back online!');
        this.isOnline = true;
        this.hasInitialSynced = false; // Reset to push local lists on reconnect
        this.notifyStatusListeners();
        this.startPeriodicSync();
        return true;
      } else {
        console.log(`📴 Server returned ${response.status}`);
        return false;
      }
    } catch (error) {
      console.log('📴 Server not reachable');
      return false;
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
      // 1. On first sync, ensure all local lists exist on server
      if (!this.hasInitialSynced) {
        await this.pushLocalLists();
        this.hasInitialSynced = true;
      }

      // 2. Push pending operations to server
      await this.pushPendingOperations();

      // 3. Pull latest from server
      await this.pullFromServer();

      // 4. Update last sync time
      await db.setLastSyncTime(Date.now());

      // 5. Clear synced operations
      await db.clearSyncedOperations();

      console.log('✅ Sync completed successfully');
    } catch (error: any) {
      console.error('❌ Sync failed:', error);
      
      // Check if it's a network error or server error
      const errorMsg = error.message || '';
      const isNetworkError = error instanceof TypeError && errorMsg.includes('fetch');
      const isServerError = errorMsg.includes('500') || 
                           errorMsg.includes('Server error') ||
                           errorMsg.includes('Failed to fetch') ||
                           errorMsg.includes('Failed to create') ||
                           errorMsg.includes('Failed to add');
      
      if (isNetworkError || isServerError) {
        console.log('📴 Server appears to be offline');
        this.isOnline = false;
        this.stopPeriodicSync();
        this.notifyStatusListeners();
      }
    } finally {
      this.isSyncing = false;
      this.notifyStatusListeners();
    }
  }

  /**
   * Push all local lists to server (ensures they exist)
   */
  private async pushLocalLists(): Promise<void> {
    const localLists = await db.getAllLists();
    
    if (localLists.length === 0) {
      return;
    }

    console.log(`📤 Syncing ${localLists.length} local lists to server...`);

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
          
          // Also sync items for this list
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
        console.error(`Failed to sync list ${list.name}:`, error);
        throw error; // Propagate to trigger offline detection
      }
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
      case 'CREATE_LIST': {
        const response = await fetch(`${API_BASE}/lists`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: data.name, id: data.id }),
        });
        if (!response.ok && response.status !== 409) { // 409 = conflict (already exists), which is OK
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
        // 404 = list was deleted, so item sync is complete (nothing to add to)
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
    console.log('📥 Pulling data from server...');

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

  /**
   * Force a full sync (useful for initial load or manual retry)
   */
  async forceFullSync(): Promise<void> {
    // If we think we're offline, check if server is back
    if (!this.isOnline) {
      console.log('🔄 Checking if server is available...');
      const isAvailable = await this.checkServerAvailability();
      if (!isAvailable) {
        console.log('📴 Server still offline');
        return;
      }
    }

    await this.syncWithServer();
  }
}

// Export a singleton instance
export const syncService = new SyncService();
