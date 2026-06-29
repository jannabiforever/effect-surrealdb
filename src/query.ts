import { Effect, ParseResult, Schema } from "effect"
import { QueryError } from "./error.js"
import { Surreal } from "./surreal.js"

/**
 * Run SurrealQL and return the raw, undecoded per-statement results.
 *
 * The escape hatch for multi-statement scripts; prefer {@link query} for the common
 * single-statement case. Any parse or statement error rejects as a {@link QueryError}.
 */
export const run = (
  surql: string,
  vars?: Record<string, unknown>
): Effect.Effect<ReadonlyArray<unknown>, QueryError, Surreal> =>
  Effect.flatMap(Surreal, ({ client }) =>
    Effect.tryPromise({
      try: () => client.query(surql, vars),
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
  schema: Schema.Schema<A, I>,
  surql: string,
  vars?: Record<string, unknown>
): Effect.Effect<A, QueryError | ParseResult.ParseError, Surreal> =>
  Effect.flatMap(
    run(surql, vars),
    (results): Effect.Effect<A, QueryError | ParseResult.ParseError> =>
      results.length === 1
        ? Schema.decodeUnknown(schema)(results[0])
        : Effect.fail(
            new QueryError({
              query: surql,
              cause: `Expected exactly one statement result, received ${results.length}`
            })
          )
  )

/**
 * Call a built-in or user-defined SurrealDB function (e.g. `fn::greet`) and decode its result
 * through `schema`.
 */
export const runFunction = <A, I>(
  schema: Schema.Schema<A, I>,
  name: string,
  args?: ReadonlyArray<unknown>
): Effect.Effect<A, QueryError | ParseResult.ParseError, Surreal> =>
  Effect.flatMap(Surreal, ({ client }) =>
    Effect.tryPromise({
      try: () => client.run(name, args === undefined ? undefined : [...args]),
      catch: (cause) => new QueryError({ query: name, cause })
    }).pipe(Effect.flatMap(Schema.decodeUnknown(schema)))
  )
