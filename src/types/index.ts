export interface Item {
  id: string;
  name: string;
  description?: string;
  category?: string;
  createdAt: number;
  lastUpdated: number;
  vectorClock: { [nodeId: string]: number };
}

export interface ListItem {
  itemId: string;
  quantity: number;
  acquired: number;
  checked: boolean;
  notes?: string;
  lastUpdated: number;
  vectorClock: { [nodeId: string]: number };
}

export interface ShoppingList {
  id: string;
  name: string;
  items: { [itemId: string]: ListItem }; // Agora referencia items por ID
  createdAt: number;
  lastUpdated: number;
  vectorClock: { [nodeId: string]: number };
}

export interface Operation {
  type: 'ADD_ITEM' | 'UPDATE_ITEM' | 'REMOVE_ITEM' | 'TOGGLE_CHECK' | 'CREATE_ITEM';
  listId: string;
  itemId?: string;
  data?: Partial<Item> | Partial<ListItem>;
  timestamp: number;
  nodeId: string;
  vectorClock: { [nodeId: string]: number };
}