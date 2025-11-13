import express from 'express';
import { ShoppingListManager } from '../storage/ShoppingListManager';

export class ShoppingListServer {
  private app: express.Application;
  private listManager: ShoppingListManager;
  private port: number;

  constructor(port: number = 3000) {
    this.app = express();
    this.port = port;
    this.listManager = new ShoppingListManager();
    this.setupMiddleware();
    this.setupRoutes();
  }

  private setupMiddleware(): void {
    this.app.use(express.json());
    this.app.use(express.static('public'));
  }

  private async initializeManager(): Promise<void> {
    await this.listManager.initialize();
  }

  private setupRoutes(): void {
    // Create new list
    this.app.post('/api/lists', async (req, res) => {
      try {
        const { name } = req.body;
        if (!name) {
          return res.status(400).json({ error: 'List name is required' });
        }

        const list = await this.listManager.createList(name);
        res.json(list);
      } catch (error) {
        console.error('Error creating list:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Get list by ID
    this.app.get('/api/lists/:listId', async (req, res) => {
      try {
        const list = await this.listManager.getList(req.params.listId);
        if (!list) {
          return res.status(404).json({ error: 'List not found' });
        }
        res.json(list);
      } catch (error) {
        console.error('Error getting list:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Add item to list
    this.app.post('/api/lists/:listId/items', async (req, res) => {
      try {
        const { name, quantity } = req.body;
        if (!name) {
          return res.status(400).json({ error: 'Item name is required' });
        }

        // 🔥 MUDANÇA: addItem agora retorna ListItem em vez de ShoppingListItem
        const listItem = await this.listManager.addItem(req.params.listId, name, quantity);
        if (!listItem) {
          return res.status(404).json({ error: 'List not found' });
        }
        
        // 🔥 Para dar mais contexto, podemos buscar o item completo
        const list = await this.listManager.getList(req.params.listId);
        const fullItem = {
          ...listItem,
          itemName: name // 🔥 Adicionar o nome do item para contexto
        };
        
        res.json(fullItem);
      } catch (error) {
        console.error('Error adding item:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Update item in list
    this.app.put('/api/lists/:listId/items/:itemId', async (req, res) => {
      try {
        // 🔥 MUDANÇA: updateListItem em vez de updateItem
        const listItem = await this.listManager.updateListItem(
          req.params.listId, 
          req.params.itemId, 
          req.body
        );
        
        if (!listItem) {
          return res.status(404).json({ error: 'Item or list not found' });
        }
        res.json(listItem);
      } catch (error) {
        console.error('Error updating item:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Toggle item check
    this.app.patch('/api/lists/:listId/items/:itemId/toggle', async (req, res) => {
      try {
        const listItem = await this.listManager.toggleItemCheck(
          req.params.listId, 
          req.params.itemId
        );
        
        if (!listItem) {
          return res.status(404).json({ error: 'Item or list not found' });
        }
        res.json(listItem);
      } catch (error) {
        console.error('Error toggling item:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Remove item from list
    this.app.delete('/api/lists/:listId/items/:itemId', async (req, res) => {
      try {
        const success = await this.listManager.removeItem(
          req.params.listId, 
          req.params.itemId
        );
        
        if (!success) {
          return res.status(404).json({ error: 'Item or list not found' });
        }
        res.json({ success: true });
      } catch (error) {
        console.error('Error removing item:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Get all lists
    this.app.get('/api/lists', async (req, res) => {
      try {
        const lists = await this.listManager.getAllLists();
        res.json(lists);
      } catch (error) {
        console.error('Error getting all lists:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Get all items (catalog)
    this.app.get('/api/items', async (req, res) => {
      try {
        const items = await this.listManager.getAllItems();
        res.json(items);
      } catch (error) {
        console.error('Error getting all items:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Delete list
    this.app.delete('/api/lists/:listId', async (req, res) => {
      try {
        const success = await this.listManager.deleteList(req.params.listId);
        
        if (!success) {
          return res.status(404).json({ error: 'List not found' });
        }
        
        res.json({ 
          success: true,
          message: 'List deleted successfully'
        });
      } catch (error) {
        console.error('Error deleting list:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });
  }

  async start(): Promise<void> {
    await this.initializeManager();
    this.app.listen(this.port, () => {
      console.log(`Shopping List Server running on port ${this.port}`);
      console.log(`API available at http://localhost:${this.port}/api/lists`);
    });
  }
}