import { Effect, Fiber, Schema, Stream } from "effect"
import type { LiveMessage } from "surrealdb"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { live, liveDiff } from "../src/live-query.js"
import { query, run } from "../src/query.js"
import { layer, Surreal } from "../src/surreal.js"
import { hasSurreal, surrealServer } from "./helpers.js"

const Person = Schema.Struct({ name: Schema.String })

// Live queries need a real server; spin up a throwaway in-memory `surreal` instance.
describe.skipIf(!hasSurreal)("live", () => {
  const PORT = 18234
  const server = surrealServer(PORT)

  const conn = (url: string) =>
    layer({ url, namespace: "t", database: "t", auth: { username: "root", password: "root" } })
  const wsLayer = conn(`ws://127.0.0.1:${PORT}`)
  const httpLayer = conn(`http://127.0.0.1:${PORT}`)

  beforeAll(server.start, 30_000)
  afterAll(server.stop)

  it("streams CREATE/UPDATE/DELETE notifications and kills on completion", async () => {
    const program = Effect.gen(function* () {
      yield* run("CREATE person:seed SET name = 'Seed'") // table must exist before subscribing
      const fiber = yield* Stream.runCollect(live(Person, "person").pipe(Stream.take(3))).pipe(
        Effect.forkChild
      )
      yield* Effect.sleep("250 millis")
      yield* run("CREATE person:dan SET name = 'Dan'")
      yield* run("UPDATE person:dan SET name = 'Daniel'")
      yield* run("DELETE person:dan")
      return yield* Fiber.join(fiber)
    })

    const notifications = await Effect.runPromise(program.pipe(Effect.provide(wsLayer)))

    expect(notifications.map((n) => n.action)).toEqual(["CREATE", "UPDATE", "DELETE"])
    expect(notifications.map((n) => n.value.name)).toEqual(["Dan", "Daniel", "Daniel"])
    expect(notifications.every((n) => n.record.table.name === "person")).toBe(true)
  }, 15_000)

  it("streams JSON Patch diffs in diff mode", async () => {
    const program = Effect.gen(function* () {
      yield* run("CREATE widget:seed SET name = 'Seed'")
      const fiber = yield* Stream.runCollect(liveDiff("widget").pipe(Stream.take(1))).pipe(
        Effect.forkChild
      )
      yield* Effect.sleep("250 millis")
      yield* run("CREATE widget:one SET name = 'One'")
      return yield* Fiber.join(fiber)
    })

    const [notification] = await Effect.runPromise(program.pipe(Effect.provide(wsLayer)))
    expect(notification?.action).toBe("CREATE")
    expect(Array.isArray(notification?.patches)).toBe(true)
    expect(notification?.patches[0]).toMatchObject({ op: "replace" })
  }, 15_000)

  // The table's live queries as registered on the server, read over the same connection.
  const liveCount = (table: string) =>
    Effect.map(
      query(
        Schema.Struct({ lives: Schema.Record(Schema.String, Schema.Unknown) }),
        `INFO FOR TABLE ${table}`
      ),
      ({ lives }) => Object.keys(lives).length
    )

  it("keeps the subscription open for the stream's life and kills it on end or interrupt", async () => {
    const program = Effect.gen(function* () {
      yield* run("CREATE gadget:seed SET name = 'Seed'")
      const before = yield* liveCount("gadget")

      const ended = yield* live(Person, "gadget").pipe(
        Stream.take(1),
        Stream.runCollect,
        Effect.forkChild
      )
      yield* Effect.sleep("250 millis")
      const whileOpen = yield* liveCount("gadget")
      yield* run("CREATE gadget:one SET name = 'One'")
      yield* Fiber.join(ended)
      const afterEnd = yield* liveCount("gadget")

      const interrupted = yield* live(Person, "gadget").pipe(Stream.runDrain, Effect.forkChild)
      yield* Effect.sleep("250 millis")
      const reopened = yield* liveCount("gadget")
      yield* Fiber.interrupt(interrupted)
      const afterInterrupt = yield* liveCount("gadget")

      return [before, whileOpen, afterEnd, reopened, afterInterrupt]
    })

    const counts = await Effect.runPromise(program.pipe(Effect.provide(wsLayer)))
    expect(counts).toEqual([0, 1, 0, 1, 0])
  }, 15_000)

  // Writes are paced because surrealdb 2.0.4's own `ChannelIterator` loses messages that arrive in
  // the same tick, before they reach this library.
  it("does not drop notifications while the consumer is slow", async () => {
    const total = 50
    const program = Effect.gen(function* () {
      yield* run("CREATE burst:seed SET name = 'Seed'")
      const seen: Array<string> = []
      const fiber = yield* live(Person, "burst").pipe(
        Stream.take(total),
        Stream.runForEach((n) =>
          Effect.suspend(() =>
            seen.push(n.value.name) === 1 ? Effect.sleep("1 second") : Effect.void
          )
        ),
        Effect.forkChild
      )
      yield* Effect.sleep("250 millis")
      for (let i = 0; i < total; i++) {
        yield* run("CREATE burst SET name = $name", { name: String(i) })
        yield* Effect.sleep("5 millis")
      }
      yield* Fiber.join(fiber)
      return seen
    })

    const seen = await Effect.runPromise(program.pipe(Effect.provide(wsLayer)))
    expect(seen).toEqual(Array.from({ length: total }, (_, i) => String(i)))
  }, 30_000)

  it("fails with UnsupportedEngineError over the HTTP engine", async () => {
    const error = await Effect.runPromise(
      Stream.runCollect(live(Person, "person")).pipe(Effect.flip, Effect.provide(httpLayer))
    )
    expect(error._tag).toBe("effect-surrealdb/UnsupportedEngineError")
  })
})

// The stream's handling of the subscription, against a fake connection: no server needed.
describe("live subscription lifecycle", () => {
  const fakeConnection = (kill: () => Promise<void> = () => Promise.resolve()) => {
    const events: Array<string> = []
    let handler: ((message: LiveMessage) => void) | undefined
    const subscription = {
      subscribe: (f: (message: LiveMessage) => void) => {
        events.push("subscribe")
        handler = f
        return () => {
          events.push("unsubscribe")
        }
      },
      kill: () => {
        events.push("kill")
        return kill()
      }
    }
    const connection = {
      client: { isFeatureSupported: () => true, live: () => Promise.resolve(subscription) },
      engine: "websocket"
    } as unknown as Surreal["Service"]
    const emit = (value: unknown) =>
      handler?.({ action: "CREATE", value } as unknown as LiveMessage)
    const subscribed = Effect.gen(function* () {
      while (!events.includes("subscribe")) yield* Effect.sleep("1 millis")
    })
    return { connection, emit, events, subscribed }
  }

  it("buffers every message emitted in one tick, in order", async () => {
    const fake = fakeConnection()
    const program = Effect.gen(function* () {
      const fiber = yield* live(Person, "person").pipe(
        Stream.take(10_000),
        Stream.runCollect,
        Effect.forkChild
      )
      yield* fake.subscribed
      for (let i = 0; i < 10_000; i++) fake.emit({ name: String(i) })
      return yield* Fiber.join(fiber)
    })

    const received = await Effect.runPromise(
      program.pipe(Effect.provideService(Surreal, fake.connection))
    )
    expect(received.map((n) => n.value.name)).toEqual(
      Array.from({ length: 10_000 }, (_, i) => String(i))
    )
    expect(fake.events).toEqual(["subscribe", "unsubscribe", "kill"])
  })

  it("kills before downstream recovers from a decode failure", async () => {
    const fake = fakeConnection()
    const program = Effect.gen(function* () {
      const fiber = yield* live(Person, "person").pipe(
        Stream.catchTag("SchemaError", () =>
          Stream.fromEffect(Effect.sync(() => fake.events.push("recovered")))
        ),
        Stream.runDrain,
        Effect.forkChild
      )
      yield* fake.subscribed
      fake.emit({ name: 1 })
      yield* Fiber.join(fiber)
    })

    await Effect.runPromise(program.pipe(Effect.provideService(Surreal, fake.connection)))
    expect(fake.events).toEqual(["subscribe", "unsubscribe", "kill", "recovered"])
  })

  it("ignores a failed kill (e.g. the connection is already gone)", async () => {
    const fake = fakeConnection(() => Promise.reject(new Error("connection closed")))
    const program = Effect.gen(function* () {
      const fiber = yield* live(Person, "person").pipe(
        Stream.take(1),
        Stream.runCollect,
        Effect.forkChild
      )
      yield* fake.subscribed
      fake.emit({ name: "Ann" })
      return yield* Fiber.join(fiber)
    })

    const received = await Effect.runPromise(
      program.pipe(Effect.provideService(Surreal, fake.connection))
    )
    expect(received).toHaveLength(1)
    expect(fake.events).toEqual(["subscribe", "unsubscribe", "kill"])
  })
})
