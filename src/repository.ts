import { Effect, Option, Schema, Struct } from "effect"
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
  readonly all: () => Effect.Effect<ReadonlyArray<A>, QueryError | Schema.SchemaError, Queryable>
  /** Select a single record by id, if it exists. */
  readonly find: (
    id: string | RecordId
  ) => Effect.Effect<Option.Option<A>, QueryError | Schema.SchemaError, Queryable>
  /** Create a record at `data.id` with the encoded content. */
  readonly create: (data: A) => Effect.Effect<A, QueryError | Schema.SchemaError, Queryable>
  /** Merge a partial patch into the record at `id`. */
  readonly update: (
    id: string | RecordId,
    patch: Partial<A>
  ) => Effect.Effect<A, QueryError | Schema.SchemaError, Queryable>
  /** Delete the record at `id`. */
  readonly remove: (id: string | RecordId) => Effect.Effect<void, QueryError, Queryable>
}

/**
 * A model schema that exposes its `fields`: a `Schema.Struct` or a `Schema.Class`. The fields are
 * what lets {@link Repository.update} encode a partial patch.
 */
export type Model<A, I> = Schema.Codec<A, I> & { readonly fields: Schema.Struct.Fields }

/**
 * Build a {@link Repository} for `table` from its model `Schema`.
 *
 * The model must carry an `id` field (a `RecordId`, e.g. via `Codecs.RecordIdFromSelf`); it is
 * used to address records and is returned on reads.
 *
 * `update` encodes each given field through its own schema; checks attached to the model as a whole
 * (`Struct.check`) need a complete value and are not run on patches.
 */
export const make = <A extends { readonly id: RecordId }, I>(
  table: string,
  schema: Model<A, I>
): Repository<A> => {
  const rows = Schema.Array(schema)
  const encode = Schema.encodeEffect(schema)
  // `Model` rules out service requirements, which the erased `Struct.Fields` cannot express.
  const partial = Schema.Struct(schema.fields).mapFields(
    Struct.map(Schema.optional)
  ) as unknown as Schema.Codec<Partial<A>, Partial<I>>
  const encodePatch = Schema.encodeEffect(partial)
  const tbl = new Table(table)
  const ridOf = (id: string | RecordId): RecordId =>
    id instanceof RecordId ? id : new RecordId(table, id)

  const one = (
    sql: string,
    vars: Record<string, unknown>
  ): Effect.Effect<A, QueryError | Schema.SchemaError, Queryable> =>
    Effect.flatMap(
      query(rows, sql, vars),
      (result): Effect.Effect<A, QueryError | Schema.SchemaError> =>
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
        Option.fromNullishOr(result[0])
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
