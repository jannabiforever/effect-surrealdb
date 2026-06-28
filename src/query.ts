import type { Effect, ParseResult, Schema } from "effect"
import type { QueryError } from "./error.js"
import type { Surreal } from "./surreal.js"

/**
 * Run a SurrealQL statement and decode the result through a `Schema`.
 *
 * The query primitive the rest of the library — including the repository — builds on.
 */
export declare const query: <A, I>(
  schema: Schema.Schema<A, I>,
  surql: string,
  vars?: Record<string, unknown>
) => Effect.Effect<A, QueryError | ParseResult.ParseError, Surreal>
