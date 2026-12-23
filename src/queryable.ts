import { Context } from "effect"
import type { SurrealQueryable } from "surrealdb"

/**
 * The thing queries run against: a `SurrealQueryable`, which both the live connection and an open
 * transaction satisfy. `query` / `run` / `runFunction` and everything built on them (`Crud`,
 * `Repository`) depend on this, so they transparently run inside a surreal transaction.
 *
 * Provided by the connection `layer`; swapped to the transaction handle within `transaction`.
 */
export class Queryable extends Context.Service<Queryable, SurrealQueryable>()(
  "effect-surrealdb/Queryable"
) {}
