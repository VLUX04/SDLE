import { CoordinatorServer } from './coordinator';
import { ShoppingListCloud } from './cloud';
import cloudConfig from './cloudConfig.json';

// Create cloud instance with storage nodes
const cloud = new ShoppingListCloud();

// Create coordinator and link it to the cloud
const coordinator = new CoordinatorServer(cloudConfig.coordinator.httpPort, cloud);

// Start cloud nodes first, then coordinator
cloud.startCloud().then(async () => {
  console.log('✅ Cloud started with all storage nodes');
  await coordinator.start();
  console.log(`✅ Coordinator ready for SSE and quorum operations on port ${cloudConfig.coordinator.httpPort}`);
  console.log(`📨 Listening for gossip from storage nodes on port ${cloudConfig.coordinator.zmqPort}`);
}).catch(err => {
  console.error('Failed to start cloud/coordinator:', err);
  process.exit(1);
});

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\nReceived SIGINT, shutting down coordinator...');
  await coordinator.stop();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\nReceived SIGTERM, shutting down coordinator...');
  await coordinator.stop();
  process.exit(0);
});
