import { ShoppingListServer } from './server';
import cloudConfig from './cloudConfig.json';

interface Node {
  server: ShoppingListServer;
  port: number;
}

export class ShoppingListCloud {
  private nodes: Node[] = [];

  constructor() {
    this.initializeNodes();
  }

  private initializeNodes() {
    for (let i = 0; i < cloudConfig.numServers; i++) {
      const port = cloudConfig.servers[i];
      const node = new ShoppingListServer(port);
      this.nodes.push({ server: node, port });
    }
  }

  private async initializeMessaging() {
    const total = this.nodes.length;

    for (let i = 0; i < total; i++) {
      const node = this.nodes[i];
      const n = cloudConfig.neighbors;
      const neighborPorts: number[] = [];

      for (let j = 1; j <= n; j++) {
        neighborPorts.push(cloudConfig.servers[(i + j) % total]);
        neighborPorts.push(cloudConfig.servers[(i - j + total) % total]);
      }
      const repPort = node.port + 1000;
      await node.server.initMessaging(repPort, neighborPorts);
    }
  }

  public async startCloud() {
    for (const node of this.nodes) {
      await node.server.start();
      console.log(`Node running at http://localhost:${node.port}`);
    }

    await this.initializeMessaging();
  }
}