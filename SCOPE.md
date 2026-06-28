# Scope (v1)

Coverage boundary for `effect-surrealdb` against **effect@v3** and **surrealdb@v2**.

## Decisions

| Lever          | Decision                                                                      |
| -------------- | ----------------------------------------------------------------------------- |
| Engines        | **All** — WebSocket, HTTP, embedded (`@surrealdb/node`, `@surrealdb/wasm`)    |
| API surface    | **Query-first** — `query()` + live + lifecycle; no public CRUD wrappers       |
| Schema         | **Bidirectional repository** — encode inputs + decode results + scalar codecs |
| Auth / session | **Connection essentials only** — `connect` / `use` / `signin`                 |

## In scope

- **Connection layer** — `connect` / `close` / `use` / `ping`, engine selected from the endpoint
  scheme. WS & HTTP are built in; embedded engines are injected from optional peers.
- **Auth (essentials)** — `signin`, sourced with `Config`.
- **Query primitive** — `query(schema, surql, vars)` → `Effect`, decoded through `Schema`.
- **Live queries** — `live` / `subscribeLive` / `kill` → `Stream`, `kill` on scope close.
- **Scalar codecs** — `RecordId` / `Duration` / `Decimal` / `Datetime` / `Geometry` / `Uuid` ↔ `Schema`
  (required by the bidirectional repository).
- **Repository** — model-`Schema`-driven, bidirectional CRUD built on the query primitive.
- **Error model** — `ConnectionError` / `AuthError` / `QueryError` / `UnsupportedEngineError`
  (`Data.TaggedError`); decode failures surface as `ParseResult.ParseError`.

## Out of scope (v1)

- Public CRUD wrappers: `select` / `create` / `update` / `merge` / `patch` / `upsert` / `insert` /
  `delete` / `relate` / `run` (absorbed by the repository, used internally).
- Auth extensions: `signup` / `authenticate` / `invalidate` / `let` / `unset`.
- Admin: `export` / `import` / `version` / `info` / `run` (function call).

## Design consequences

1. **Query-first × repository** → the repository is public; internally it reuses the SDK's
   create/update/delete so RecordId handling and escaping stay the SDK's responsibility.
2. **All engines × live** → HTTP cannot serve live queries (`UnsupportedEngineError`);
   `@surrealdb/node` and `@surrealdb/wasm` are **optional peer dependencies**, loaded lazily.
