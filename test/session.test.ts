import { createNodeEngines } from "@surrealdb/node"
import { Effect, Schema } from "effect"
import { describe, expect, it } from "vitest"
import { query, run } from "../src/query.js"
import { layer, use, withSession } from "../src/surreal.js"

const memLayer = layer({
  url: "mem://",
  namespace: "t",
  database: "t",
  engines: createNodeEngines()
})
const Names = Schema.Array(Schema.Struct({ name: Schema.String }))

describe("withSession", () => {
  it("isolates namespace/database in a forked session", async () => {
    const program = Effect.gen(function* () {
      yield* run("CREATE person:main SET name = 'Main'") // primary session, ns/db t/t

      const forkResult = yield* withSession(
        Effect.gen(function* () {
          yield* use({ namespace: "other", database: "other" })
          yield* run("CREATE person:fork SET name = 'Fork'")
          return yield* query(Names, "SELECT name FROM person")
        })
      )

      const mainResult = yield* query(Names, "SELECT name FROM person")
      return { forkResult, mainResult }
    })

    const { forkResult, mainResult } = await Effect.runPromise(
      program.pipe(Effect.provide(memLayer))
    )
    expect(forkResult.map((p) => p.name)).toEqual(["Fork"]) // fork sees only its own ns/db
    expect(mainResult.map((p) => p.name)).toEqual(["Main"]) // primary session is unaffected
  })
})
