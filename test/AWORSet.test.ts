import { AWORSet } from '../src/crdt/AWORSet';
import { ShoppingListItem } from '../src/shared/types';

describe('AWORSet', () => {
  let set1: AWORSet;
  let set2: AWORSet;

  beforeEach(() => {
    set1 = new AWORSet('node1');
    set2 = new AWORSet('node2');
  });

  test('should add item and generate ID', () => {
    const itemId = set1.add({
      listId: 'list1',
      name: 'Milk',
      quantity: 2,
      acquired: 0,
      checked: false
    });

    expect(itemId).toBeDefined();
    expect(set1.has(itemId)).toBe(true);
    expect(set1.getAll()).toHaveLength(1);
  });

  test('should remove item locally', () => {
    const itemId = set1.add({
      listId: 'list1',
      name: 'Milk',
      quantity: 2,
      acquired: 0,
      checked: false
    });

    // Remove should work and item should be gone from local view
    const removed = set1.remove(itemId);
    expect(removed).toBe(true);
    
    // Locally, the item should not be visible immediately after removal
    expect(set1.has(itemId)).toBe(false);
    expect(set1.get(itemId)).toBeUndefined();
  });

  test('should handle remove and then merge with other replica', () => {
    const itemId = set1.add({
      listId: 'list1',
      name: 'Milk',
      quantity: 2,
      acquired: 0,
      checked: false
    });

    // Sync to set2
    set2.merge(set1);

    // set1 removes the item locally
    set1.remove(itemId);
    expect(set1.has(itemId)).toBe(false); // Gone from local view

    // set2 still has the item and updates it
    set2.updateItem(itemId, { quantity: 5 });
    expect(set2.has(itemId)).toBe(true);

    // Merge - add should win, so item should exist in both
    set1.merge(set2);
    set2.merge(set1);

    expect(set1.has(itemId)).toBe(true); // Should be back due to add-wins
    expect(set2.has(itemId)).toBe(true);
  });



  test('should merge sets correctly', () => {
    const item1Id = set1.add({
      listId: 'list1',
      name: 'Milk',
      quantity: 2,
      acquired: 0,
      checked: false
    });

    const item2Id = set2.add({
      listId: 'list1',
      name: 'Bread',
      quantity: 1,
      acquired: 0,
      checked: false
    });

    set1.merge(set2);

    expect(set1.has(item1Id)).toBe(true);
    expect(set1.has(item2Id)).toBe(true);
    expect(set1.getAll()).toHaveLength(2);
  });

  test('should handle add-wins in concurrent add/remove', () => {
    // Add item to set1
    const itemId = set1.add({
      listId: 'list1',
      name: 'Milk',
      quantity: 2,
      acquired: 0,
      checked: false
    });

    // Sync set2 with set1 (both have the item now)
    set2.merge(set1);
    expect(set2.has(itemId)).toBe(true);

    // Simulate network partition: both nodes operate independently
    set1.remove(itemId); // Node1 removes the item
    
    // Node2 doesn't know about the removal and updates the item
    const updateSuccess = set2.updateItem(itemId, { quantity: 5 });
    expect(updateSuccess).toBe(true); // Should succeed because set2 still has the item

    // Network heals - merge both ways
    set1.merge(set2); // set1 gets set2's state
    set2.merge(set1); // set2 gets set1's state (including the removal)

    // CRITICAL: Add-wins means the item should exist because:
    // - There are add tags from the original add
    // - The remove only counters SOME of the add tags
    // - Any unmatched add tag means the item exists
    expect(set1.has(itemId)).toBe(true);
    expect(set2.has(itemId)).toBe(true);
    
    // The update should be preserved
    const item1 = set1.get(itemId);
    const item2 = set2.get(itemId);
    expect(item1?.quantity).toBe(5);
    expect(item2?.quantity).toBe(5);
  });

  test('should get items by list', () => {
    set1.add({
      listId: 'list1',
      name: 'Milk',
      quantity: 2,
      acquired: 0,
      checked: false
    });

    set1.add({
      listId: 'list2',
      name: 'Bread',
      quantity: 1,
      acquired: 0,
      checked: false
    });

    const list1Items = set1.getByList('list1');
    expect(list1Items).toHaveLength(1);
    expect(list1Items[0].name).toBe('Milk');
  });

  test('should preserve item properties during merge', () => {
    const itemId = set1.add({
      listId: 'list1',
      name: 'Milk',
      quantity: 2,
      acquired: 0,
      checked: false
    });

    set1.updateItem(itemId, { quantity: 5 });
    set2.merge(set1);

    const itemInSet2 = set2.get(itemId);
    expect(itemInSet2?.quantity).toBe(5);
    expect(itemInSet2?.name).toBe('Milk');
    expect(itemInSet2?.listId).toBe('list1');
  });
  describe('AWORSet edge cases', () => {
  let set1: AWORSet;
  let set2: AWORSet;

  beforeEach(() => {
    set1 = new AWORSet('node1');
    set2 = new AWORSet('node2');
  });

  test('should handle multiple add tags for the same item', () => {
    // Add the same logical item twice on the same node
    const itemId1 = set1.add({ listId: 'list1', name: 'Milk', quantity: 2, acquired: 0, checked: false });
    const itemId2 = set1.add({ listId: 'list1', name: 'Milk', quantity: 2, acquired: 0, checked: false });

    expect(itemId1).not.toBe(itemId2); // Unique IDs
    expect(set1.getAll()).toHaveLength(2);

    // Remove only one tag
    set1.remove(itemId1);
    expect(set1.has(itemId1)).toBe(false);
    expect(set1.has(itemId2)).toBe(true); // The other tag still exists
  });

  test('merges should be idempotent', () => {
    const itemId = set1.add({ listId: 'list1', name: 'Bread', quantity: 1, acquired: 0, checked: false });

    set2.merge(set1);
    const beforeMerge = set2.getAll();

    // Merge again
    set2.merge(set1);
    const afterMerge = set2.getAll();

    expect(afterMerge).toEqual(beforeMerge); // No duplication or changes
  });

  test('concurrent adds of the same logical item', () => {
    const itemId1 = set1.add({ listId: 'list1', name: 'Eggs', quantity: 12, acquired: 0, checked: false });
    const itemId2 = set2.add({ listId: 'list1', name: 'Eggs', quantity: 12, acquired: 0, checked: false });

    // Merge both ways
    set1.merge(set2);
    set2.merge(set1);

    expect(set1.has(itemId1)).toBe(true);
    expect(set1.has(itemId2)).toBe(true);
    expect(set1.getAll()).toHaveLength(2);

    expect(set2.has(itemId1)).toBe(true);
    expect(set2.has(itemId2)).toBe(true);
    expect(set2.getAll()).toHaveLength(2);
  });

  test('removing already removed item does not resurrect it', () => {
    const itemId = set1.add({ listId: 'list1', name: 'Butter', quantity: 1, acquired: 0, checked: false });

    // Remove locally
    set1.remove(itemId);
    expect(set1.has(itemId)).toBe(false);

    // Remove again (should be safe)
    const removedAgain = set1.remove(itemId);
    expect(removedAgain).toBe(false); // Nothing to remove
    expect(set1.has(itemId)).toBe(false);
  });
});

});
// file content end