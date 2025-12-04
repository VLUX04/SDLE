import { v4 as uuidv4 } from 'uuid';
import { ShoppingList, ShoppingListItem } from '../shared/types';
import { SQLiteStore } from './SQLiteStore';
import { AWORSet } from '../crdt/AWORSet';
import { CRDTShoppingListItem } from '../crdt/CRDTShoppingListItem';
import { LWWRegister } from '../crdt/LWWRegister';
import { PNCounter } from '../crdt/PNCounter';  
import { crdtToDB as crdtToDb } from '../crdt/Converters';

export class ShoppingListManager {
  private lists: Map<string, ShoppingList> = new Map();
  private items: AWORSet;
  private nodeId: string;
  private store: SQLiteStore;
  private isInitialized: boolean = false;

  constructor(nodeId: string = uuidv4(), store?: SQLiteStore) {
    this.nodeId = nodeId;
    this.store = store || new SQLiteStore();
    this.items = new AWORSet(nodeId);
  }

  async initialize(): Promise<void> {
    if (!this.isInitialized) {
      await this.loadFromStorage();
      this.isInitialized = true;
    }
  }

  private async loadFromStorage(): Promise<void> {
    try {
      const listsWithItems = await this.store.getAllLists();
      
      this.lists.clear();
      // Reset the AWORSet
      this.items = new AWORSet(this.nodeId);
      
      listsWithItems.forEach(listWithItems => {
        const list: ShoppingList = {
          id: listWithItems.id,
          name: listWithItems.name,
          createdAt: listWithItems.createdAt,
          lastUpdated: listWithItems.lastUpdated,
          vectorClock: listWithItems.vectorClock
        };
        this.lists.set(listWithItems.id, list);

        listWithItems.items.forEach(item => {
          // Add each item to the AWORSet
          const itemData = {
            listId: item.listId,
            name: item.name,
            description: item.description,
            category: item.category,
            quantity: item.quantity,
            acquired: item.acquired,
            checked: item.checked,
            notes: item.notes
          };
          // We need to preserve the original ID
          const tempId = this.items.add(itemData);
          // Override with original ID
          const storedItem = this.items.get(tempId);
          if (storedItem) {
            const updatedItem = { ...storedItem, id: item.id };
            // @ts-ignore - accessing internal structure for ID fix
            this.items.elements.set(tempId, updatedItem);
          }
        });
      });
      
      console.log(`✅ Loaded ${listsWithItems.length} lists and items from storage`);
    } catch (error) {
      console.error('❌ Error loading from storage:', error);
    }
  }

  async createList(name: string): Promise<ShoppingList & { items: ShoppingListItem[] }> {
    const listId = uuidv4();
    const now = Date.now();
    
    const list: ShoppingList = {
      id: listId,
      name,
      createdAt: now,
      lastUpdated: now,
      vectorClock: { [this.nodeId]: now }
    };

    this.lists.set(listId, list);
    await this.store.saveList(list);
    
    return { ...list, items: [] };
  }

  async getList(listId: string): Promise<(ShoppingList & { items: ShoppingListItem[] }) | null> {
      const list = this.lists.get(listId);
      if (!list) return null;

      const items = this.items.getByList(listId);
      return { ...list, items };
    }

    async addItemToList(listId: string, itemData: {
      name: string;
      description?: string;
      category?: string;
      quantity?: number;
      notes?: string;
    }): Promise<ShoppingListItem | null> {
      const list = this.lists.get(listId);
      if (!list) return null;

    const now = Date.now();
    const itemId = uuidv4();

    const crdtItem: CRDTShoppingListItem = {
      id: itemId,
      listId,
      name: new LWWRegister(itemData.name, this.nodeId),
      description: new LWWRegister(itemData.description || '', this.nodeId),
      category: new LWWRegister(itemData.category || '', this.nodeId),
      quantity: new PNCounter(this.nodeId),
      acquired: new PNCounter(this.nodeId),
      checked: new LWWRegister(false, this.nodeId),
      notes: itemData.notes ? new LWWRegister(itemData.notes, this.nodeId) : undefined,
      createdAt: now,
      lastUpdated: now,
      vectorClock: { [this.nodeId]: 1 }
    };

    // initialize counters
    crdtItem.quantity.increment(itemData.quantity || 1);
    crdtItem.acquired.increment(0);

    const dbItem = crdtToDb(crdtItem);

    // Update list timestamp and vectorClock
    list.lastUpdated = now;
    list.vectorClock[this.nodeId] = (list.vectorClock[this.nodeId] || 0) + 1;

    try {
      await this.store.saveList(list);
      await this.store.saveItem(dbItem);
      return dbItem;
    } catch (error) {
      console.error(`❌ Error adding item to list ${listId}:`, error);
      return null;
    }
  }

  async updateItem(itemId: string, updates: Partial<Omit<ShoppingListItem, 'id' | 'listId' | 'createdAt' | 'vectorClock'>>): Promise<ShoppingListItem | null> {
    const success = this.items.updateItem(itemId, updates);
    if (!success) return null;

    const item = this.items.get(itemId);
    if (!item) return null;

    // Update list timestamp
    const list = this.lists.get(item.listId);
    if (list) {
      list.lastUpdated = Date.now();
      list.vectorClock[this.nodeId] = Date.now();
      await this.store.saveList(list);
    }

    await this.store.saveItem(item);
    return item;
  }

  async updateItemQuantity(itemId: string, quantity: number, acquired: number = 0): Promise<ShoppingListItem | null> {
    return this.updateItem(itemId, { quantity, acquired });
  }

  async toggleItemCheck(itemId: string): Promise<ShoppingListItem | null> {
    const item = this.items.get(itemId);
    if (!item) return null;

    return this.updateItem(itemId, {
      checked: !item.checked,
      acquired: !item.checked ? item.quantity : 0
    });
  }

  async deleteList(listId: string): Promise<boolean> {
    const list = this.lists.get(listId);
    if (!list) return false;

    try {
      // Remove all items from this list from the AWORSet
      const listItems = this.items.getByList(listId);
      for (const item of listItems) {
        this.items.remove(item.id);
      }

      // Remove the list from local storage
      this.lists.delete(listId);
      
      // Remove from database
      await this.store.deleteList(listId);
      
      console.log(`✅ Deleted list: ${list.name} (${listId})`);
      return true;
    } catch (error) {
      console.error(`❌ Error deleting list ${listId}:`, error);
      return false;
    }
  }

  async removeItemFromList(itemId: string): Promise<boolean> {
    const item = this.items.get(itemId);
    if (!item) return false;

    const success = this.items.remove(itemId);
    if (!success) return false;

    // Update list timestamp
    const list = this.lists.get(item.listId);
    if (list) {
      list.lastUpdated = Date.now();
      list.vectorClock[this.nodeId] = Date.now();
      await this.store.saveList(list);
    }

    // Remove from database
    await this.store.deleteItem(itemId);
    return true;
  }

  async getAllLists(): Promise<(ShoppingList & { items: ShoppingListItem[] })[]> {
    const result: (ShoppingList & { items: ShoppingListItem[] })[] = [];
    
    for (const list of this.lists.values()) {
      const items = this.items.getByList(list.id);
      result.push({ ...list, items });
    }
    
    return result;
  }

  async getAllItems(): Promise<ShoppingListItem[]> {
    return this.items.getAll();
  }

  // CRDT synchronization methods
  async syncWithOtherManager(update: any): Promise<void> {
    console.log(`[${this.nodeId}] syncWithOtherManager called with:`, update?.type || 'unknown');
    
    try {
      if (update.type) {
        // Handle different update types
        switch (update.type) {
          case 'CREATE_LIST':
            await this.handleCreateListUpdate(update.list);
            break;
            
          case 'ADD_ITEM':
            await this.handleAddItemUpdate(update.item);
            break;
            
          case 'UPDATE_ITEM':
            await this.handleUpdateItemUpdate(update.item);
            break;
            
          case 'TOGGLE_CHECK':
            await this.handleToggleCheckUpdate(update.item);
            break;
            
          case 'UPDATE_QUANTITY':
            await this.handleUpdateQuantityUpdate(update.item);
            break;
            
          case 'REMOVE_ITEM':
            await this.handleRemoveItemUpdate(update.itemId);
            break;
            
          case 'DELETE_LIST':
            await this.handleDeleteListUpdate(update.listId);
            break;
            
          case 'FULL_SYNC':
            // This would be for merging entire CRDT states
            if (update.lists && update.items) {
              await this.mergeFullState(update);
            }
            break;
            
          default:
            console.warn(`[${this.nodeId}] Unknown update type: ${update.type}`);
        }
      } else if (update instanceof ShoppingListManager) {
        // Legacy support for direct manager merging
        this.items.merge(update.items);
        
        // Merge lists (simple LWW for now)
        for (const [listId, otherList] of update.lists) {
          const currentList = this.lists.get(listId);
          if (!currentList || otherList.lastUpdated > currentList.lastUpdated) {
            this.lists.set(listId, otherList);
          }
        }
      } else {
        console.warn(`[${this.nodeId}] Invalid update format received`);
      }

      // Persist changes to database
      await this.persistAllChanges();
    } catch (error) {
      console.error(`[${this.nodeId}] Error in syncWithOtherManager:`, error);
      throw error;
    }
  }


  //TODO changes the handlers
  private async handleCreateListUpdate(listData: any): Promise<void> {
    if (!listData || !listData.id) {
      console.error(`[${this.nodeId}] Invalid list data for CREATE_LIST`);
      return;
    }
    
    // Check if list already exists
    const existingList = this.lists.get(listData.id);
    if (existingList) {
      // Update if newer
      if (listData.lastUpdated > existingList.lastUpdated) {
        this.lists.set(listData.id, listData);
        console.log(`[${this.nodeId}] Updated existing list: ${listData.name}`);
      } else {
        console.log(`[${this.nodeId}] List ${listData.name} already exists with same or newer version`);
      }
    } else {
      // Create new list
      this.lists.set(listData.id, listData);
      console.log(`[${this.nodeId}] Created new list from sync: ${listData.name}`);
    }
    
    // Save to database
    await this.store.saveList(listData);
  }

  private async handleAddItemUpdate(itemData: any): Promise<void> {
    if (!itemData || !itemData.id) {
      console.error(`[${this.nodeId}] Invalid item data for ADD_ITEM`);
      return;
    }
    
    // Check if item already exists
    const existingItem = this.items.get(itemData.id);
    if (existingItem) {
      console.log(`[${this.nodeId}] Item ${itemData.id} already exists`);
      return;
    }
    
    // Add item to AWORSet
    // Note: You might need to adjust this based on your AWORSet implementation
    const itemToAdd = {
      ...itemData,
      // Ensure all required fields are present
      listId: itemData.listId,
      name: itemData.name || '',
      description: itemData.description || '',
      category: itemData.category || '',
      quantity: itemData.quantity || 1,
      acquired: itemData.acquired || 0,
      checked: itemData.checked || false
    };
    
    // Add to AWORSet (you might need to use a different method)
    const addedId = this.items.add(itemToAdd);
    console.log(`[${this.nodeId}] Added item from sync: ${itemData.name}, ID: ${addedId}`);
    
    // Update list timestamp
    const list = this.lists.get(itemData.listId);
    if (list) {
      list.lastUpdated = Date.now();
      // Update vector clock
      if (!list.vectorClock) list.vectorClock = {};
      list.vectorClock[this.nodeId] = Date.now();
      await this.store.saveList(list);
    }
    
    // Save item to database
    await this.store.saveItem(itemToAdd);
  }

  private async handleUpdateItemUpdate(itemData: any): Promise<void> {
    if (!itemData || !itemData.id) {
      console.error(`[${this.nodeId}] Invalid item data for UPDATE_ITEM`);
      return;
    }
    
    // Update the item
    const success = this.items.updateItem(itemData.id, itemData);
    if (success) {
      console.log(`[${this.nodeId}] Updated item from sync: ${itemData.id}`);
      
      // Update list timestamp
      const list = this.lists.get(itemData.listId);
      if (list) {
        list.lastUpdated = Date.now();
        if (!list.vectorClock) list.vectorClock = {};
        list.vectorClock[this.nodeId] = Date.now();
        await this.store.saveList(list);
      }
      
      // Save to database
      await this.store.saveItem(itemData);
    }
  }

  private async handleToggleCheckUpdate(itemData: any): Promise<void> {
    // This is similar to UPDATE_ITEM but specifically for toggling
    await this.handleUpdateItemUpdate(itemData);
  }

  private async handleUpdateQuantityUpdate(itemData: any): Promise<void> {
    // This is similar to UPDATE_ITEM but specifically for quantity
    await this.handleUpdateItemUpdate(itemData);
  }

  private async handleRemoveItemUpdate(itemId: string): Promise<void> {
    const item = this.items.get(itemId);
    if (!item) {
      console.log(`[${this.nodeId}] Item ${itemId} not found for removal`);
      return;
    }
    
    const success = this.items.remove(itemId);
    if (success) {
      console.log(`[${this.nodeId}] Removed item from sync: ${itemId}`);
      
      // Update list timestamp
      const list = this.lists.get(item.listId);
      if (list) {
        list.lastUpdated = Date.now();
        if (!list.vectorClock) list.vectorClock = {};
        list.vectorClock[this.nodeId] = Date.now();
        await this.store.saveList(list);
      }
      
      // Remove from database
      await this.store.deleteItem(itemId);
    }
  }

  private async handleDeleteListUpdate(listId: string): Promise<void> {
    const list = this.lists.get(listId);
    if (!list) {
      console.log(`[${this.nodeId}] List ${listId} not found for deletion`);
      return;
    }
    
    try {
      // Remove all items from this list from the AWORSet
      const listItems = this.items.getByList(listId);
      for (const item of listItems) {
        this.items.remove(item.id);
      }

      // Remove the list
      this.lists.delete(listId);
      
      // Remove from database
      await this.store.deleteList(listId);
      
      console.log(`[${this.nodeId}] Deleted list from sync: ${list.name} (${listId})`);
    } catch (error) {
      console.error(`[${this.nodeId}] Error deleting list ${listId}:`, error);
    }
  }

  private async mergeFullState(state: any): Promise<void> {
    // This would merge entire CRDT states
    // You'll need to implement this based on your CRDT structure
    console.log(`[${this.nodeId}] Merging full state`);
    
    // Merge lists
    if (state.lists) {
      for (const list of state.lists) {
        await this.handleCreateListUpdate(list);
      }
    }
    
    // Merge items
    if (state.items) {
      // You'll need to implement item merging logic here
      // This depends on how your AWORSet handles merging
    }
  }

  private async persistAllChanges(): Promise<void> {
    // Save all lists
    for (const list of this.lists.values()) {
      await this.store.saveList(list);
    }

    // Save all items
    for (const item of this.items.getAll()) {
      await this.store.saveItem(item);
    }

    // Remove items that are no longer in the CRDT set
    const allStoredItems = await this.store.getAllItems();
    const currentItemIds = new Set(this.items.getAll().map(item => item.id));
    
    for (const storedItem of allStoredItems) {
      if (!currentItemIds.has(storedItem.id)) {
        await this.store.deleteItem(storedItem.id);
      }
    }
  }

  async close(): Promise<void> {
    this.store.close();
  }

  getStats(): { lists: number; items: number; nodeId: string } {
    return {
      lists: this.lists.size,
      items: this.items.getAll().length,
      nodeId: this.nodeId
    };
  }
}
// file content end