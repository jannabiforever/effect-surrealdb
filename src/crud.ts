import type { Effect, ParseResult, Schema } from "effect"
import { RecordId, Table } from "surrealdb"
import type { Patch, RecordIdRange } from "surrealdb"
import type { QueryError } from "./error.js"
import { query } from "./query.js"
import type { Queryable } from "./queryable.js"

/**
 * Thin, typed wrappers over SurrealDB's record operations, built on {@link query} with bound
 * parameters. Each result is decoded through `schema` (the statement result — an array of affected
 * records, so `Schema.Array(Row)` is the usual choice). Content is passed as plain values; use
 * `Repository` for full bidirectional encoding through a model schema.
 */

/** A record-operation target: a table name, a `Table`, or a `RecordId`. */
export type Target = string | RecordId | Table

type Decoded<A> = Effect.Effect<A, QueryError | ParseResult.ParseError, Queryable>

const toTarget = (target: Target): RecordId | Table =>
  typeof target === "string" ? new Table(target) : target

const toTable = (table: string | Table): Table =>
  typeof table === "string" ? new Table(table) : table

/** `SELECT * FROM target`. */
export const select = <A, I>(schema: Schema.Schema<A, I>, target: Target): Decoded<A> =>
  query(schema, "SELECT * FROM $target", { target: toTarget(target) })

/** `CREATE target CONTENT content`. */
export const create = <A, I>(
  schema: Schema.Schema<A, I>,
  target: Target,
  content: Record<string, unknown>
): Decoded<A> =>
  query(schema, "CREATE $target CONTENT $content", { target: toTarget(target), content })

/** `INSERT INTO table data` (a single record or many). */
export const insert = <A, I>(
  schema: Schema.Schema<A, I>,
  table: string | Table,
  data: Record<string, unknown> | ReadonlyArray<Record<string, unknown>>
): Decoded<A> => query(schema, "INSERT INTO $table $data", { table: toTable(table), data })

/** `UPDATE target CONTENT content` (replaces the record contents). */
export const update = <A, I>(
  schema: Schema.Schema<A, I>,
  target: Target,
  content: Record<string, unknown>
): Decoded<A> =>
  query(schema, "UPDATE $target CONTENT $content", { target: toTarget(target), content })

/** `UPDATE target MERGE data` (shallow-merges the given fields). */
export const merge = <A, I>(
  schema: Schema.Schema<A, I>,
  target: Target,
  data: Record<string, unknown>
): Decoded<A> => query(schema, "UPDATE $target MERGE $data", { target: toTarget(target), data })

/** `UPDATE target PATCH patches` (applies JSON Patch operations). */
export const patch = <A, I>(
  schema: Schema.Schema<A, I>,
  target: Target,
  patches: ReadonlyArray<Patch>
): Decoded<A> =>
  query(schema, "UPDATE $target PATCH $patches", {
    target: toTarget(target),
    patches: [...patches]
  })

/** `UPSERT target CONTENT content` (creates or updates). */
export const upsert = <A, I>(
  schema: Schema.Schema<A, I>,
  target: Target,
  content: Record<string, unknown>
): Decoded<A> =>
  query(schema, "UPSERT $target CONTENT $content", { target: toTarget(target), content })

/** `DELETE target RETURN BEFORE` — deletes and decodes the removed records. */
export const remove = <A, I>(schema: Schema.Schema<A, I>, target: Target): Decoded<A> =>
  query(schema, "DELETE $target RETURN BEFORE", { target: toTarget(target) })

// Record-id ranges only filter via the literal `table:a..=b` syntax (not as bound params), so the
// SDK's escaped `toString()` is interpolated rather than bound.

/** `SELECT * FROM <range>` over a record-id range (e.g. `reading:1..=5`). */
export const selectRange = <A, I>(schema: Schema.Schema<A, I>, range: RecordIdRange): Decoded<A> =>
  query(schema, `SELECT * FROM ${range.toString()}`)

/** `DELETE <range> RETURN BEFORE` over a record-id range. */
export const removeRange = <A, I>(schema: Schema.Schema<A, I>, range: RecordIdRange): Decoded<A> =>
  query(schema, `DELETE ${range.toString()} RETURN BEFORE`)

/** `RELATE from->edge->to [CONTENT data]` — creates a graph edge. */
export const relate = <A, I>(
  schema: Schema.Schema<A, I>,
  from: RecordId,
  edge: string | Table,
  to: RecordId,
  data?: Record<string, unknown>
): Decoded<A> =>
  data === undefined
    ? query(schema, "RELATE $from->$edge->$to", { from, edge: toTable(edge), to })
    : query(schema, "RELATE $from->$edge->$to CONTENT $data", {
        from,
        edge: toTable(edge),
        to,
        data
      })
