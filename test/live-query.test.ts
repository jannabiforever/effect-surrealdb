import { Chunk, Effect, Fiber, Schema, Stream } from "effect"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { live, liveDiff } from "../src/live-query.js"
import { run } from "../src/query.js"
import { layer } from "../src/surreal.js"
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
        Effect.fork
      )
      yield* Effect.sleep("250 millis")
      yield* run("CREATE person:dan SET name = 'Dan'")
      yield* run("UPDATE person:dan SET name = 'Daniel'")
      yield* run("DELETE person:dan")
      const collected = yield* Fiber.join(fiber)
      return Chunk.toReadonlyArray(collected)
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
        Effect.fork
      )
      yield* Effect.sleep("250 millis")
      yield* run("CREATE widget:one SET name = 'One'")
      const collected = yield* Fiber.join(fiber)
      return Chunk.toReadonlyArray(collected)
    })

    const [notification] = await Effect.runPromise(program.pipe(Effect.provide(wsLayer)))
    expect(notification?.action).toBe("CREATE")
    expect(Array.isArray(notification?.patches)).toBe(true)
    expect(notification?.patches[0]).toMatchObject({ op: "replace" })
  }, 15_000)

  it("fails with UnsupportedEngineError over the HTTP engine", async () => {
    const error = await Effect.runPromise(
      Stream.runCollect(live(Person, "person")).pipe(Effect.flip, Effect.provide(httpLayer))
    )
    expect(error._tag).toBe("UnsupportedEngineError")
  })
})
