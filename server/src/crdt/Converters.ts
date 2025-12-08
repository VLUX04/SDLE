import { ShoppingListItem } from '../shared/types';
import { CRDTShoppingListItem } from './CRDTShoppingListItem';
import { LWWRegister } from './LWWRegister';
import { PNCounter } from './PNCounter';

export function dbToCRDT(item: ShoppingListItem, nodeId: string): CRDTShoppingListItem {
  const vectorClock = typeof item.vectorClock === 'string'
    ? JSON.parse(item.vectorClock)
    : item.vectorClock || {};
  return {
    id: item.id,
    listId: item.listId,
    name: new LWWRegister(item.name, nodeId),
    description: new LWWRegister(item.description || '', nodeId),
    category: new LWWRegister(item.category || '', nodeId),
    quantity: new PNCounter(nodeId, item.quantity),
    acquired: new PNCounter(nodeId, item.acquired),
    checked: new LWWRegister(item.checked, nodeId),
    notes: item.notes ? new LWWRegister(item.notes, nodeId) : undefined,
    createdAt: item.createdAt,
    lastUpdated: item.lastUpdated,
    vectorClock: vectorClock,
  };
}

export function crdtToDB(item: CRDTShoppingListItem): ShoppingListItem {
  return {
    id: item.id,
    listId: item.listId,
    name: item.name.getValue(),
    description: item.description.getValue(),
    category: item.category.getValue(),
    quantity: item.quantity.value(),
    acquired: item.acquired.value(),
    checked: item.checked.getValue(),
    notes: item.notes?.getValue(),
    createdAt: item.createdAt,
    lastUpdated: item.lastUpdated,
    vectorClock: item.vectorClock || {},
  };
}