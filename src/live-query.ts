import type { ParseResult, Schema, Stream } from "effect"
import type { QueryError, UnsupportedEngineError } from "./error.js"
import type { Surreal } from "./surreal.js"

/** A single live-query notification. */
export interface LiveAction<A> {
  readonly action: "CREATE" | "UPDATE" | "DELETE"
  readonly value: A
}

/**
 * Subscribe to a table's live query as a `Stream`; the underlying `kill` runs on scope close.
 *
 * Requires a live-capable engine (WebSocket or embedded). The HTTP engine fails with
 * `UnsupportedEngineError`.
 */
export declare const live: <A, I>(
  schema: Schema.Schema<A, I>,
  table: string
) => Stream.Stream<
  LiveAction<A>,
  QueryError | UnsupportedEngineError | ParseResult.ParseError,
  Surreal
>
