import { ShoppingListServer } from './server';
import cloudConfig from './cloudConfig.json';
import { hashKey, hashNode } from './partitioning';
import { VectorClock } from '../crdt/VectorClock';

interface Node {
  server: ShoppingListServer;
  port: number;
}

interface RingNode {
  port: number;
  hash: bigint;
}

/**
 * Manages the distributed cloud infrastructure using Dynamo-style architecture.
 * Creates a hash ring of storage nodes with configurable replication factor (N=3).
 */
export class ShoppingListCloud {
  private nodes: Node[] = [];
  private ring: RingNode[] = [];
  private replicaCount = 3;
  private R: number;
  private W: number;

  constructor() {
    this.W = Math.ceil(this.replicaCount / 2);
    this.R = Math.ceil(this.replicaCount / 2);
    this.initializeNodes();
    this.initializeRing();
  }

  private initializeNodes() {
    for (let i = 0; i < cloudConfig.numServers; i++) {
      const port = cloudConfig.servers[i];
      const node = new ShoppingListServer(port);
      this.nodes.push({ server: node, port });
    }
  }

  private initializeRing() {
    this.ring = this.nodes
      .map(node => ({ port: node.port, hash: hashNode(node.port) }))
      .sort((a, b) => (a.hash < b.hash ? -1 : 1));

    console.log(
      'Consistent Hash Ring:',
      this.ring.map(n => `${n.port}:${n.hash.toString().slice(0, 6)}`).join(' -> ')
    );
  }

  public getReplicas(key: string): number[] {
    if (this.ring.length === 0) throw new Error('Hash ring not initialized');

    const keyHash = hashKey(key);
    let idx = this.ring.findIndex(n => n.hash >= keyHash);
    if (idx === -1) idx = 0;

    const replicas: number[] = [];
    for (let i = 0; i < this.replicaCount; i++) {
      replicas.push(this.ring[(idx + i) % this.ring.length].port);
    }

    return replicas;
  }

  public async quorumWrite(update: any, key: string): Promise<boolean> {
    const replicaPorts = this.getReplicas(key);
    let successCount = 0;

    await Promise.all(
      replicaPorts.map(async port => {
        try {
          const node = this.nodes.find(n => n.port === port)?.server;
          if (!node) throw new Error(`Node ${port} not found`);

          await node.applyRemoteUpdate(update);
          successCount++;
        } catch {
        }
      })
    );

    return successCount >= this.W;
  }

  public async quorumRead(key: string, type: 'list' | 'item') {
    const replicaPorts = this.getReplicas(key);
    const responses: any[] = [];

    for (const port of replicaPorts) {
      try {
        const node = this.nodes.find(n => n.port === port)?.server;
        if (!node) continue;

        const value = await node.getRemoteValue(key, type);
        if (value) responses.push(value);
      } catch {}
      if (responses.length >= this.R) break;
    }

    if (responses.length === 0) return null;

    let mergedValue = responses[0];
    const mergedClock = new VectorClock();
    mergedClock.fromString(mergedValue.vectorClock);

    for (let i = 1; i < responses.length; i++) {
      const otherClock = new VectorClock();
      otherClock.fromString(responses[i].vectorClock);

      const cmp = mergedClock.compare(otherClock);
      if (cmp === 'before' || cmp === 'concurrent') {
        mergedValue = responses[i];
      }

      mergedClock.merge(otherClock);
    }

    mergedValue.vectorClock = mergedClock.toString();
    return mergedValue;
  }

  public async startCloud() {
    for (const node of this.nodes) {
      await node.server.start();
      console.log(`Node running at http://localhost:${node.port}`);
    }

    await this.initializeMessaging();
  }

  private async initializeMessaging() {
    const total = this.nodes.length;
    const coordinatorPort = cloudConfig.coordinator.zmqPort;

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
        neighborZmqPorts.push(httpPort + cloudConfig.storage.zmqPortOffset);
      }

      const repPort = node.port + cloudConfig.storage.zmqPortOffset;
      console.log(
        `Node ${node.port}: ZMQ REP on ${repPort}, connecting to ZMQ ports ${neighborZmqPorts.join(', ')}`
      );

      await node.server.initMessaging(repPort, neighborZmqPorts, coordinatorPort);
    }
  }
}
