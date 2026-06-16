# Custom Redis Server

A high-performance, event-driven in-memory database engine built entirely from scratch in Node.js. 

This project implements the official **Redis Serialization Protocol (RESP)** over raw TCP sockets, providing wire-compatibility with the standard `redis-cli` and existing Redis client libraries. It was built to deepen understanding of distributed systems, POSIX network programming, and high-performance I/O in JavaScript.

## 🚀 Key Features

### 1. RESP Protocol Stack
- **Streaming Parser**: A recursive-descent parser that buffers fragmented TCP packets and accurately reassembles them across multiple `data` events.
- **Full Support**: Encodes and decodes all 5 core RESP data types: Simple Strings, Errors, Integers, Bulk Strings, and Arrays.

### 2. Advanced Data Structures
Implements 30+ commands across 7 command families:
- **Strings**: `SET` (with `PX` lazy expiry), `GET`, `INCR`
- **Lists**: `LPUSH`, `RPUSH`, `LPOP`, blocking `BLPOP`
- **Sorted Sets (ZSET)**: `ZADD`, `ZRANK`, `ZRANGE`, `ZSCORE`
- **Streams**: `XADD`, `XRANGE`, `XREAD` (with blocking support)
- **Geo-Spatial**: `GEOADD`, `GEODIST`, `GEOSEARCH` (with Haversine distance calculations)
- **Pub/Sub**: `SUBSCRIBE`, `PUBLISH`

### 3. Distributed Replication
- **Master-Replica Architecture**: Supports real-time command propagation to connected replicas.
- **Full Handshake**: Negotiates replication streams via `PING` → `REPLCONF` → `PSYNC`.
- **State Transfer**: Supports RDB snapshot transmission for full-resync initialization of new replicas.

### 4. Transactions & Concurrency Control
- **Atomic Execution**: Supports queued transactions via `MULTI`, `EXEC`, and `DISCARD`.
- **Optimistic Locking**: Implements `WATCH` and `UNWATCH` utilizing a key-version tracker to abort transactions if race conditions are detected.
- **ACL Authentication**: Per-user role management and authentication using SHA-256 hashed passwords.

### 5. Persistence
- **AOF (Append-Only File)**: Transaction logging with configurable `fsync` policies (`always`, `everysec`) for durable storage.
- **RDB Loader**: Parses binary RDB snapshot files for fast database recovery on startup.

## 🛠️ Architecture

The server is built around Node's asynchronous event loop (`net` module) to handle thousands of concurrent TCP connections efficiently on a single thread. State mutations are isolated from the networking layer, allowing clean separation between protocol decoding, command execution, and state persistence.

```
├── app/
│   ├── main.js                 # TCP server entry point & event loop
│   ├── protocol/               # RESP parsing and encoding layer
│   ├── commands/               # Command handlers (String, ZSET, Geo, etc.)
│   ├── store/                  # In-memory key-value store & version tracking
│   ├── replication/            # Master/replica handshake and sync logic
│   └── persistence/            # AOF logging and RDB binary parsing
```

## 💻 Usage

Start the server:
```bash
# Start as a master node
node app/main.js

# Start as a replica
node app/main.js --port 6380 --replicaof "127.0.0.1 6379"
```

Connect using standard Redis CLI:
```bash
redis-cli -p 6379
127.0.0.1:6379> PING
PONG
127.0.0.1:6379> SET mykey "Hello World" PX 5000
OK
127.0.0.1:6379> GET mykey
"Hello World"
```

## 📈 Testing
This project was rigorously tested against standard compliance test suites to ensure strict adherence to official Redis behavior, including edge cases around TCP fragmentation, concurrent access, and replica lag.
