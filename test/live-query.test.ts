import { execSync, spawn, type ChildProcess } from "node:child_process"
import { Chunk, Effect, Fiber, Schema, Stream } from "effect"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { UnsupportedEngineError } from "../src/error.js"
import { live } from "../src/live-query.js"
import { run } from "../src/query.js"
import { layer } from "../src/surreal.js"

const Person = Schema.Struct({ name: Schema.String })

const hasSurreal = (() => {
  try {
    execSync("surreal version", { stdio: "ignore" })
    return true
  } catch {
    return false
  }
})()

// Live queries need a real server; spin up a throwaway in-memory `surreal` instance over HTTP+WS.
describe.skipIf(!hasSurreal)("live", () => {
  const PORT = 18234
  let proc: ChildProcess | undefined

  const wsLayer = layer({
    url: `ws://127.0.0.1:${PORT}`,
    namespace: "t",
    database: "t",
    auth: { username: "root", password: "root" }
  })

  const httpLayer = layer({
    url: `http://127.0.0.1:${PORT}`,
    namespace: "t",
    database: "t",
    auth: { username: "root", password: "root" }
  })

  beforeAll(async () => {
    proc = spawn(
      "surreal",
      ["start", "--user", "root", "--pass", "root", "--bind", `127.0.0.1:${PORT}`, "memory"],
      { stdio: "ignore" }
    )
    for (let i = 0; i < 100; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${PORT}/health`)
        if (res.ok) return
      } catch {
        // server not up yet
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    throw new Error("surreal server did not become ready")
  }, 30_000)

  afterAll(() => {
    proc?.kill("SIGKILL")
  })

  it("streams CREATE/UPDATE/DELETE notifications and kills on completion", async () => {
    const program = Effect.gen(function* () {
      yield* run("CREATE person:seed SET name = 'Seed'") // table must exist before subscribing
      const fiber = yield* Stream.runCollect(live(Person, "person").pipe(Stream.take(3))).pipe(
        Effect.fork
      )
      yield* Effect.sleep("250 millis") // let the subscription register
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

  it("fails with UnsupportedEngineError over the HTTP engine", async () => {
    const error = await Effect.runPromise(
      Stream.runCollect(live(Person, "person")).pipe(Effect.flip, Effect.provide(httpLayer))
    )
    expect(error).toBeInstanceOf(UnsupportedEngineError)
  })
})
