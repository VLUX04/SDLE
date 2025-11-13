-- Shopping List Application - Corrected Schema
-- Three main tables: items, lists, and list_items (junction table)

CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,  -- Items are unique by name
    description TEXT,
    category TEXT,
    created_at INTEGER NOT NULL,
    last_updated INTEGER NOT NULL,
    vector_clock TEXT
);

CREATE TABLE IF NOT EXISTS lists (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_updated INTEGER NOT NULL,
    vector_clock TEXT
);

-- Junction table for many-to-many relationship
CREATE TABLE IF NOT EXISTS list_items (
    list_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 1,
    acquired INTEGER NOT NULL DEFAULT 0,
    checked BOOLEAN NOT NULL DEFAULT 0,
    notes TEXT,
    last_updated INTEGER NOT NULL,
    vector_clock TEXT,
    PRIMARY KEY (list_id, item_id),
    FOREIGN KEY (list_id) REFERENCES lists (id) ON DELETE CASCADE,
    FOREIGN KEY (item_id) REFERENCES items (id) ON DELETE CASCADE
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_items_name ON items (name);
CREATE INDEX IF NOT EXISTS idx_list_items_list ON list_items (list_id);
CREATE INDEX IF NOT EXISTS idx_list_items_item ON list_items (item_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_items_name_unique ON items (name);