# Comprehensive Manual Testing Guide for Custom Redis Server

This guide provides step-by-step instructions for manually testing the core features of your custom Redis server. For each feature, we define the objective, the standard `redis-cli` command, the raw TCP command using `nc` (netcat), and the expected raw RESP (Redis Serialization Protocol) output.

## Prerequisites
Ensure your custom Redis server is running locally on the default port `6379`.
```bash
# Example
./your_program.sh
```

---

## 1. Basic Connection & Health (PING)

**Objective**: Verify that the server is accepting TCP connections and can parse simple commands. Maps to basic connection handlers in your `server` module.

**redis-cli Command**:
```bash
redis-cli PING
```

**Raw TCP Command**:
```bash
echo -e "*1\r\n\$4\r\nPING\r\n" | nc localhost 6379
```

**Expected Output**:
```text
+PONG\r\n
```

---

## 2. String Parsing & Echo (ECHO)

**Objective**: Verify that the server can parse bulk strings correctly and echo them back. Maps to `commands/string.js`.

**redis-cli Command**:
```bash
redis-cli ECHO "helloworld"
```

**Raw TCP Command**:
```bash
echo -e "*2\r\n\$4\r\nECHO\r\n\$10\r\nhelloworld\r\n" | nc localhost 6379
```

**Expected Output**:
```text
$10\r\nhelloworld\r\n
```

---

## 3. Key-Value Storage (SET / GET)

**Objective**: Verify that the server can store data in memory and retrieve it. Maps to `store/index.js` and `commands/string.js`.

### SET a Value
**redis-cli Command**:
```bash
redis-cli SET mykey "myvalue"
```

**Raw TCP Command**:
```bash
echo -e "*3\r\n\$3\r\nSET\r\n\$5\r\nmykey\r\n\$7\r\nmyvalue\r\n" | nc localhost 6379
```

**Expected Output**:
```text
+OK\r\n
```

### GET a Value
**redis-cli Command**:
```bash
redis-cli GET mykey
```

**Raw TCP Command**:
```bash
echo -e "*2\r\n\$3\r\nGET\r\n\$5\r\nmykey\r\n" | nc localhost 6379
```

**Expected Output**:
```text
$7\r\nmyvalue\r\n
```

---

## 4. Concurrent Connections

**Objective**: Ensure the server utilizes non-blocking I/O or multi-threading to handle multiple clients simultaneously without dropping connections.

**Test Protocol**:
Open two separate terminal windows.

**Terminal 1 (Keep connection open using netcat interactive mode)**:
```bash
nc localhost 6379
*1
$4
PING
```
*(Leave this terminal open. It should receive `+PONG\r\n`)*

**Terminal 2 (Fire a quick command while Terminal 1 is connected)**:
```bash
echo -e "*1\r\n\$4\r\nPING\r\n" | nc localhost 6379
```

**Expected Result**:
Terminal 2 should immediately return `+PONG\r\n` and exit, proving the server wasn't blocked by Terminal 1.

---

## 5. Transactions & Optimistic Locking (MULTI/EXEC/WATCH)

**Objective**: Verify transaction queues and Check-And-Set (CAS) semantics. Maps to `commands/transaction.js`.

**redis-cli Command**:
```bash
redis-cli
> WATCH mykey
> MULTI
> SET mykey "newvalue"
> EXEC
```

**Raw TCP Command (Interactive)**:
Use `nc localhost 6379` and type the following (hitting Enter after each line):
```text
*2
$5
WATCH
$5
mykey
```
**Expected Output**: `+OK\r\n`

```text
*1
$5
MULTI
```
**Expected Output**: `+OK\r\n`

```text
*3
$3
SET
$5
mykey
$8
newvalue
```
**Expected Output**: `+QUEUED\r\n`

```text
*1
$4
EXEC
```
**Expected Output**: `*1\r\n+OK\r\n`

*Note: To test optimistic locking failure, connect a second `nc` client and modify `mykey` before sending `EXEC` in the first client. The first client should receive `*-1\r\n` (Null Array).*

---

## 6. Authentication & ACL (AUTH)

**Objective**: Ensure the server rejects commands from unauthorized users. Maps to `acl/index.js` and `commands/admin.js`.

**Raw TCP Command**:
```bash
echo -e "*2\r\n\$3\r\nGET\r\n\$5\r\nmykey\r\n" | nc localhost 6379
```

**Expected Output (If auth is enforced)**:
```text
-NOAUTH Authentication required.\r\n
```

**Authentication Command (Raw TCP)**:
Assuming password `mypassword` and user `default`.
```bash
echo -e "*3\r\n\$4\r\nAUTH\r\n\$7\r\ndefault\r\n\$10\r\nmypassword\r\n" | nc localhost 6379
```

**Expected Output**:
```text
+OK\r\n
```

---

## 7. Geospatial Commands (GEOADD / GEODIST)

**Objective**: Test parsing of latitude/longitude and distance calculations. Maps to `commands/geo.js`.

**redis-cli Command**:
```bash
redis-cli GEOADD sicily 13.361389 38.115556 "Palermo" 15.087269 37.502669 "Catania"
redis-cli GEODIST sicily Palermo Catania
```

**Raw TCP Command (GEOADD)**:
```bash
echo -e "*5\r\n\$6\r\nGEOADD\r\n\$6\r\nsicily\r\n\$9\r\n13.361389\r\n\$9\r\n38.115556\r\n\$7\r\nPalermo\r\n" | nc localhost 6379
```
**Expected Output**: `:\r\n1\r\n` (Integer reply)

---

## 8. Pub/Sub (SUBSCRIBE / PUBLISH)

**Objective**: Verify the message broker capabilities. Maps to `commands/pubsub.js`.

**Terminal 1 (Subscriber)**:
```bash
nc localhost 6379
*2
$9
SUBSCRIBE
$10
my_channel
```
**Expected Output**:
```text
*3\r\n$9\r\nsubscribe\r\n$10\r\nmy_channel\r\n:1\r\n
```

**Terminal 2 (Publisher)**:
```bash
echo -e "*3\r\n\$7\r\nPUBLISH\r\n\$10\r\nmy_channel\r\n\$11\r\nhello_world\r\n" | nc localhost 6379
```

**Terminal 1 Expected Output (upon publish)**:
```text
*3\r\n$7\r\nmessage\r\n$10\r\nmy_channel\r\n$11\r\nhello_world\r\n
```
