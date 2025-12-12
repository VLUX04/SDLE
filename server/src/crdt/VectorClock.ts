/**
 * VectorClock - Server implementation
 * 
 * A vector clock is a mechanism for capturing partial ordering of events
 * in a distributed system. Each node maintains a counter, and the clock
 * tracks the latest known counter for each node.
 */
export class VectorClock {
  private clocks: { [nodeId: string]: number } = {};

  /**
   * Increment the counter for a specific node
   */
  increment(nodeId: string): void {
    this.clocks[nodeId] = (this.clocks[nodeId] || 0) + 1;
  }

  /**
   * Merge another vector clock into this one (component-wise max)
   */
  merge(other: VectorClock): void {
    for (const [nodeId, count] of Object.entries(other.clocks)) {
      this.clocks[nodeId] = Math.max(this.clocks[nodeId] || 0, count);
    }
  }

  /**
   * Compare this vector clock with another
   * Returns:
   * - 'before': this happened-before other
   * - 'after': this happened-after other
   * - 'concurrent': neither happened-before the other
   * - 'equal': both are identical
   */
  compare(other: VectorClock): 'before' | 'after' | 'concurrent' | 'equal' {
    let thisGreater = false;
    let otherGreater = false;

    const allNodes = new Set([
      ...Object.keys(this.clocks),
      ...Object.keys(other.clocks)
    ]);

    for (const nodeId of allNodes) {
      const thisCount = this.clocks[nodeId] || 0;
      const otherCount = other.clocks[nodeId] || 0;

      if (thisCount > otherCount) {
        thisGreater = true;
      } else if (thisCount < otherCount) {
        otherGreater = true;
      }
    }

    if (thisGreater && !otherGreater) return 'after';
    if (!thisGreater && otherGreater) return 'before';
    if (thisGreater && otherGreater) return 'concurrent';
    return 'equal';
  }

  /**
   * Convert to a plain object
   */
  toObject(): { [nodeId: string]: number } {
    return { ...this.clocks };
  }

  /**
   * Load from a plain object
   */
  fromObject(obj: { [nodeId: string]: number }): void {
    this.clocks = { ...obj };
  }

  /**
   * Convert to JSON string
   */
  toString(): string {
    return JSON.stringify(this.clocks);
  }

  /**
   * Load from JSON string
   */
  fromString(str: string): void {
    this.clocks = JSON.parse(str);
  }
}