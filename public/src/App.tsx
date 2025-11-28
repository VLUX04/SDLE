import React, { useState,  useCallback, useEffect } from 'react';

// frontend/src/App.tsx
interface ShoppingListItem {
  id: string;
  listId: string;
  name: string;
  quantity: number;
  acquired: number;
  checked: boolean;
  description?: string;
  category?: string;
  notes?: string;
  createdAt: number;
  lastUpdated: number;
  vectorClock: { [nodeId: string]: number };
}

interface ShoppingList {
  id: string;
  name: string;
  items: ShoppingListItem[];
  createdAt: number;
  lastUpdated: number;
  vectorClock: { [nodeId: string]: number };
}

const App: React.FC = () => {
  const [currentList, setCurrentList] = useState<ShoppingList | null>(null);
  const [listName, setListName] = useState('');
  const [listIdInput, setListIdInput] = useState('');
  const [itemName, setItemName] = useState('');
  const [itemQuantity, setItemQuantity] = useState(1);
  const [allListsDebug, setAllListsDebug] = useState('');
  const API_URL = '/api/lists';

  const loadList = useCallback(async (id: string) => {
    if (!id) return;
    try {
      const res = await fetch(`${API_URL}/${id}`);
      if (!res.ok) {
        alert('List not found');
        setCurrentList(null);
        return;
      }
      const list: ShoppingList = await res.json();
      setCurrentList(list);
    } catch (error) {
      console.error('Error loading list:', error);
      alert('Error loading list');
    }
  }, []);

  const createList = async () => {
    if (!listName) return alert('Enter list name');

    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: listName })
      });
      const list: ShoppingList = await res.json();
      setCurrentList(list);
      setListName('');
    } catch (error) {
      console.error('Error creating list:', error);
      alert('Error creating list');
    }
  };

  const loadListHandler = () => {
    loadList(listIdInput);
  };

  const addItem = async () => {
    if (!currentList) return;
    if (!itemName) return alert('Enter item name');

    try {
      await fetch(`${API_URL}/${currentList.id}/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: itemName, quantity: itemQuantity })
      });

      setItemName('');
      setItemQuantity(1);
      await loadList(currentList.id);
    } catch (error) {
      console.error('Error adding item:', error);
    }
  };

  const toggleItem = async (itemId: string) => {
    if (!currentList) return;
    try {
      await fetch(`/api/items/${itemId}/toggle`, { method: 'PATCH' });
      await loadList(currentList.id);
    } catch (error) {
      console.error('Error toggling item:', error);
    }
  };

  const removeItem = async (itemId: string) => {
    if (!currentList) return;
    try {
      await fetch(`/api/items/${itemId}`, { method: 'DELETE' });
      await loadList(currentList.id);
    } catch (error) {
      console.error('Error removing item:', error);
    }
  };

  const getAllLists = async () => {
    try {
      const res = await fetch(API_URL);
      const data = await res.json();
      setAllListsDebug(JSON.stringify(data, null, 2));
    } catch (error) {
      console.error('Error fetching all lists:', error);
      setAllListsDebug('Error fetching data');
    }
  };

  useEffect(() => {
    console.log("App mounted — calling getAllLists");
    (async () => { await getAllLists(); })();
  }, []);

  return (
    <div className="container mx-auto p-4 max-w-4xl">
      <h1 className="text-3xl font-bold mb-6 text-indigo-700">🛒 Shopping List App (React + Tailwind)</h1>

      {/* Create New List Section */}
      <div className="bg-white shadow-lg rounded-lg p-6 mb-8 border border-gray-200">
        <h2 className="text-2xl font-semibold mb-4 text-indigo-600">Create New List</h2>
        <div className="flex space-x-2">
          <input
            type="text"
            id="listName"
            placeholder="List name"
            value={listName}
            onChange={(e) => setListName(e.target.value)}
            className="flex-grow p-2 border border-gray-300 rounded-md focus:ring-indigo-500 focus:border-indigo-500"
          />
          <button
            onClick={createList}
            className="bg-indigo-500 hover:bg-indigo-600 text-white font-medium py-2 px-4 rounded-md transition duration-150 ease-in-out"
          >
            Create List
          </button>
        </div>
      </div>

      {/* Load Existing List Section */}
      <div className="bg-white shadow-lg rounded-lg p-6 mb-8 border border-gray-200">
        <h2 className="text-2xl font-semibold mb-4 text-indigo-600">Load Existing List</h2>
        <div className="flex space-x-2">
          <input
            type="text"
            id="listId"
            placeholder="List ID"
            value={listIdInput}
            onChange={(e) => setListIdInput(e.target.value)}
            className="flex-grow p-2 border border-gray-300 rounded-md focus:ring-indigo-500 focus:border-indigo-500"
          />
          <button
            onClick={loadListHandler}
            className="bg-green-500 hover:bg-green-600 text-white font-medium py-2 px-4 rounded-md transition duration-150 ease-in-out"
          >
            Load List
          </button>
        </div>
      </div>

      {/* Current List Section */}
      {currentList && (
        <div className="bg-white shadow-lg rounded-lg p-6 mb-8 border border-indigo-300">
          <h2 className="text-2xl font-semibold mb-2 text-indigo-600">
            Current List: <span className="font-bold">{currentList.name}</span>
          </h2>
          <p className="text-sm text-gray-500 mb-4">
            List ID: <code className="bg-gray-100 p-1 rounded text-xs">{currentList.id}</code>
          </p>

          {/* Add Item Form */}
          <div className="flex space-x-2 mb-6 p-4 bg-indigo-50 rounded-md">
            <input
              type="text"
              id="itemName"
              placeholder="Item name"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              className="flex-grow p-2 border border-gray-300 rounded-md"
            />
            <input
              type="number"
              id="itemQuantity"
              placeholder="Quantity"
              value={itemQuantity}
              onChange={(e) => setItemQuantity(Number(e.target.value))}
              min="1"
              className="w-24 p-2 border border-gray-300 rounded-md text-center"
            />
            <button
              onClick={addItem}
              className="bg-blue-500 hover:bg-blue-600 text-white font-medium py-2 px-4 rounded-md"
            >
              Add Item
            </button>
          </div>

          {/* Items List */}
          <div id="itemsList">
            {currentList.items.length === 0 ? (
              <p className="text-gray-500 italic">No items in this list.</p>
            ) : (
              <ul className="space-y-3">
                {currentList.items.map(item => (
                  <li
                    key={item.id}
                    className={`item flex items-center justify-between p-3 border rounded-md transition duration-100 ${item.checked ? 'bg-green-50 border-green-200 line-through text-gray-500' : 'bg-white hover:bg-gray-50'}`}
                  >
                    <div className="flex items-center flex-1">
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={() => toggleItem(item.id)}
                        className="form-checkbox h-5 w-5 text-indigo-600 rounded mr-4 focus:ring-indigo-500"
                      />
                       <span className="flex-1">
                        **{item.name}** (Qty: {item.quantity}, Acquired: {item.acquired})
                        {item.name} (Qty: {item.quantity}, Acquired: {item.acquired})
                      </span>
                    </div>
                    <button
                      onClick={() => removeItem(item.id)}
                      className="ml-4 bg-red-500 hover:bg-red-600 text-white text-xs font-medium py-1 px-3 rounded-full transition duration-150 ease-in-out"
                    >
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* All Lists (Debug) Section */}
      <div className="bg-white shadow-lg rounded-lg p-6 border border-gray-200">
        <h2 className="text-2xl font-semibold mb-4 text-gray-700">All Lists (Debug)</h2>
        <button
          onClick={getAllLists}
          className="bg-gray-500 hover:bg-gray-600 text-white font-medium py-2 px-4 rounded-md mb-4 transition duration-150 ease-in-out"
        >
          Get All Lists
        </button>
        <pre id="allLists" className="bg-gray-800 text-green-300 p-4 rounded-md overflow-x-auto text-sm">
          {allListsDebug || 'Click "Get All Lists" to view data.'}
        </pre>
      </div>
    </div>
  );
};

export default App;