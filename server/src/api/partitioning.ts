import crypto from 'crypto';

/**
 * Hash any key (e.g. listId) into a totally ordered identifier space.
 * Uses SHA-1, as in Amazon Dynamo.
 */
export function hashKey(key: string): bigint {
  return BigInt(
    '0x' + crypto.createHash('sha1').update(key).digest('hex')
  );
}

/**
 * Hash a node identifier.
 * We use the server's port as its stable identity.
 */
export function hashNode(port: number): bigint {
  return hashKey(port.toString());
}