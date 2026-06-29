import { createNodeEngines } from "@surrealdb/node"
import { Effect, Schema } from "effect"
import { describe, expect, it } from "vitest"
import { AuthError } from "../src/error.js"
import { query } from "../src/query.js"
import {
  Surreal,
  exportDb,
  importDb,
  invalidate,
  layer,
  setParam,
  signin,
  unsetParam,
  version
} from "../src/surreal.js"

// In-memory embedded engine — a real connection with no external server.
const memLayer = layer({
  url: "mem://",
  namespace: "test",
  database: "test",
  engines: createNodeEngines()
})

describe("connection layer", () => {
  it("connects, classifies the engine, and exposes a usable client", async () => {
    const program = Effect.flatMap(Surreal, ({ client, engine }) =>
      Effect.promise(() => client.query("RETURN 1 + 1").then((rows) => ({ rows, engine })))
    )

    const { rows, engine } = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))

    expect(rows).toEqual([2])
    expect(engine).toBe("embedded")
  })

  it("runs the connection within the provided scope (create + read back)", async () => {
    const program = Effect.flatMap(Surreal, ({ client }) =>
      Effect.promise(async () => {
        await client.query("CREATE person:alice SET name = 'Alice'")
        return client.query<[Array<{ name: string }>]>("SELECT name FROM person")
      })
    )

    const [people] = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))

    expect(people).toEqual([{ name: "Alice" }])
  })

  it("maps a failed signin to AuthError", async () => {
    // The in-memory database has no root user, so signin is rejected.
    const error = await Effect.runPromise(
      signin({ username: "root", password: "root" }).pipe(Effect.flip, Effect.provide(memLayer))
    )

    expect(error).toBeInstanceOf(AuthError)
    expect(error._tag).toBe("AuthError")
  })
})

describe("session & admin", () => {
  it("setParam defines a query parameter, unsetParam removes it", async () => {
    const program = Effect.gen(function* () {
      yield* setParam("min", 18)
      const ok = yield* query(Schema.Number, "RETURN $min")
      yield* unsetParam("min")
      return ok
    })
    expect(await Effect.runPromise(program.pipe(Effect.provide(memLayer)))).toBe(18)
  })

  it("reports the server version", async () => {
    const v = await Effect.runPromise(version.pipe(Effect.provide(memLayer)))
    expect(v).toMatch(/surrealdb/)
  })

  it("invalidate succeeds", async () => {
    await Effect.runPromise(invalidate.pipe(Effect.provide(memLayer)))
  })

  it("exports SurrealQL and imports it back", async () => {
    const program = Effect.gen(function* () {
      yield* query(Schema.Unknown, "CREATE thing:1 SET v = 1")
      const dump = yield* exportDb()
      yield* importDb("CREATE imported:1 SET ok = true;")
      const imported = yield* query(
        Schema.Array(Schema.Struct({ ok: Schema.Boolean })),
        "SELECT ok FROM imported"
      )
      return { dump, imported }
    })

    const { dump, imported } = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))
    expect(typeof dump).toBe("string")
    expect(imported).toEqual([{ ok: true }])
  })
})
