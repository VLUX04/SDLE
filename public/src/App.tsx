import React, { useState, useCallback, useEffect } from 'react';

interface ShoppingListItem {
  id: string;
  listId: string;
  name: string;
  quantity: number;
  acquired: number;
  checked: boolean;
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
  const [lists, setLists] = useState<ShoppingList[]>([]);
  const API_URL = '/api/lists';

  const loadList = useCallback(async (id: string) => {
    if (!id) return;
    try {
      const res = await fetch(`${API_URL}/${id}`);
      if (!res.ok) return alert('List not found');
      const list = await res.json();
      setCurrentList(list);
    } catch (error) {
      console.error('Error loading list:', error);
    }
  }, []);

  const createList = async () => {
    if (!listName) return alert('Enter a list name');
    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: listName })
      });
      const list = await res.json();
      setListName('');
      setCurrentList(list);
      getAllLists();
    } catch (error) {
      console.error('Error creating list:', error);
    }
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
      loadList(currentList.id);
    } catch (error) {
      console.error('Error adding item:', error);
    }
  };

  const toggleItem = async (itemId: string) => {
    if (!currentList) return;
    await fetch(`/api/items/${itemId}/toggle`, { method: 'PATCH' });
    loadList(currentList.id);
  };

  const removeItem = async (itemId: string) => {
    if (!currentList) return;
    await fetch(`/api/items/${itemId}`, { method: 'DELETE' });
    loadList(currentList.id);
  };

  const getAllLists = async () => {
    try {
      const res = await fetch(API_URL);
      const data: ShoppingList[] = await res.json();
      data.sort((a, b) => b.createdAt - a.createdAt);
      setLists(data);
    } catch (error) {
      console.error('Error fetching lists:', error);
    }
  };

  useEffect(() => {
    getAllLists();
  }, []);

  return (
    <div className="flex h-screen overflow-hidden">

      {/* LEFT SIDEBAR — 1/5 width, ChatGPT style */}
      <div className="w-1/4 bg-gray-100 border-r p-4 flex flex-col">

        <h1 className="text-2xl font-bold mb-6 text-indigo-700">🛒 Lists</h1>

        {/* Create List */}
        <div className="mb-6">
          <h2 className="text-lg font-semibold mb-2 text-indigo-600">Create List</h2>
          <input
            type="text"
            placeholder="List name"
            value={listName}
            onChange={(e) => setListName(e.target.value)}
            className="w-full p-2 mb-2 border rounded-md"
          />
          <button
            onClick={createList}
            className="w-full bg-indigo-500 hover:bg-indigo-600 text-white py-2 rounded-md"
          >
            Create
          </button>
        </div>

        {/* Load List */}
        <div className="mb-6">
          <h2 className="text-lg font-semibold mb-2 text-indigo-600">Load List</h2>
          <input
            type="text"
            placeholder="List ID"
            value={listIdInput}
            onChange={(e) => setListIdInput(e.target.value)}
            className="w-full p-2 mb-2 border rounded-md"
          />
          <button
            onClick={() => loadList(listIdInput)}
            className="w-full bg-green-500 hover:bg-green-600 text-white py-2 rounded-md"
          >
            Load
          </button>
        </div>

        {/* LIST CARDS — SCROLLING SECTION */}
        <h2 className="text-md font-semibold mb-3 text-gray-700">Your Lists</h2>

        <div className="flex-1 overflow-y-auto pr-2 space-y-2">
          {lists.map((list) => (
            <div
              key={list.id}
              className="cursor-pointer bg-white border hover:border-indigo-400 shadow-sm hover:shadow-md rounded-lg p-3 transition"
              onClick={() => loadList(list.id)}
            >
              <h3 className="text-md font-semibold text-indigo-600 truncate">{list.name}</h3>
              <p className="text-xs text-gray-500">Items: {list.items.length}</p>
              <p className="text-xs text-gray-400 truncate">ID: {list.id}</p>
            </div>
          ))}
        </div>

      </div>

      {/* RIGHT CONTENT — 4/5 width */}
      <div className="flex-1 p-6 overflow-y-auto">

        {!currentList && (
          <div className="text-gray-400 text-center mt-40 text-xl">
            Select or create a shopping list from the left.
          </div>
        )}

        {currentList && (
          <div className="bg-white shadow-lg rounded-lg p-6 border border-indigo-300">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-2xl font-semibold text-indigo-600">
                {currentList.name}
              </h2>

              <button
                onClick={() => setCurrentList(null)}
                className="bg-gray-600 hover:bg-gray-700 text-white px-4 py-2 rounded-md text-sm"
              >
                ← Back
              </button>
            </div>

            <p className="text-sm text-gray-500 mb-4">
              List ID: <code className="bg-gray-100 p-1 rounded text-xs">{currentList.id}</code>
            </p>

            {/* Add Item */}
            <div className="flex space-x-2 mb-6 p-4 bg-indigo-50 rounded-md">
              <input
                type="text"
                placeholder="Item name"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                className="flex-grow p-2 border border-gray-300 rounded-md"
              />
              <input
                type="number"
                min="1"
                value={itemQuantity}
                onChange={(e) => setItemQuantity(Number(e.target.value))}
                className="w-24 p-2 border border-gray-300 rounded-md text-center"
              />
              <button
                onClick={addItem}
                className="bg-blue-500 hover:bg-blue-600 text-white py-2 px-4 rounded-md"
              >
                Add
              </button>
            </div>

            {/* Items */}
            <ul className="space-y-3">
              {currentList.items.map((item) => (
                <li
                  key={item.id}
                  className={`flex items-center justify-between p-3 border rounded-md ${
                    item.checked
                      ? 'bg-green-50 border-green-200 line-through text-gray-500'
                      : 'bg-white hover:bg-gray-50'
                  }`}
                >
                  <div className="flex items-center flex-1">
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={() => toggleItem(item.id)}
                      className="mr-3"
                    />
                    {item.name} (Qty: {item.quantity}, Acquired: {item.acquired})
                  </div>

                  <button
                    onClick={() => removeItem(item.id)}
                    className="bg-red-500 hover:bg-red-600 text-white text-xs py-1 px-3 rounded-full"
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

      </div>
    </div>
  );
};

export default App;