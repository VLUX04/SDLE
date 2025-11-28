import express from 'express';
import { join } from 'path';
import { fileURLToPath } from 'url';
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
    this.app.use(express.static('../../public/dist'));

    // CORS
    this.app.use((req, res, next) => {
      res.header('Access-Control-Allow-Origin', '*');
      res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
      next();
    });
  }

  private async initializeManager(): Promise<void> {
    await this.listManager.initialize();
  }

  private setupRoutes(): void {
    // Create list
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

    // Get list with items
    this.app.get('/api/lists/:listId', async (req, res) => {
      try {
        const list = await this.listManager.getList(req.params.listId);
        if (!list) return res.status(404).json({ error: 'List not found' });

        res.json(list);
      } catch (error) {
        console.error('Error getting list:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Add item
    this.app.post('/api/lists/:listId/items', async (req, res) => {
      try {
        const { name, description, category, quantity } = req.body;

        if (!name) {
          return res.status(400).json({ error: 'Item name required' });
        }

        const item = await this.listManager.addItemToList(req.params.listId, {
          name,
          description,
          category,
          quantity
        });

        if (!item) return res.status(404).json({ error: 'List not found' });

        res.json(item);
      } catch (error) {
        console.error('Error adding item:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Update item
    this.app.put('/api/items/:itemId', async (req, res) => {
      try {
        const updates = req.body;

        const item = await this.listManager.updateItem(req.params.itemId, updates);
        if (!item) return res.status(404).json({ error: 'Item not found' });

        res.json(item);
      } catch (error) {
        console.error('Error updating item:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Toggle check
    this.app.patch('/api/items/:itemId/toggle', async (req, res) => {
      try {
        const item = await this.listManager.toggleItemCheck(req.params.itemId);
        if (!item) return res.status(404).json({ error: 'Item not found' });

        res.json(item);
      } catch (error) {
        console.error('Error toggling item:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Update quantity
    this.app.patch('/api/items/:itemId/quantity', async (req, res) => {
      try {
        const { quantity, acquired } = req.body;

        if (quantity === undefined) {
          return res.status(400).json({ error: 'Quantity is required' });
        }

        const item = await this.listManager.updateItemQuantity(
          req.params.itemId,
          quantity,
          acquired
        );

        if (!item) return res.status(404).json({ error: 'Item not found' });

        res.json(item);
      } catch (error) {
        console.error('Error updating quantity:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Delete item
    this.app.delete('/api/items/:itemId', async (req, res) => {
      try {
        const success = await this.listManager.removeItemFromList(req.params.itemId);
        if (!success) return res.status(404).json({ error: 'Item not found' });

        res.json({ success: true });
      } catch (error) {
        console.error('Error deleting item:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Delete list
    this.app.delete('/api/lists/:listId', async (req, res) => {
      try {
        const success = await this.listManager.deleteList(req.params.listId);
        if (!success) return res.status(404).json({ error: 'List not found' });

        res.json({ success: true });
      } catch (error) {
        console.error('Error deleting list:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // List all lists
    this.app.get('/api/lists', async (_req, res) => {
      try {
        const lists = await this.listManager.getAllLists();
        res.json(lists);
      } catch (error) {
        console.error('Error getting lists:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // All items
    this.app.get('/api/items', async (_req, res) => {
      try {
        const items = await this.listManager.getAllItems();
        res.json(items);
      } catch (error) {
        console.error('Error getting items:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Health check
    this.app.get('/api/health', (_req, res) => {
      res.json({
        status: 'OK',
        timestamp: Date.now(),
        nodeId: this.listManager['nodeId']
      });
    });

    this.app.get('*', (_req, res) => {
      res.sendFile(join(__dirname, '../../public/dist/index.html'));
    });
  }

  async start(): Promise<void> {
    await this.initializeManager();
    this.app.listen(this.port, () => {
      console.log(`Shopping List Server running on port ${this.port}`);
    });
  }

  async stop(): Promise<void> {
    await this.listManager.close();
  }
}
