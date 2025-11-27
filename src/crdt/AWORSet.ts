// file name: src/AWORSet.ts
// file content begin
import { ShoppingListItem } from '../shared/types';

export class AWORSet {
  private elements: Map<string, ShoppingListItem>;
  private addSet: Map<string, Set<string>>;
  private removeSet: Map<string, Set<string>>;
  private nodeId: string;
  private operationCounter: number;
  private localRemovals: Set<string>; // Track local removals for immediate visibility

  constructor(nodeId: string) {
    this.elements = new Map();
    this.addSet = new Map();
    this.removeSet = new Map();
    this.nodeId = nodeId;
    this.operationCounter = 0;
    this.localRemovals = new Set();
  }

  add(itemData: Omit<ShoppingListItem, 'id' | 'createdAt' | 'lastUpdated' | 'vectorClock'>): string {
    const itemId = `${this.nodeId}:${Date.now()}:${Math.random().toString(36).substring(2, 11)}`;
    this.operationCounter++;
    const uniqueTag = `${this.nodeId}:${Date.now()}:${this.operationCounter}:${Math.random().toString(36).substring(2, 6)}`;

    const item: ShoppingListItem = {
      ...itemData,
      id: itemId,
      createdAt: Date.now(),
      lastUpdated: Date.now(),
      vectorClock: { [this.nodeId]: Date.now() }
    };

    this.elements.set(itemId, item);
    
    // Initialize add set for this item
    if (!this.addSet.has(itemId)) {
      this.addSet.set(itemId, new Set());
    }
    this.addSet.get(itemId)!.add(uniqueTag);
    
    // Clear remove set and local removal when adding (we're re-adding the item)
    this.removeSet.delete(itemId);
    this.localRemovals.delete(itemId);

    console.log(`➕ Added item ${itemId} with tag: ${uniqueTag}`);

    return itemId;
  }

  remove(itemId: string): boolean {
    // Return false if item is already removed locally or doesn't exist
    if (!this.elements.has(itemId) || this.localRemovals.has(itemId)) return false;

    this.operationCounter++;
    const uniqueTag = `${this.nodeId}:${Date.now()}:${this.operationCounter}:${Math.random().toString(36).substring(2, 6)}`;

    // Add to remove set
    if (!this.removeSet.has(itemId)) {
      this.removeSet.set(itemId, new Set());
    }
    this.removeSet.get(itemId)!.add(uniqueTag);

    // Mark as locally removed for immediate visibility
    this.localRemovals.add(itemId);

    console.log(`➖ Removed item ${itemId} with tag: ${uniqueTag}`);

    return true;
  }

  updateItem(itemId: string, updates: Partial<Omit<ShoppingListItem, 'id' | 'listId' | 'createdAt' | 'vectorClock'>>): boolean {
    // Only update if item exists in our local view (not locally removed)
    if (!this.elements.has(itemId) || this.localRemovals.has(itemId)) return false;

    const item = this.elements.get(itemId)!;
    const updatedItem: ShoppingListItem = {
      ...item,
      ...updates,
      lastUpdated: Date.now(),
      vectorClock: {
        ...item.vectorClock,
        [this.nodeId]: Date.now()
      }
    };

    this.elements.set(itemId, updatedItem);
    console.log(`✏️ Updated item ${itemId}:`, updates);
    return true;
  }

  get(itemId: string): ShoppingListItem | undefined {
    if (this.localRemovals.has(itemId) || !this.elements.has(itemId)) {
      return undefined;
    }
    return this.elements.get(itemId);
  }

  getAll(): ShoppingListItem[] {
    const result: ShoppingListItem[] = [];
    for (const [itemId, item] of this.elements) {
      if (!this.localRemovals.has(itemId)) {
        result.push(item);
      }
    }
    return result;
  }

  getByList(listId: string): ShoppingListItem[] {
    return this.getAll().filter(item => item.listId === listId);
  }

  has(itemId: string): boolean {
    const hasItem = this.elements.has(itemId) && !this.localRemovals.has(itemId);
    return hasItem;
  }

  merge(other: AWORSet): void {
    // Clear local removals on merge (they're only for local visibility)
    this.localRemovals.clear();

    // 1. Merge add sets (take union)
    for (const [itemId, otherAddTags] of other.addSet) {
      if (!this.addSet.has(itemId)) {
        this.addSet.set(itemId, new Set());
      }
      const ourAddTags = this.addSet.get(itemId)!;
      for (const tag of otherAddTags) {
        ourAddTags.add(tag);
      }
    }

    // 2. Merge remove sets (take union)
    for (const [itemId, otherRemoveTags] of other.removeSet) {
      if (!this.removeSet.has(itemId)) {
        this.removeSet.set(itemId, new Set());
      }
      const ourRemoveTags = this.removeSet.get(itemId)!;
      for (const tag of otherRemoveTags) {
        ourRemoveTags.add(tag);
      }
    }

    // 3. For ALL items in the combined add set, determine membership
    const allItemIds = new Set([
      ...this.addSet.keys(),
      ...other.addSet.keys()
    ]);

    for (const itemId of allItemIds) {
      const shouldExist = this.shouldExist(itemId);
      
      if (shouldExist) {
        // Item should exist - take the latest version from either set
        const ourItem = this.elements.get(itemId);
        const theirItem = other.elements.get(itemId);
        
        let itemToKeep = ourItem;
        
        if (theirItem) {
          if (!ourItem || theirItem.lastUpdated > ourItem.lastUpdated) {
            itemToKeep = theirItem;
          } else if (theirItem.lastUpdated === ourItem.lastUpdated) {
            // Tie-breaker: use nodeId
            const ourNodeId = ourItem.id.split(':')[0];
            const theirNodeId = theirItem.id.split(':')[0];
            if (theirNodeId > ourNodeId) {
              itemToKeep = theirItem;
            }
          }
        }
        
        if (itemToKeep) {
          this.elements.set(itemId, itemToKeep);
        }
      } else {
        // Item should not exist
        this.elements.delete(itemId);
        console.log(`❌ Removing item ${itemId} from elements`);
      }
    }

    // DEBUG: Log state after merge
    console.log(`After merge - ${this.nodeId}:`, {
      elements: Array.from(this.elements.keys()),
      shouldExist: Array.from(allItemIds).map(id => ({id, shouldExist: this.shouldExist(id)}))
    });
  }

  private shouldExist(itemId: string): boolean {
    const addTags = this.addSet.get(itemId);
    const removeTags = this.removeSet.get(itemId);

    console.log(`🔍 Checking shouldExist for ${itemId}:`, {
      addTags: addTags ? Array.from(addTags) : 'none',
      removeTags: removeTags ? Array.from(removeTags) : 'none'
    });

    // If no add tags, definitely doesn't exist
    if (!addTags || addTags.size === 0) {
      console.log(`❌ No add tags for ${itemId}`);
      return false;
    }

    // If no remove tags, definitely exists
    if (!removeTags || removeTags.size === 0) {
      console.log(`✅ No remove tags for ${itemId}`);
      return true;
    }

    // CRITICAL: Add-wins semantics
    // Item exists if there's AT LEAST ONE add tag that is NOT countered by a remove tag
    for (const addTag of addTags) {
      if (!removeTags.has(addTag)) {
        console.log(`✅ Add-wins: ${itemId} exists because add tag ${addTag} has no matching remove tag`);
        return true;
      } else {
        console.log(`➖ Add tag ${addTag} is countered by remove tag`);
      }
    }

    console.log(`❌ All add tags are countered by remove tags for ${itemId}`);
    return false;
  }

  getState() {
    return {
      elements: Array.from(this.elements.entries()),
      addSet: Array.from(this.addSet.entries()).map(([k, v]) => [k, Array.from(v)]),
      removeSet: Array.from(this.removeSet.entries()).map(([k, v]) => [k, Array.from(v)])
    };
  }

  setState(state: any): void {
    this.elements = new Map(state.elements);
    this.addSet = new Map(state.addSet.map(([k, v]: [string, string[]]) => [k, new Set(v)]));
    this.removeSet = new Map(state.removeSet.map(([k, v]: [string, string[]]) => [k, new Set(v)]));
    this.localRemovals.clear(); // Clear local removals on state set
  }
}
// file content end