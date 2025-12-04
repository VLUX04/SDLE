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
      const neighborZmqPorts: number[] = [];

      const neighborHttpPorts: number[] = [];
      for (let j = 1; j <= n; j++) {
        neighborHttpPorts.push(cloudConfig.servers[(i + j) % total]);
        neighborHttpPorts.push(cloudConfig.servers[(i - j + total) % total]);
      }

      for (const httpPort of neighborHttpPorts) {
        neighborZmqPorts.push(httpPort + 1000);
      }

      const repPort = node.port + 1000;
      
      console.log(`  Node ${node.port}: ZMQ REP on ${repPort}, connecting to ZMQ ports ${neighborZmqPorts.join(', ')}`);
      await node.server.initMessaging(repPort, neighborZmqPorts);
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