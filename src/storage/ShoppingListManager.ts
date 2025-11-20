import { v4 as uuidv4 } from 'uuid';
import { ShoppingList, ShoppingListItem } from '../shared/types';
import { SQLiteStore } from './SQLiteStore';

export class ShoppingListManager {
  private lists: Map<string, ShoppingList> = new Map();
  private items: Map<string, ShoppingListItem> = new Map();
  private nodeId: string;
  private store: SQLiteStore;
  private isInitialized: boolean = false;

  constructor(nodeId: string = uuidv4(), store?: SQLiteStore) {
    this.nodeId = nodeId;
    this.store = store || new SQLiteStore();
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
      this.items.clear();
      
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
          this.items.set(item.id, item);
        });
      });
      
      console.log(`✅ Loaded ${listsWithItems.length} lists and ${this.items.size} items from storage`);
    } catch (error) {
      console.error('❌ Error loading from storage:', error);
    }
  }

  async createList(name: string): Promise<ShoppingList> {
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
    
    console.log(`✅ Created list: ${name} (${listId})`);
    return list;
  }

  async getList(listId: string): Promise<(ShoppingList & { items: ShoppingListItem[] }) | null> {
    const cachedList = this.lists.get(listId);
    if (!cachedList) return null;

    const items = await this.store.getItemsByList(listId);
    return { ...cachedList, items };
  }

  async deleteList(listId: string): Promise<boolean> {
    const list = this.lists.get(listId);
    if (!list) return false;

    try {
      const listItems = await this.store.getItemsByList(listId);
      listItems.forEach(item => this.items.delete(item.id));

      this.lists.delete(listId);
      
      await this.store.deleteList(listId);
      
      console.log(`✅ Deleted list: ${list.name} (${listId})`);
      return true;
    } catch (error) {
      console.error(`❌ Error deleting list ${listId}:`, error);
      return false;
    }
  }

  async addItemToList(listId: string, itemData: {
    name: string;
    description?: string;
    category?: string;
    quantity?: number;
  }): Promise<ShoppingListItem | null> {
    const list = this.lists.get(listId);
    if (!list) {
      console.log(`❌ List not found: ${listId}`);
      return null;
    }

    const itemId = uuidv4();
    const now = Date.now();
    
    const item: ShoppingListItem = {
      id: itemId,
      listId,
      name: itemData.name,
      description: itemData.description,
      category: itemData.category,
      quantity: itemData.quantity || 1,
      acquired: 0,
      checked: false,
      createdAt: now,
      lastUpdated: now,
      vectorClock: { [this.nodeId]: now }
    };

    list.lastUpdated = now;
    list.vectorClock[this.nodeId] = now;

    try {
      await this.store.saveList(list);
      await this.store.saveItem(item);

      this.items.set(itemId, item);
      
      console.log(`✅ Added item to list ${list.name}: ${itemData.name}`);
      return item;
    } catch (error) {
      console.error(`❌ Error adding item to list ${listId}:`, error);
      return null;
    }
  }

  async updateItem(itemId: string, updates: Partial<ShoppingListItem>): Promise<ShoppingListItem | null> {
    const item = this.items.get(itemId);
    if (!item) {
      console.log(`❌ Item not found: ${itemId}`);
      return null;
    }

    const now = Date.now();
    const updatedItem: ShoppingListItem = {
      ...item,
      ...updates,
      lastUpdated: now,
      vectorClock: { 
        ...item.vectorClock,
        [this.nodeId]: now 
      }
    };

    try {
      const list = this.lists.get(item.listId);
      if (list) {
        list.lastUpdated = now;
        list.vectorClock[this.nodeId] = now;
        await this.store.saveList(list);
      }

      await this.store.saveItem(updatedItem);
      this.items.set(itemId, updatedItem);

      console.log(`✅ Updated item: ${item.name}`);
      return updatedItem;
    } catch (error) {
      console.error(`❌ Error updating item ${itemId}:`, error);
      return null;
    }
  }

  async toggleItemCheck(itemId: string): Promise<ShoppingListItem | null> {
    const item = this.items.get(itemId);
    if (!item) return null;

    const newCheckedState = !item.checked;
    const acquired = newCheckedState ? item.quantity : 0;
    
    console.log(`🔄 Toggling item ${item.name}: ${item.checked ? 'unchecked' : 'checked'}`);
    
    return this.updateItem(itemId, { 
      checked: newCheckedState,
      acquired
    });
  }

  async updateItemQuantity(itemId: string, quantity: number, acquired: number = 0): Promise<ShoppingListItem | null> {
    const item = this.items.get(itemId);
    if (!item) return null;

    console.log(`📊 Updating quantity for ${item.name}: ${quantity} (acquired: ${acquired})`);
    
    return this.updateItem(itemId, { quantity, acquired });
  }

  async removeItemFromList(itemId: string): Promise<boolean> {
    const item = this.items.get(itemId);
    if (!item) {
      console.log(`❌ Item not found for deletion: ${itemId}`);
      return false;
    }

    try {
      const list = this.lists.get(item.listId);
      if (list) {
        list.lastUpdated = Date.now();
        list.vectorClock[this.nodeId] = Date.now();
        await this.store.saveList(list);
      }

      await this.store.deleteItem(itemId);
      this.items.delete(itemId);
      
      console.log(`✅ Removed item: ${item.name}`);
      return true;
    } catch (error) {
      console.error(`❌ Error removing item ${itemId}:`, error);
      return false;
    }
  }

  async getAllLists(): Promise<(ShoppingList & { items: ShoppingListItem[] })[]> {
    try {
      return await this.store.getAllLists();
    } catch (error) {
      console.error('❌ Error getting all lists:', error);
      const listsWithItems: (ShoppingList & { items: ShoppingListItem[] })[] = [];
      
      for (const list of this.lists.values()) {
        const items = Array.from(this.items.values()).filter(item => item.listId === list.id);
        listsWithItems.push({ ...list, items });
      }
      
      return listsWithItems;
    }
  }

  async getAllItems(): Promise<ShoppingListItem[]> {
    return Array.from(this.items.values());
  }

  async close(): Promise<void> {
    this.store.close();
  }

  getStats(): { lists: number; items: number; nodeId: string } {
    return {
      lists: this.lists.size,
      items: this.items.size,
      nodeId: this.nodeId
    };
  }
}