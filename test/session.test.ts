import { createNodeEngines } from "@surrealdb/node"
import { Effect, Exit, Schema } from "effect"
import { describe, expect, it } from "vitest"
import { query, run } from "../src/query.js"
import { layer, Session, use, withSession } from "../src/surreal.js"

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

  it.each([
    ["succeeds", Effect.void],
    ["fails", Effect.fail("boom")],
    ["is interrupted", Effect.interrupt]
  ])("closes the forked session when the effect %s", async (_, end) => {
    const program = Effect.gen(function* () {
      const primary = yield* Session
      let fork: Session["Service"] | undefined
      const exit = yield* withSession(
        Effect.gen(function* () {
          fork = yield* Session
          expect(fork.isValid).toBe(true)
          yield* end
        })
      ).pipe(Effect.exit)
      return { exit, fork: fork?.isValid, primary: primary.isValid, after: yield* run("RETURN 1") }
    })

    const result = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))
    expect(Exit.isSuccess(result.exit)).toBe(end === Effect.void)
    expect(result).toMatchObject({ fork: false, primary: true, after: [1] })
  })
})
