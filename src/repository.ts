import { Effect, Option, ParseResult, Schema } from "effect"
import { RecordId, Table } from "surrealdb"
import { QueryError } from "./error.js"
import { query, run } from "./query.js"
import type { Queryable } from "./queryable.js"

/**
 * Model-driven, bidirectional repository for a single table, built on top of {@link query}.
 *
 * Inputs are encoded and results decoded through the model `Schema`. Statements use bound
 * parameters (record id / table / content), so values are never string-interpolated.
 */
export interface Repository<A> {
  /** Select every record in the table. */
  readonly all: () => Effect.Effect<
    ReadonlyArray<A>,
    QueryError | ParseResult.ParseError,
    Queryable
  >
  /** Select a single record by id, if it exists. */
  readonly find: (
    id: string | RecordId
  ) => Effect.Effect<Option.Option<A>, QueryError | ParseResult.ParseError, Queryable>
  /** Create a record at `data.id` with the encoded content. */
  readonly create: (data: A) => Effect.Effect<A, QueryError | ParseResult.ParseError, Queryable>
  /** Merge a partial patch into the record at `id`. */
  readonly update: (
    id: string | RecordId,
    patch: Partial<A>
  ) => Effect.Effect<A, QueryError | ParseResult.ParseError, Queryable>
  /** Delete the record at `id`. */
  readonly remove: (id: string | RecordId) => Effect.Effect<void, QueryError, Queryable>
}

/**
 * Build a {@link Repository} for `table` from its model `Schema`.
 *
 * The model must carry an `id` field (a `RecordId`, e.g. via `Codecs.RecordIdFromSelf`); it is
 * used to address records and is returned on reads.
 */
export const make = <A extends { readonly id: RecordId }, I>(
  table: string,
  schema: Schema.Schema<A, I>
): Repository<A> => {
  const rows = Schema.Array(schema)
  const encode = Schema.encode(schema)
  const encodePatch = Schema.encode(Schema.partial(schema))
  const tbl = new Table(table)
  const ridOf = (id: string | RecordId): RecordId =>
    id instanceof RecordId ? id : new RecordId(table, id)

  const one = (
    sql: string,
    vars: Record<string, unknown>
  ): Effect.Effect<A, QueryError | ParseResult.ParseError, Queryable> =>
    Effect.flatMap(
      query(rows, sql, vars),
      (result): Effect.Effect<A, QueryError | ParseResult.ParseError> =>
        result[0] !== undefined
          ? Effect.succeed(result[0])
          : Effect.fail(
              new QueryError({ query: sql, cause: "expected a record but none was returned" })
            )
    )

  return {
    all: () => query(rows, "SELECT * FROM $tbl", { tbl }),
    find: (id) =>
      Effect.map(query(rows, "SELECT * FROM $rid", { rid: ridOf(id) }), (result) =>
        Option.fromNullable(result[0])
      ),
    create: (data) =>
      Effect.flatMap(encode(data), (content) =>
        one("CREATE $rid CONTENT $content", { rid: data.id, content })
      ),
    update: (id, patch) =>
      Effect.flatMap(encodePatch(patch), (content) =>
        one("UPDATE $rid MERGE $content", { rid: ridOf(id), content })
      ),
    remove: (id) => Effect.asVoid(run("DELETE $rid", { rid: ridOf(id) }))
  }
}
