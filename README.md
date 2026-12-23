# effect-surrealdb

Effect bindings for SurrealDB — Live Queries as Streams, SurrealQL results decoded through Schema, connections managed with Scope.

Built for **effect v4** and the **surrealdb v2** JavaScript SDK (which targets SurrealDB server v3).

## Install

```sh
pnpm add effect-surrealdb effect surrealdb
```

`effect` and `surrealdb` are peer dependencies. Embedded engines are optional peers — add the one you need:

```sh
pnpm add @surrealdb/node   # Node embedded (mem://, surrealkv://, rocksdb://)
pnpm add @surrealdb/wasm   # Browser embedded (mem://, indxdb://)
```

## Connect

A connection is a `Layer` providing the connection services; it connects on acquire and closes on scope exit.

```ts
import { Effect, Schema } from "effect"
import { layer, query } from "effect-surrealdb"

const DbLive = layer({
  url: "wss://my-instance.surrealdb.cloud",
  namespace: "app",
  database: "app",
  auth: { username: "root", password: "root" } // applied via connect, survives reconnects
})

const User = Schema.Struct({ name: Schema.String })

const program = query(Schema.Array(User), "SELECT name FROM user")

Effect.runPromise(program.pipe(Effect.provide(DbLive)))
```

From the environment (`SURREAL_URL`, `SURREAL_NAMESPACE`, `SURREAL_DATABASE`, `SURREAL_USERNAME`, `SURREAL_PASSWORD`, password redacted; all are required, and an empty value counts as missing):

```ts
import { configRoot, layerConfig } from "effect-surrealdb"

const DbLive = layerConfig(configRoot)
```

Embedded engine (no server, e.g. for tests) — inject the optional peer:

```ts
import { createNodeEngines } from "@surrealdb/node"
import { layer } from "effect-surrealdb"

const DbLive = layer({
  url: "mem://",
  namespace: "app",
  database: "app",
  engines: createNodeEngines()
})
```

Runtime effects are also available: `use`, `signin`, `signup`, `authenticate`, `invalidate`, `setParam`/`unsetParam` (session variables), and `version` / `exportDb` / `importDb` for administration.

The layer provides three services, all satisfied by providing the layer:

- **`Surreal`** — the connection itself (live queries, admin). Required by `live` / `version` / `exportDb` / `importDb`.
- **`Queryable`** — what queries run against. Required by `query` / `run` / `runFunction` / `queryStream` / `Crud` / `Repository`; swapped to the transaction handle inside [`transaction`](#transactions).
- **`Session`** — the auth/variable session. Required by `signin` / `signup` / `authenticate` / `invalidate` / `use` / `setParam` / `unsetParam`; swapped to a forked session inside [`withSession`](#sessions).

Providing the same layer value again inside a program that already has it reuses the open connection, including its session state (effect v4 memoizes layers). For a separate connection use `Effect.provide(DbLive, { local: true })`; for an isolated session on the same connection use [`withSession`](#sessions).

## Query

`query` runs a single-statement query and decodes its result through a `Schema`. Bindings are passed as a record and are never string-interpolated.

```ts
import { Schema } from "effect"
import { query, queryStream, run, runFunction } from "effect-surrealdb"

const User = Schema.Struct({ name: Schema.String, age: Schema.Number })

query(Schema.Array(User), "SELECT name, age FROM user WHERE age > $min", { min: 18 })
// Effect<readonly User[], QueryError | SchemaError, Queryable>

run("CREATE user SET name = 'Alice'; CREATE user SET name = 'Bob'")
// raw per-statement results — the escape hatch for multi-statement scripts

runFunction(Schema.String, "fn::greet", ["Alice"]) // call a DB function, decode the result

queryStream(Schema.Struct({ name: Schema.String }), "SELECT name FROM user") // Stream of rows
```

## Record operations

`Crud.*` are thin, typed wrappers over SurrealDB's record operations, built on `query` with bound parameters. Each decodes the statement result (an array of affected records) through `schema`.

```ts
import { Schema } from "effect"
import { Crud } from "effect-surrealdb"
import { RecordId, Table } from "surrealdb"

const Rows = Schema.Array(Schema.Struct({ name: Schema.String }))

Crud.select(Rows, new Table("user"))
Crud.create(Rows, new RecordId("user", "alice"), { name: "Alice" })
Crud.insert(Rows, "user", [{ name: "A" }, { name: "B" }])
Crud.merge(Rows, new RecordId("user", "alice"), { age: 30 })
Crud.patch(Rows, new RecordId("user", "alice"), [{ op: "replace", path: "/name", value: "Al" }])
Crud.upsert(Rows, new RecordId("user", "alice"), { name: "Alice" })
Crud.remove(Rows, new RecordId("user", "alice"))
Crud.relate(Rows, new RecordId("user", "a"), "knows", new RecordId("user", "b"), { since: 2026 })

import { BoundIncluded, RecordIdRange } from "surrealdb"
const range = new RecordIdRange("user", new BoundIncluded("a"), new BoundIncluded("m"))
Crud.selectRange(Rows, range) // SELECT over user:a..=m
Crud.removeRange(Rows, range)
```

## Codecs

Schema codecs bridge SurrealDB scalar types and plain values. Use `*FromSelf` inside model schemas for query results (which already hold SDK instances), and the string/date/GeoJSON transforms at plain-text or JSON boundaries.

```ts
import { Schema } from "effect"
import { Codecs } from "effect-surrealdb"

const User = Schema.Struct({
  id: Codecs.RecordIdFromSelf,
  name: Schema.String,
  createdAt: Codecs.DatetimeFromSelf,
  location: Codecs.GeometryFromSelf
})
```

Available: `RecordId`, `Duration`, `Decimal`, `Uuid`, `DateTime`, `Geometry`, `Table`, `RecordIdRange` — each with a `*FromSelf` guard plus transforms where they apply (`*FromString`, `RecordIdFromParts`, `DatetimeFromDate`, `GeometryFromGeoJSON`). `RecordIdFromParts` round-trips ids of any shape (`{ table, id }`).

## Live queries

`live` returns a `Stream` of decoded notifications; the underlying subscription is killed when the stream ends or its scope closes. Requires a WebSocket connection.

```ts
import { Effect, Stream } from "effect"
import { live } from "effect-surrealdb"

live(User, "user").pipe(
  Stream.take(10),
  Stream.runForEach((n) => Effect.log(`${n.action} ${n.record}: ${n.value.name}`))
)
// n: { action: "CREATE" | "UPDATE" | "DELETE", record: RecordId, value: User }
```

`liveDiff(table)` streams JSON Patch sets describing each change instead of the full record.

SurrealDB only emits notifications for a table that already exists when the subscription starts — define or seed the table first. The HTTP and embedded engines report no live support and fail with `UnsupportedEngineError`.

## Repository

A model-driven, bidirectional repository for a single table, built on `query` with bound parameters. The model must be a `Schema.Struct` or `Schema.Class` that carries an `id` (a `RecordId`).

```ts
import { Effect, Schema } from "effect"
import { Codecs, Repository } from "effect-surrealdb"
import { RecordId } from "surrealdb"

const User = Schema.Struct({
  id: Codecs.RecordIdFromSelf,
  name: Schema.String,
  age: Schema.optional(Schema.Number)
})

const users = Repository.make("user", User)

const program = Effect.gen(function* () {
  yield* users.create({ id: new RecordId("user", "alice"), name: "Alice" })
  yield* users.update("alice", { age: 30 }) // MERGE
  const alice = yield* users.find("alice") // Option<User>
  const everyone = yield* users.all()
  yield* users.remove("alice")
  return { alice, everyone }
})
```

## Transactions

`transaction(effect)` commits when `effect` succeeds and rolls back when it fails or is interrupted. `query`, `run`, `Crud`, and `Repository` used inside run against the transaction automatically.

```ts
import { Effect } from "effect"
import { run, transaction } from "effect-surrealdb"

transaction(
  Effect.gen(function* () {
    yield* run("UPDATE account:a SET bal -= 50")
    yield* run("UPDATE account:b SET bal += 50")
  })
) // both apply, or neither
```

## Sessions

`withSession(effect)` runs `effect` against a freshly forked session with its own namespace, database, authentication, and parameters — isolated from the primary connection but sharing it.

```ts
import { Effect } from "effect"
import { run, signin, use, withSession } from "effect-surrealdb"

withSession(
  Effect.gen(function* () {
    yield* signin({ username: "tenant", password: "…" }) // scoped to this session
    yield* use({ namespace: "tenant", database: "main" })
    return yield* run("SELECT * FROM document")
  })
)
```

## Errors

All failures are tagged errors (`Data.TaggedError`): `ConnectionError`, `AuthError`, `QueryError`, `UnsupportedEngineError`. Schema decode failures surface as effect's `Schema.SchemaError`.

## Scope

See [SCOPE.md](./SCOPE.md) for the v1 coverage boundary and the design decisions behind it.
