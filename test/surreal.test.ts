import { createNodeEngines } from "@surrealdb/node"
import { Effect } from "effect"
import { describe, expect, it } from "vitest"
import { AuthError } from "../src/error.js"
import { Surreal, layer, signin } from "../src/surreal.js"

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
