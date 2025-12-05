# SDLE Second Assignment

SDLE Second Assignment of group T03G06.

Group members:

1. Gonçalo Pinto (up202204943@up.pt)
2. José Granja (up202205143@up.pt)
3. Leonardo Ribeiro (up202205144@up.pt)
4. Manuel Mo (up202205000@up.pt)

## Installation steps
### Backend
```
cd server

# Install dependencies
npm install

# Build TypeScript
npm run build

# Start the server
npm run dev
```

### Frontend
```
cd client

# Install dependencies
npm install

# Build TypeScript
npm run build

# Start the server
npm run dev

```

## Database setup
```
cd server
sqlite3 database/shopping.db < database/schema.sql
sqlite3 database/shopping.db < database/populate.sql
```

## Usage examples

```
# Create a new list
curl -X POST http://localhost:5000/api/lists \
  -H "Content-Type: application/json" \
  -d '{"name":"Groceries"}'

# Add item to list
curl -X POST http://localhost:5000/api/lists/LIST_ID/items \
  -H "Content-Type: application/json" \
  -d '{"name":"Milk", "quantity": 2}'

# Get all lists
curl http://localhost:3000/api/lists
```

You can also use **Thunder Client** extension in VSCode.


ts-node cloudLauncher.ts