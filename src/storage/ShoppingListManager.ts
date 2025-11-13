import { v4 as uuidv4 } from 'uuid';
import { ShoppingList, Item, ListItem, Operation } from '../types';
import { VectorClock } from '../crdt/VectorClock';
import { SQLiteStore } from './SQLiteStore';

export class ShoppingListManager {
  private lists: Map<string, ShoppingList> = new Map();
  private items: Map<string, Item> = new Map(); // Cache de items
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
      const lists = await this.store.getAllLists();
      lists.forEach(list => {
        this.lists.set(list.id, list);
      });
      
      const items = await this.store.getAllItems();
      items.forEach(item => {
        this.items.set(item.id, item);
      });
      
      console.log(`Loaded ${lists.length} lists and ${items.length} items from storage`);
    } catch (error) {
      console.error('Error loading from storage:', error);
    }
  }

  // ITEM MANAGEMENT
  async findOrCreateItem(itemName: string): Promise<Item> {
    // Check cache first
    const cachedItem = Array.from(this.items.values()).find(item => 
      item.name.toLowerCase() === itemName.toLowerCase()
    );
    
    if (cachedItem) {
      return cachedItem;
    }

    // Find or create in database
    const item = await this.store.findOrCreateItem(itemName);
    this.items.set(item.id, item);
    return item;
  }

  // LIST MANAGEMENT
  async createList(name: string): Promise<ShoppingList> {
    const listId = uuidv4();
    const now = Date.now();
    
    const list: ShoppingList = {
      id: listId,
      name,
      items: {},
      createdAt: now,
      lastUpdated: now,
      vectorClock: new VectorClock().toObject()
    };

    this.lists.set(listId, list);
    await this.store.saveList(list);
    return list;
  }

  async getList(listId: string): Promise<ShoppingList | null> {
    const listFromMemory = this.lists.get(listId);
    if (listFromMemory) {
      return listFromMemory;
    }

    const listFromDb = await this.store.getList(listId);
    if (listFromDb) {
      this.lists.set(listId, listFromDb);
    }
    
    return listFromDb;
  }

  // Delete list
  async deleteList(listId: string): Promise<boolean> {
    const list = this.lists.get(listId);
    if (!list) {
      return false;
    }

    // Remove from memory
    this.lists.delete(listId);

    // Remove from database
    try {
      await this.store.deleteList(listId);
      return true;
    } catch (error) {
      console.error('Error deleting list from database:', error);
      return false;
    }
  }

  async addItem(listId: string, itemName: string, quantity: number = 1): Promise<ListItem | null> {
    const list = this.lists.get(listId);
    if (!list) return null;

    // Find or create the item
    const item = await this.findOrCreateItem(itemName);
    const now = Date.now();
    
    const vectorClock = new VectorClock(list.vectorClock);
    vectorClock.increment(this.nodeId);

    const listItem: ListItem = {
      itemId: item.id,
      quantity,
      acquired: 0,
      checked: false,
      lastUpdated: now,
      vectorClock: vectorClock.toObject()
    };

    // Add to list
    list.items[item.id] = listItem;
    list.lastUpdated = now;
    list.vectorClock = vectorClock.toObject();

    // Save to database
    await this.store.saveList(list);
    await this.store.saveListItem(listId, listItem);

    return listItem;
  }

  async updateListItem(listId: string, itemId: string, updates: Partial<ListItem>): Promise<ListItem | null> {
    const list = this.lists.get(listId);
    if (!list || !list.items[itemId]) return null;

    const currentItem = list.items[itemId];
    
    // Simple LWW - if the update was more recent, applies
    const now = Date.now();
    if (now > currentItem.lastUpdated) {
        const updatedItem: ListItem = {
        ...currentItem,
        ...updates,
        lastUpdated: now
        };
        
        list.items[itemId] = updatedItem;
        list.lastUpdated = now;

        await this.store.saveList(list);
        await this.store.saveListItem(listId, updatedItem);
        return updatedItem;
    }
    
    return currentItem; // If not, maintain
  }

  async toggleItemCheck(listId: string, itemId: string): Promise<ListItem | null> {
    const list = this.lists.get(listId);
    if (!list || !list.items[itemId]) return null;

    const listItem = list.items[itemId];
    return this.updateListItem(listId, itemId, { 
      checked: !listItem.checked,
      acquired: !listItem.checked ? listItem.quantity : 0
    });
  }

  async removeItem(listId: string, itemId: string): Promise<boolean> {
    const list = this.lists.get(listId);
    if (!list || !list.items[itemId]) return false;

    delete list.items[itemId];
    list.lastUpdated = Date.now();
    
    const vectorClock = new VectorClock(list.vectorClock);
    vectorClock.increment(this.nodeId);
    list.vectorClock = vectorClock.toObject();

    // Update database
    await this.store.saveList(list);
    await this.store.removeListItem(listId, itemId);

    return true;
  }

  async getAllLists(): Promise<ShoppingList[]> {
    try {
      const listsFromDb = await this.store.getAllLists();
      this.lists.clear();
      listsFromDb.forEach(list => {
        this.lists.set(list.id, list);
      });
      
      return listsFromDb;
    } catch (error) {
      console.error('Error getting all lists from database:', error);
      return Array.from(this.lists.values());
    }
  }

  async getAllItems(): Promise<Item[]> {
    return Array.from(this.items.values());
  }

  async close(): Promise<void> {
    this.store.close();
  }
}