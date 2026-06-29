import { Effect, ParseResult, Schema, Stream } from "effect"
import { Features, Table } from "surrealdb"
import type { LiveAction, LiveMessage, RecordId } from "surrealdb"
import { QueryError, UnsupportedEngineError } from "./error.js"
import { Surreal } from "./surreal.js"

/** A single live-query notification. */
export interface LiveNotification<A> {
  readonly action: LiveAction
  /** The record this notification concerns. */
  readonly record: RecordId
  /** The record value, decoded through the schema (the last-known value for `DELETE`). */
  readonly value: A
}

/**
 * Subscribe to a table's live query as a `Stream`. The underlying subscription is killed when the
 * stream ends or its scope closes.
 *
 * Requires a live-capable connection (WebSocket). Fails with {@link UnsupportedEngineError} when
 * the active connection reports no live-query support (e.g. the HTTP engine).
 *
 * Note: SurrealDB only emits notifications for a table that already exists when the subscription
 * starts — define or seed the table before subscribing.
 */
export const live = <A, I>(
  schema: Schema.Schema<A, I>,
  table: string
): Stream.Stream<
  LiveNotification<A>,
  QueryError | UnsupportedEngineError | ParseResult.ParseError,
  Surreal
> => {
  const decode = Schema.decodeUnknown(schema)
  const query = `LIVE SELECT FROM ${table}`

  return Stream.unwrapScoped(
    Effect.gen(function* () {
      const { client, engine } = yield* Surreal

      if (!client.isFeatureSupported(Features.LiveQueries)) {
        return yield* Effect.fail(new UnsupportedEngineError({ operation: "live", engine }))
      }

      const subscription = yield* Effect.acquireRelease(
        Effect.tryPromise({
          try: () => client.live(new Table(table)),
          catch: (cause) => new QueryError({ query, cause })
        }),
        (sub) => Effect.promise(() => sub.kill()).pipe(Effect.ignore)
      )

      // The SDK's async iterator does not yield for managed subscriptions; bridge its callback.
      return Stream.asyncPush<LiveMessage>((emit) =>
        Effect.acquireRelease(
          Effect.sync(() => subscription.subscribe((message) => emit.single(message))),
          (unsubscribe) => Effect.sync(unsubscribe)
        )
      )
    })
  ).pipe(
    Stream.mapEffect((message) =>
      Effect.map(decode(message.value), (value) => ({
        action: message.action,
        record: message.recordId,
        value
      }))
    )
  )
}
