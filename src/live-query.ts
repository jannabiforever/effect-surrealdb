import { Effect, ParseResult, Schema, Stream } from "effect"
import { Features, Table } from "surrealdb"
import type { LiveAction, LiveMessage, Patch, RecordId } from "surrealdb"
import { QueryError, UnsupportedEngineError } from "./error.js"
import { Surreal } from "./surreal.js"

/** A single live-query notification carrying the full record value. */
export interface LiveNotification<A> {
  readonly action: LiveAction
  /** The record this notification concerns. */
  readonly record: RecordId
  /** The record value, decoded through the schema (the last-known value for `DELETE`). */
  readonly value: A
}

/** A single live-query notification carrying a set of JSON Patch operations (diff mode). */
export interface LiveDiff {
  readonly action: LiveAction
  readonly record: RecordId
  readonly patches: ReadonlyArray<Patch>
}

/**
 * Shared subscription bridge: guard live support, open the subscription (killed on scope close),
 * and bridge its `subscribe` callback into a `Stream` (the SDK's async iterator does not yield for
 * managed subscriptions).
 */
const rawLive = (
  table: string,
  diff: boolean
): Stream.Stream<LiveMessage, QueryError | UnsupportedEngineError, Surreal> => {
  const query = `LIVE SELECT${diff ? " DIFF" : ""} FROM ${table}`

  return Stream.unwrapScoped(
    Effect.gen(function* () {
      const { client, engine } = yield* Surreal

      if (!client.isFeatureSupported(Features.LiveQueries)) {
        return yield* Effect.fail(new UnsupportedEngineError({ operation: "live", engine }))
      }

      const subscription = yield* Effect.acquireRelease(
        Effect.tryPromise({
          try: () => {
            const handle = client.live(new Table(table))
            return diff ? handle.diff() : handle
          },
          catch: (cause) => new QueryError({ query, cause })
        }),
        (sub) => Effect.promise(() => sub.kill()).pipe(Effect.ignore)
      )

      return Stream.asyncPush<LiveMessage>((emit) =>
        Effect.acquireRelease(
          Effect.sync(() => subscription.subscribe((message) => emit.single(message))),
          (unsubscribe) => Effect.sync(unsubscribe)
        )
      )
    })
  )
}

/**
 * Subscribe to a table's live query as a `Stream` of decoded notifications. The underlying
 * subscription is killed when the stream ends or its scope closes.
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
  return rawLive(table, false).pipe(
    Stream.mapEffect((message) =>
      Effect.map(decode(message.value), (value) => ({
        action: message.action,
        record: message.recordId,
        value
      }))
    )
  )
}

/**
 * Subscribe to a table's live query in diff mode, as a `Stream` of JSON Patch sets describing each
 * change rather than the full record. Same connection requirements as {@link live}.
 */
export const liveDiff = (
  table: string
): Stream.Stream<LiveDiff, QueryError | UnsupportedEngineError, Surreal> =>
  rawLive(table, true).pipe(
    Stream.map((message) => ({
      action: message.action,
      record: message.recordId,
      patches: message.value as unknown as ReadonlyArray<Patch>
    }))
  )
