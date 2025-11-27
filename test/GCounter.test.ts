import { GCounter } from '../src/crdt/GCounter';

describe('GCounter', () => {
  let counter1: GCounter;
  let counter2: GCounter;

  beforeEach(() => {
    counter1 = new GCounter('node1');
    counter2 = new GCounter('node2');
  });

  test('should initialize with zero', () => {
    expect(counter1.value).toBe(0);
  });

  test('should increment value', () => {
    counter1.increment(5);
    expect(counter1.value).toBe(5);
    
    counter1.increment(3);
    expect(counter1.value).toBe(8);
  });

  test('should merge counters correctly', () => {
    counter1.increment(3);
    counter2.increment(2);
    
    counter1.merge(counter2);
    
    expect(counter1.value).toBe(5);
    expect(counter2.value).toBe(2);
  });

  test('should handle bidirectional merge', () => {
    counter1.increment(4);
    counter2.increment(1);
    
    counter1.merge(counter2);
    counter2.merge(counter1);
    
    expect(counter1.value).toBe(5);
    expect(counter2.value).toBe(5);
  });

  test('should preserve state after merge', () => {
    counter1.increment(2);
    counter2.increment(3);
    
    const state1 = counter1.getState();
    const state2 = counter2.getState();
    
    counter1.merge(counter2);
    
    // Original counters should not be modified by merge
    expect(state1).toEqual([['node1', 2]]);
    expect(state2).toEqual([['node2', 3]]);
  });

  test('should handle multiple increments from same node', () => {
    counter1.increment(1);
    counter1.increment(2);
    counter1.increment(3);
    
    expect(counter1.value).toBe(6);
  });

  test('should get and set state', () => {
    counter1.increment(5);
    const state = counter1.getState();
    
    const newCounter = new GCounter('node3');
    newCounter.setState(state);
    
    expect(newCounter.value).toBe(5);
  });
});
// file content end