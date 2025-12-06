import express from 'express';
import { join } from 'path';
import { ShoppingListManager } from '../storage/ShoppingListManager';
import { SQLiteStore } from '../storage/SQLiteStore';
import { Request, Reply } from 'zeromq';
import path from 'path';
import fs from 'fs';

export class ShoppingListServer {
  private app: express.Application;
  private listManager: ShoppingListManager;
  private port: number;
  private dbFile: string;
  private repSocket!: Reply;
  private reqSockets: Map<number, Request> = new Map();

  constructor(port: number = 3000) {
    this.app = express();
    this.port = port;
      const dbFolder = path.join(__dirname, '../../database/servers');
    if (!fs.existsSync(dbFolder)) fs.mkdirSync(dbFolder, { recursive: true });
    this.dbFile = path.join(dbFolder, `${port}.db`);

    const store = new SQLiteStore(this.dbFile);
    this.listManager = new ShoppingListManager(undefined, store);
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
    // Health check
    this.app.get('/api/health', (_req, res) => {
      res.json({
        status: 'OK',
        timestamp: Date.now(),
        nodeId: this.listManager['nodeId'],
      });
    });

    // Create list
    this.app.post('/api/lists', async (req, res) => {
      try {
        const { name, id } = req.body;
        if (!name) return res.status(400).json({ error: 'List name is required' });

        // Check if list with this ID already exists
        if (id) {
          const existing = await this.listManager.getList(id);
          if (existing) {
            return res.status(409).json({ error: 'List already exists', list: existing });
          }
        }

        const list = await this.listManager.createList(name, id);
        console.log(`✅ Created list: ${name} (${list.id})`);

        // Send the complete list object for syncing
        await this.sendUpdateToNeighbors({type: 'CREATE_LIST', list: {...list, items: []}}).catch(err => console.error(err));
        
        res.status(201).json(list);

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
        const { name, description, category, quantity, id } = req.body;
        if (!name) return res.status(400).json({ error: 'Item name required' });

        // Check if item with this ID already exists
        if (id) {
          const existing = await this.listManager.getItem(id);
          if (existing) {
            return res.status(409).json({ error: 'Item already exists', item: existing });
          }
        }

        const item = await this.listManager.addItemToList(req.params.listId, {
          id,
          name,
          description,
          category,
          quantity,
        });

        if (!item) return res.status(404).json({ error: 'List not found' });
        console.log(`✅ Added item: ${name} (${item.id}) to list ${req.params.listId}`);
        await this.sendUpdateToNeighbors({ type: 'ADD_ITEM', item }).catch(err => console.error(err));
        res.status(201).json(item);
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
        await this.sendUpdateToNeighbors({ type: 'UPDATE_ITEM', item }).catch(err => console.error(err));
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
        console.log(`✅ Toggled item: ${item.name} -> ${item.checked ? 'checked' : 'unchecked'} (${req.params.itemId})`);
        await this.sendUpdateToNeighbors({ type: 'TOGGLE_CHECK', item }).catch(err => console.error(err));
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
        if (quantity === undefined) return res.status(400).json({ error: 'Quantity is required' });

        const item = await this.listManager.updateItemQuantity(req.params.itemId, quantity, acquired);
        if (!item) return res.status(404).json({ error: 'Item not found' });
        await this.sendUpdateToNeighbors({ type: 'UPDATE_QUANTITY', item }).catch(err => console.error(err));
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
        console.log(`✅ Deleted item: ${req.params.itemId}`);
        await this.sendUpdateToNeighbors({ type: 'REMOVE_ITEM', itemId: req.params.itemId }).catch(err => console.error(err));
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
        await this.sendUpdateToNeighbors({ type: 'DELETE_LIST', listId: req.params.listId }).catch(err => console.error(err));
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

    // List all items
    this.app.get('/api/items', async (_req, res) => {
      try {
        const items = await this.listManager.getAllItems();
        res.json(items);
      } catch (error) {
        console.error('Error getting items:', error);
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Serve front-end
    this.app.get('*', (_req, res) => {
      res.sendFile(join(__dirname, '../../public/dist/index.html'));
    });
  }

  public async start(): Promise<void> {
    await this.initializeManager();
    this.app.listen(this.port, () => {
      console.log(`Shopping List Server running on port ${this.port}`);
    });
  }

  public async stop(): Promise<void> {
    await this.listManager.close();
  }

  // ZeroMQ REP/REQ Messaging 

  public async initMessaging(repPort: number, neighborPorts: number[]) {
    this.repSocket = new Reply();
    await this.repSocket.bind(`tcp://127.0.0.1:${repPort}`);
    this.listenForRequests();

    for (const port of neighborPorts) {
      const req = new Request();
      await req.connect(`tcp://127.0.0.1:${port}`);
      this.reqSockets.set(port, req);
    }
    console.log(`tcp://127.0.0.1:${repPort}`);
  }
  
  private async listenForRequests() {
    for await (const [msg] of this.repSocket) {
      try {
        const update = JSON.parse(msg.toString());
        await this.listManager.syncWithOtherManager(update);
        await this.repSocket.send(JSON.stringify({ status: 'ok' }));
      } catch (err) {
        console.error('Error handling neighbor request:', err);
        await this.repSocket.send(JSON.stringify({ status: 'error', error: (err as Error).message }));
      }
    }
  }

  public async sendUpdateToNeighbors(update: any): Promise<void> {
    const timeout = (ms: number) =>
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Timeout')), ms));

    for (const [port, reqSocket] of this.reqSockets) {
      (async () => {
        try {
          await Promise.race([reqSocket.send(JSON.stringify(update)), timeout(500)]);
          await Promise.race([reqSocket.receive(), timeout(500)]);
        } catch (err) {
          console.error(`Failed to send update to neighbor ${port}:`, err);
        }
      })();
    }
  }
}
//lazy pirate pattern