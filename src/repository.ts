import type { Effect, ParseResult, Schema } from "effect"
import type { QueryError } from "./error.js"
import type { Surreal } from "./surreal.js"

/**
 * Model-driven, bidirectional repository built on top of `query`.
 *
 * Encodes inputs through the model `Schema`, runs the operation (internally reusing the SDK's
 * create/update/delete so RecordId handling and escaping stay the SDK's responsibility), and
 * decodes results back through the same `Schema`.
 */
export interface Repository<A> {
  readonly find: (
    id: string
  ) => Effect.Effect<A | null, QueryError | ParseResult.ParseError, Surreal>
  readonly all: () => Effect.Effect<ReadonlyArray<A>, QueryError | ParseResult.ParseError, Surreal>
  readonly create: (data: A) => Effect.Effect<A, QueryError | ParseResult.ParseError, Surreal>
  readonly update: (
    id: string,
    data: Partial<A>
  ) => Effect.Effect<A, QueryError | ParseResult.ParseError, Surreal>
  readonly remove: (id: string) => Effect.Effect<void, QueryError, Surreal>
}

/** Build a repository for `table` from its model `Schema`. */
export declare const make: <A, I>(table: string, schema: Schema.Schema<A, I>) => Repository<A>
