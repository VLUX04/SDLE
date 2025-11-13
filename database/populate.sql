-- Sample data for CORRECTED schema

-- Clear existing data
DELETE FROM list_items;
DELETE FROM lists;
DELETE FROM items;

-- Insert unique items (catalog)
INSERT INTO items (id, name, description, category, created_at, last_updated, vector_clock) VALUES 
('item-apple', 'Apple', 'Fresh red apples', 'Fruits', 1700000000000, 1700000000000, '{}'),
('item-milk', 'Milk', 'Whole milk 1L', 'Dairy', 1700000000000, 1700000000000, '{}'),
('item-bread', 'Bread', 'Whole wheat bread', 'Bakery', 1700000000000, 1700000000000, '{}'),
('item-eggs', 'Eggs', 'Free-range eggs', 'Dairy', 1700000000000, 1700000000000, '{}'),
('item-cheese', 'Cheese', 'Cheddar cheese', 'Dairy', 1700000000000, 1700000000000, '{}'),
('item-chips', 'Potato Chips', 'Salt and vinegar flavor', 'Snacks', 1700000000000, 1700000000000, '{}'),
('item-soda', 'Soda', 'Cola 2L', 'Beverages', 1700000000000, 1700000000000, '{}'),
('item-paint', 'White Paint', 'Interior wall paint', 'Hardware', 1700000000000, 1700000000000, '{}');

-- Insert shopping lists
INSERT INTO lists (id, name, created_at, last_updated, vector_clock) VALUES 
('list-weekly', 'Weekly Groceries', 1700000000000, 1700000000000, '{}'),
('list-party', 'Party Shopping', 1700000001000, 1700000001000, '{}'),
('list-hardware', 'Hardware Store', 1700000002000, 1700000002000, '{}');

-- Associate items with lists (with list-specific quantities and states)
INSERT INTO list_items (list_id, item_id, quantity, acquired, checked, last_updated, vector_clock) VALUES 
-- Weekly Groceries
('list-weekly', 'item-apple', 5, 5, 1, 1700000000000, '{}'),
('list-weekly', 'item-milk', 2, 0, 0, 1700000000000, '{}'),
('list-weekly', 'item-bread', 1, 1, 1, 1700000000000, '{}'),
('list-weekly', 'item-eggs', 12, 0, 0, 1700000000000, '{}'),

-- Party Shopping (reusing some items with different quantities)
('list-party', 'item-chips', 3, 0, 0, 1700000001000, '{}'),
('list-party', 'item-soda', 6, 0, 0, 1700000001000, '{}'),
('list-party', 'item-milk', 1, 0, 0, 1700000001000, '{}'),  -- Same milk, different list/quantity

-- Hardware Store
('list-hardware', 'item-paint', 2, 0, 0, 1700000002000, '{}');