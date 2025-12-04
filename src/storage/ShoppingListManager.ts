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
  async syncWithOtherManager(otherManager: ShoppingListManager): Promise<void> {
    // Merge items
    this.items.merge(otherManager.items);
    
    // Merge lists (simple LWW for now)
    for (const [listId, otherList] of otherManager.lists) {
      const currentList = this.lists.get(listId);
      if (!currentList || otherList.lastUpdated > currentList.lastUpdated) {
        this.lists.set(listId, otherList);
      }
    }

    // Persist changes to database
    await this.persistAllChanges();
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