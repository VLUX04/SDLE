# SDLE Second Assignment

SDLE Second Assignment of group T03G06.

Group members:

1. Gonçalo Pinto (<up202204943@up.pt>)
2. José Granja (<up202205143@up.pt>)
3. Leonardo Ribeiro (<up202205144@up.pt>)
4. Manuel Mo (<up202205000@up.pt>)

## Installation steps

### Backend

```console
cd server

# Install dependencies
npm install

# Build TypeScript
npm run build

# Start the server
npm run dev
```

### Frontend

```console
cd client

# Install dependencies
npm install

# Build TypeScript
npm run build

# Start the server
npm run dev

```

### Cloud

```console
cd server
ts-node src/api/cloudLauncher.ts
```

## Database setup

```console
cd server
sqlite3 database/shopping.db < database/schema.sql
sqlite3 database/shopping.db < database/populate.sql
```

## Usage examples

### Server and CLient Example

```console
# Create a new list
curl -X POST http://localhost:3000/api/lists \
  -H "Content-Type: application/json" \
  -d '{"name":"Groceries"}'

# Add item to list
curl -X POST http://localhost:3000/api/lists/LIST_ID/items \
  -H "Content-Type: application/json" \
  -d '{"name":"Milk", "quantity": 2}'

# Get all lists
curl http://localhost:3000/api/lists
```

### Cloud Example

```console
# Create a new list
curl -X POST http://localhost:5000/api/lists \
  -H "Content-Type: application/json" \
  -d '{"name":"Groceries"}'

# Add item to list
curl -X POST http://localhost:5000/api/lists/LIST_ID/items \
  -H "Content-Type: application/json" \
  -d '{"name":"Milk", "quantity": 2}'

# Get all lists
curl http://localhost:5000/api/lists
```

You can also use **Thunder Client** extension in VSCode.

## Test

```console
cd server

# Tests backend files
npm test

# Tests lazy pirate
npx ts-node test/LazyPirate.test.ts
```
