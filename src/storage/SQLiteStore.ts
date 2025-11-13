import sqlite3 from 'sqlite3';
import { ShoppingList, Item, ListItem } from '../types';
import { readFileSync } from 'fs';
import { join } from 'path';

export class SQLiteStore {
  private db: sqlite3.Database;

  constructor(dbPath: string = './database/shopping.db') {
    this.db = new sqlite3.Database(dbPath);
    this.initDatabase();
  }

  private initDatabase(): void {
    const schemaPath = join(__dirname, '../../database/schema.sql');
    const schema = readFileSync(schemaPath, 'utf-8');
    
    this.db.exec(schema, (err) => {
      if (err) {
        console.error('Error initializing database:', err);
      } else {
        console.log('Database initialized successfully');
      }
    });
  }

  // ITEM METHODS
  async saveItem(item: Item): Promise<void> {
    return new Promise((resolve, reject) => {
      this.db.run(
        `INSERT OR REPLACE INTO items 
         (id, name, description, category, created_at, last_updated, vector_clock) 
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          item.id,
          item.name,
          item.description || null,
          item.category || null,
          item.createdAt,
          item.lastUpdated,
          JSON.stringify(item.vectorClock)
        ],
        function(err) {
          if (err) reject(err);
          else resolve();
        }
      );
    });
  }

  async getItem(itemId: string): Promise<Item | null> {
    return new Promise((resolve, reject) => {
      this.db.get(
        'SELECT * FROM items WHERE id = ?',
        [itemId],
        (err, row: any) => {
          if (err) return reject(err);
          if (!row) return resolve(null);

          const item: Item = {
            id: row.id,
            name: row.name,
            description: row.description,
            category: row.category,
            createdAt: row.created_at,
            lastUpdated: row.last_updated,
            vectorClock: JSON.parse(row.vector_clock || '{}')
          };
          resolve(item);
        }
      );
    });
  }

  async findOrCreateItem(name: string): Promise<Item> {
    return new Promise((resolve, reject) => {
      // Try to find existing item
      this.db.get(
        'SELECT * FROM items WHERE name = ?',
        [name],
        async (err, row: any) => {
          if (err) return reject(err);
          
          if (row) {
            // Item exists, return it
            const item: Item = {
              id: row.id,
              name: row.name,
              description: row.description,
              category: row.category,
              createdAt: row.created_at,
              lastUpdated: row.last_updated,
              vectorClock: JSON.parse(row.vector_clock || '{}')
            };
            resolve(item);
          } else {
            // Create new item
            const { v4: uuidv4 } = require('uuid');
            const newItem: Item = {
              id: uuidv4(),
              name,
              createdAt: Date.now(),
              lastUpdated: Date.now(),
              vectorClock: {}
            };
            
            await this.saveItem(newItem);
            resolve(newItem);
          }
        }
      );
    });
  }

  // LIST METHODS
  async saveList(list: ShoppingList): Promise<void> {
    return new Promise((resolve, reject) => {
      this.db.run(
        `INSERT OR REPLACE INTO lists (id, name, created_at, last_updated, vector_clock) 
         VALUES (?, ?, ?, ?, ?)`,
        [
          list.id,
          list.name,
          list.createdAt,
          list.lastUpdated,
          JSON.stringify(list.vectorClock)
        ],
        function(err) {
          if (err) reject(err);
          else resolve();
        }
      );
    });
  }

  async getList(listId: string): Promise<ShoppingList | null> {
    return new Promise((resolve, reject) => {
      // Get the list
      this.db.get(
        'SELECT * FROM lists WHERE id = ?',
        [listId],
        (err, listRow: any) => {
          if (err) return reject(err);
          if (!listRow) return resolve(null);

          // Get all list_items for this list
          this.db.all(
            `SELECT li.*, i.name as item_name, i.description, i.category 
             FROM list_items li 
             JOIN items i ON li.item_id = i.id 
             WHERE li.list_id = ?`,
            [listId],
            async (err, listItemRows: any[]) => {
              if (err) return reject(err);

              const items: { [itemId: string]: ListItem } = {};
              
              for (const row of listItemRows) {
                items[row.item_id] = {
                  itemId: row.item_id,
                  quantity: row.quantity,
                  acquired: row.acquired,
                  checked: Boolean(row.checked),
                  notes: row.notes,
                  lastUpdated: row.last_updated,
                  vectorClock: JSON.parse(row.vector_clock || '{}')
                };
              }

              const list: ShoppingList = {
                id: listRow.id,
                name: listRow.name,
                items,
                createdAt: listRow.created_at,
                lastUpdated: listRow.last_updated,
                vectorClock: JSON.parse(listRow.vector_clock || '{}')
              };

              resolve(list);
            }
          );
        }
      );
    });
  }

  async deleteList(listId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      // Use transaction to ensure both list and its items are deleted
      this.db.run('BEGIN TRANSACTION');
      
      // First delete all list_items (due to foreign key constraint)
      this.db.run('DELETE FROM list_items WHERE list_id = ?', [listId], (err) => {
        if (err) {
          this.db.run('ROLLBACK');
          return reject(err);
        }
        
        // Then delete the list
        this.db.run('DELETE FROM lists WHERE id = ?', [listId], (err) => {
          if (err) {
            this.db.run('ROLLBACK');
            return reject(err);
          }
          
          this.db.run('COMMIT', (err) => {
            if (err) {
              return reject(err);
            }
            console.log(`✅ Deleted list ${listId} and its items`);
            resolve();
          });
        });
      });
    });
  }


  // LIST ITEM METHODS (junction table)
  async saveListItem(listId: string, listItem: ListItem): Promise<void> {
    return new Promise((resolve, reject) => {
      this.db.run(
        `INSERT OR REPLACE INTO list_items 
         (list_id, item_id, quantity, acquired, checked, notes, last_updated, vector_clock) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          listId,
          listItem.itemId,
          listItem.quantity,
          listItem.acquired,
          listItem.checked ? 1 : 0,
          listItem.notes || null,
          listItem.lastUpdated,
          JSON.stringify(listItem.vectorClock)
        ],
        function(err) {
          if (err) reject(err);
          else resolve();
        }
      );
    });
  }

  async removeListItem(listId: string, itemId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.db.run(
        'DELETE FROM list_items WHERE list_id = ? AND item_id = ?',
        [listId, itemId],
        function(err) {
          if (err) reject(err);
          else resolve();
        }
      );
    });
  }

  // Get all lists
  async getAllLists(): Promise<ShoppingList[]> {
    return new Promise((resolve, reject) => {
      this.db.all(
        'SELECT id FROM lists ORDER BY last_updated DESC',
        (err, rows: any[]) => {
          if (err) return reject(err);

          const listPromises = rows.map(row => this.getList(row.id));
          Promise.all(listPromises)
            .then(lists => resolve(lists.filter(list => list !== null) as ShoppingList[]))
            .catch(reject);
        }
      );
    });
  }

  // Utility methods
  async getAllItems(): Promise<Item[]> {
    return new Promise((resolve, reject) => {
      this.db.all(
        'SELECT * FROM items ORDER BY name',
        (err, rows: any[]) => {
          if (err) return reject(err);

          const items: Item[] = rows.map(row => ({
            id: row.id,
            name: row.name,
            description: row.description,
            category: row.category,
            createdAt: row.created_at,
            lastUpdated: row.last_updated,
            vectorClock: JSON.parse(row.vector_clock || '{}')
          }));
          resolve(items);
        }
      );
    });
  }

  close(): void {
    this.db.close();
  }
}