import { Effect, Schema, Stream } from "effect"
import type { ValueFrame } from "surrealdb"
import { QueryError } from "./error.js"
import { Queryable } from "./queryable.js"

/**
 * Run SurrealQL and return the raw, undecoded per-statement results.
 *
 * The escape hatch for multi-statement scripts; prefer {@link query} for the common
 * single-statement case. Any parse or statement error rejects as a {@link QueryError}.
 */
export const run = (
  surql: string,
  vars?: Record<string, unknown>
): Effect.Effect<ReadonlyArray<unknown>, QueryError, Queryable> =>
  Effect.flatMap(Queryable, (q) =>
    Effect.tryPromise({
      try: () => q.query(surql, vars),
      catch: (cause) => new QueryError({ query: surql, cause })
    })
  )

/**
 * Run a single-statement SurrealQL query and decode its result through `schema`.
 *
 * `schema` decodes that one statement's result — typically `Schema.Array(Row)` for a `SELECT`.
 * Fails with {@link QueryError} if the query does not produce exactly one statement result;
 * use {@link run} for multi-statement scripts.
 */
export const query = <A, I>(
  schema: Schema.Codec<A, I>,
  surql: string,
  vars?: Record<string, unknown>
): Effect.Effect<A, QueryError | Schema.SchemaError, Queryable> =>
  Effect.flatMap(run(surql, vars), (results): Effect.Effect<A, QueryError | Schema.SchemaError> =>
    results.length === 1
      ? Schema.decodeUnknownEffect(schema)(results[0])
      : Effect.fail(
          new QueryError({
            query: surql,
            cause: `Expected exactly one statement result, received ${results.length}`
          })
        )
  )

/**
 * Run a single-statement query and yield its rows incrementally as a `Stream`, decoding each row
 * through `schema`. Use for large result sets; `schema` describes one row (not an array).
 *
 * A statement that fails ends the stream with a {@link QueryError}, after any rows already emitted.
 */
export const queryStream = <A, I>(
  schema: Schema.Codec<A, I>,
  surql: string,
  vars?: Record<string, unknown>
): Stream.Stream<A, QueryError | Schema.SchemaError, Queryable> => {
  const decode = Schema.decodeUnknownEffect(schema)
  return Stream.unwrap(
    Effect.map(Queryable, (q) =>
      Stream.fromAsyncIterable(
        q.query(surql, vars).stream(),
        (cause) => new QueryError({ query: surql, cause })
      )
    )
  ).pipe(
    Stream.filter((frame) => !frame.isDone()),
    Stream.mapEffect((frame): Effect.Effect<A, QueryError | Schema.SchemaError> => {
      // The SDK yields statement errors as frames instead of rejecting the iterator.
      if (frame.isError()) return Effect.fail(new QueryError({ query: surql, cause: frame.error }))
      return decode((frame as ValueFrame<unknown, false>).value)
    })
  )
}

/**
 * Call a built-in or user-defined SurrealDB function (e.g. `fn::greet`) and decode its result
 * through `schema`.
 */
export const runFunction = <A, I>(
  schema: Schema.Codec<A, I>,
  name: string,
  args?: ReadonlyArray<unknown>
): Effect.Effect<A, QueryError | Schema.SchemaError, Queryable> =>
  Effect.flatMap(Queryable, (q) =>
    Effect.tryPromise({
      try: () => q.run(name, args === undefined ? undefined : [...args]),
      catch: (cause) => new QueryError({ query: name, cause })
    }).pipe(Effect.flatMap(Schema.decodeUnknownEffect(schema)))
  )
