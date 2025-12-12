import { LWWRegister } from './LWWRegister';
import { PNCounter } from './PNCounter';

export type CRDTShoppingListItem = {
  id: string;
  listId: string;
  name: LWWRegister<string>;
  quantity: PNCounter;
  acquired: PNCounter;
  checked: LWWRegister<boolean>;
  createdAt: number;
  lastUpdated: number;
  vectorClock: { [nodeId: string]: number };
};