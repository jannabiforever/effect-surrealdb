# Scope (v1)

Coverage boundary for `effect-surrealdb` against **effect@v3** and **surrealdb@v2**.

## Decisions

| Lever          | Decision                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------- |
| Engines        | **All** — WebSocket, HTTP, embedded (`@surrealdb/node`, `@surrealdb/wasm`)                   |
| API surface    | **Query-first core** — `query()` + live + lifecycle, plus `Crud.*` wrappers and a repository |
| Schema         | **Bidirectional repository** — encode inputs + decode results + scalar codecs                |
| Auth / session | **Full** — signin/signup/authenticate/invalidate/use + session params                        |

## In scope

- **Connection layer** — `connect` / `close`, engine selected from the endpoint scheme; lifecycle
  bound to a `Scope` via `Layer`. WS & HTTP are built in; embedded engines are injected from
  optional peers. Credentials/namespace/database are sourced statically or with `Config`.
- **Auth & session** — `signin` / `signup` / `authenticate` / `invalidate` / `use` /
  `setParam` (LET) / `unsetParam`.
- **Query primitive** — `query(schema, surql, vars)` → `Effect`, decoded through `Schema`; plus
  `run` (raw, multi-statement), `runFunction`, and `queryStream` (incremental rows → `Stream`).
- **CRUD wrappers** (`Crud.*`) — `select` / `create` / `insert` / `update` / `merge` / `patch` /
  `upsert` / `remove` / `relate` / `selectRange` / `removeRange`, built on `query` with bound
  parameters.
- **Repository** — model-`Schema`-driven, bidirectional CRUD built on the query primitive.
- **Transactions** — `transaction(effect)`: scope-managed commit/cancel; `query` / `Crud` /
  `Repository` compose inside via the `Queryable` service.
- **Sessions** — `withSession(effect)`: forked session with isolated namespace/database/auth, via
  the `Session` service.
- **Live** — full value (`live`) and diff mode (`liveDiff`) → `Stream`, subscription killed on
  scope close.
- **Admin** — `version` / `exportDb` / `importDb`.
- **Scalar codecs** — `RecordId` (`FromSelf` / `FromString` / `FromParts`) / `Duration` / `Decimal` /
  `Uuid` / `DateTime` / `Geometry` / `Table` / `RecordIdRange`.
- **Error model** — `ConnectionError` / `AuthError` / `QueryError` / `UnsupportedEngineError`
  (`Data.TaggedError`); decode failures surface as `ParseResult.ParseError`.

## Not yet covered (post-1.0)

- Unmanaged live subscriptions (`subscribeLive` / `liveOf`).
- `INFO FOR …` helpers and SurrealML model export.

## Design notes

1. CRUD wrappers and the repository are expressed as bound SurrealQL through `query` (consistent,
   injection-safe) rather than the SDK's fluent builders.
2. **Live capability is checked via `client.isFeatureSupported(Features.LiveQueries)`** — HTTP
   reports no support (`UnsupportedEngineError`); the embedded engines report support but do not
   deliver, so live needs a WebSocket connection in practice.
3. `@surrealdb/node` and `@surrealdb/wasm` are **optional peer dependencies**, injected via `engines`.
4. Transactions and sessions are exposed via swappable services — `Queryable` (what queries run
   against) and `Session` (the auth/variable session). The connection `layer` provides both; inside
   `transaction` / `withSession` they are rebound to the transaction handle / forked session, so the
   same `query` / `Crud` / `Repository` / auth ops run unchanged within.
5. Record-id ranges only filter via the literal `table:a..=b` syntax (not as bound params), so
   `selectRange` / `removeRange` interpolate the SDK's escaped `RecordIdRange.toString()`.
