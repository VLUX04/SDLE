import { VectorClock } from '../src/crdt/VectorClock';

describe('VectorClock', () => {
  let clock: VectorClock;

  beforeEach(() => {
    clock = new VectorClock();
  });

  test('should initialize with empty clocks', () => {
    expect(clock.toString()).toBe('{}');
  });

  test('should increment node counter', () => {
    clock.increment('node1');
    expect(clock.toString()).toBe('{"node1":1}');
    
    clock.increment('node1');
    expect(clock.toString()).toBe('{"node1":2}');
  });

  test('should increment different nodes independently', () => {
    clock.increment('node1');
    clock.increment('node2');
    clock.increment('node1');
    
    const parsed = JSON.parse(clock.toString());
    expect(parsed.node1).toBe(2);
    expect(parsed.node2).toBe(1);
  });

  test('should merge clocks correctly', () => {
    const clock1 = new VectorClock();
    const clock2 = new VectorClock();
    
    clock1.increment('node1');
    clock1.increment('node1');
    clock1.increment('node2');
    
    clock2.increment('node2');
    clock2.increment('node2');
    clock2.increment('node3');
    
    clock1.merge(clock2);
    
    const parsed = JSON.parse(clock1.toString());
    expect(parsed.node1).toBe(2);
    expect(parsed.node2).toBe(2); // Takes max(1, 2)
    expect(parsed.node3).toBe(1);
  });

  describe('compare', () => {
    test('should return equal for identical clocks', () => {
      const clock1 = new VectorClock();
      const clock2 = new VectorClock();
      
      clock1.increment('node1');
      clock2.increment('node1');
      
      expect(clock1.compare(clock2)).toBe('equal');
    });

    test('should return before when strictly smaller', () => {
      const clock1 = new VectorClock();
      const clock2 = new VectorClock();
      
      clock1.increment('node1'); // {node1:1}
      clock2.increment('node1'); // {node1:1}
      clock2.increment('node1'); // {node1:2}
      
      expect(clock1.compare(clock2)).toBe('before');
    });

    test('should return after when strictly larger', () => {
      const clock1 = new VectorClock();
      const clock2 = new VectorClock();
      
      clock1.increment('node1');
      clock1.increment('node1'); // {node1:2}
      clock2.increment('node1'); // {node1:1}
      
      expect(clock1.compare(clock2)).toBe('after');
    });

    test('should return concurrent for divergent updates', () => {
      const clock1 = new VectorClock();
      const clock2 = new VectorClock();
      
      clock1.increment('node1'); // {node1:1}
      clock2.increment('node2'); // {node2:1}
      
      expect(clock1.compare(clock2)).toBe('concurrent');
    });

    test('should handle mixed convergent and divergent', () => {
      const clock1 = new VectorClock();
      const clock2 = new VectorClock();
      
      clock1.increment('node1'); // {node1:1}
      clock1.increment('node2'); // {node1:1, node2:1}
      
      clock2.increment('node1'); // {node1:1}
      clock2.increment('node3'); // {node1:1, node3:1}
      
      expect(clock1.compare(clock2)).toBe('concurrent');
    });
  });

  test('should clone correctly', () => {
    clock.increment('node1');
    clock.increment('node2');
    
    const clone = clock.clone();
    expect(clone.toString()).toBe(clock.toString());
    
    // Ensure deep copy
    clock.increment('node1');
    expect(clone.toString()).not.toBe(clock.toString());
  });

  test('should serialize and deserialize correctly', () => {
    clock.increment('node1');
    clock.increment('node2');
    clock.increment('node1');
    
    const serialized = clock.toString();
    const newClock = new VectorClock();
    newClock.fromString(serialized);
    
    expect(newClock.toString()).toBe(serialized);
    expect(newClock.compare(clock)).toBe('equal');
  });
});