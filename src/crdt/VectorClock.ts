export class VectorClock {
  private clocks: { [nodeId: string]: number };

  constructor(initialState: { [nodeId: string]: number } = {}) {
    this.clocks = { ...initialState };
  }

  increment(nodeId: string): void {
    if (!this.clocks[nodeId]) {
      this.clocks[nodeId] = 0;
    }
    this.clocks[nodeId]++;
  }

  merge(other: VectorClock): void {
    for (const [nodeId, counter] of Object.entries(other.clocks)) {
      const currentCounter = this.clocks[nodeId] || 0;
      this.clocks[nodeId] = Math.max(currentCounter, counter);
    }
  }

  compare(other: VectorClock): 'BEFORE' | 'AFTER' | 'CONCURRENT' | 'EQUAL' {
    let allLessOrEqual = true;
    let allGreaterOrEqual = true;
    let hasLess = false;
    let hasGreater = false;

    const allNodes = new Set([
      ...Object.keys(this.clocks),
      ...Object.keys(other.clocks)
    ]);

    for (const nodeId of allNodes) {
      const a = this.clocks[nodeId] || 0;
      const b = other.clocks[nodeId] || 0;

      if (a < b) {
        allGreaterOrEqual = false;
        hasLess = true;
      } else if (a > b) {
        allLessOrEqual = false;
        hasGreater = true;
      }
    }

    if (allLessOrEqual && !allGreaterOrEqual) return 'BEFORE';
    if (allGreaterOrEqual && !allLessOrEqual) return 'AFTER';
    if (hasLess && hasGreater) return 'CONCURRENT';
    return 'EQUAL';
  }

  toObject(): { [nodeId: string]: number } {
    return { ...this.clocks };
  }

  clone(): VectorClock {
    return new VectorClock(this.clocks);
  }
}