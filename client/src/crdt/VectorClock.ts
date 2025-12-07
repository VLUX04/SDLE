export class VectorClock {
  private clocks: { [nodeId: string]: number } = {};

  increment(nodeId: string): void {
    this.clocks[nodeId] = (this.clocks[nodeId] || 0) + 1;
  }

  get(nodeId: string): number {
    return this.clocks[nodeId] || 0;
  }

  merge(other: VectorClock | { [nodeId: string]: number }): void {
    const otherClocks = other instanceof VectorClock ? other.clocks : other;
    for (const [nodeId, count] of Object.entries(otherClocks)) {
      this.clocks[nodeId] = Math.max(this.clocks[nodeId] || 0, count);
    }
  }

  compare(other: VectorClock | { [nodeId: string]: number }): 'before' | 'after' | 'concurrent' | 'equal' {
    const otherClocks = other instanceof VectorClock ? other.clocks : other;
    let thisGreater = false;
    let otherGreater = false;

    const allNodes = new Set([
      ...Object.keys(this.clocks),
      ...Object.keys(otherClocks)
    ]);

    for (const nodeId of allNodes) {
      const thisCount = this.clocks[nodeId] || 0;
      const otherCount = otherClocks[nodeId] || 0;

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
   * Check if this vector clock indicates that the update came from the specified node
   * and we already have that update (our clock for that node is >= their clock)
   */
  hasSeenUpdate(nodeId: string, otherClock: { [nodeId: string]: number }): boolean {
    const ourCount = this.clocks[nodeId] || 0;
    const theirCount = otherClock[nodeId] || 0;
    return ourCount >= theirCount;
  }

  toObject(): { [nodeId: string]: number } {
    return { ...this.clocks };
  }

  fromObject(obj: { [nodeId: string]: number }): void {
    this.clocks = { ...obj };
  }

  toString(): string {
    return JSON.stringify(this.clocks);
  }
}

export const VectorClockOps = {
  compare(
    a: { [nodeId: string]: number },
    b: { [nodeId: string]: number }
  ): 'before' | 'after' | 'concurrent' | 'equal' {
    let aGreater = false;
    let bGreater = false;

    const allNodes = new Set([...Object.keys(a), ...Object.keys(b)]);

    for (const nodeId of allNodes) {
      const aCount = a[nodeId] || 0;
      const bCount = b[nodeId] || 0;

      if (aCount > bCount) {
        aGreater = true;
      } else if (aCount < bCount) {
        bGreater = true;
      }
    }

    if (aGreater && !bGreater) return 'after';
    if (!aGreater && bGreater) return 'before';
    if (aGreater && bGreater) return 'concurrent';
    return 'equal';
  }
};
