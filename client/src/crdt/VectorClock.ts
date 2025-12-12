/**
 * VectorClockOps - Static utility functions for working with vector clocks as plain objects
 * The client only needs these utilities for comparing vector clocks from the server
 */
export const VectorClockOps = {
  /**
   * Compare two vector clocks represented as plain objects
   * Returns:
   * - 'before': a happened-before b
   * - 'after': a happened-after b
   * - 'concurrent': neither happened-before the other
   * - 'equal': both are identical
   */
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
