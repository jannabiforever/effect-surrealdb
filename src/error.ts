import { Data } from "effect"

/** Failure establishing or maintaining the connection (connect / close / ping). */
export class ConnectionError extends Data.TaggedError("effect-surrealdb/ConnectionError")<{
  readonly cause: unknown
}> {}

/** Failure during `use(ns, db)` or `signin`. */
export class AuthError extends Data.TaggedError("effect-surrealdb/AuthError")<{
  readonly cause: unknown
}> {}

/** A SurrealQL statement failed at execution time. */
export class QueryError extends Data.TaggedError("effect-surrealdb/QueryError")<{
  readonly query: string
  readonly cause: unknown
}> {}

/** Operation not supported by the active engine (e.g. live queries over the HTTP engine). */
export class UnsupportedEngineError extends Data.TaggedError(
  "effect-surrealdb/UnsupportedEngineError"
)<{
  readonly operation: string
  readonly engine: string
}> {}

/**
 * Union of all errors raised by this library.
 * Schema decode failures surface separately as Effect's `ParseResult.ParseError`.
 */
export type SurrealError = ConnectionError | AuthError | QueryError | UnsupportedEngineError
