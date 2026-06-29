import { createNodeEngines } from "@surrealdb/node"
import { Data, Effect, Schema } from "effect"
import { RecordId, Table } from "surrealdb"
import { describe, expect, it } from "vitest"
import * as Crud from "../src/crud.js"
import { query, run } from "../src/query.js"
import { layer, transaction } from "../src/surreal.js"

const memLayer = layer({
  url: "mem://",
  namespace: "t",
  database: "t",
  engines: createNodeEngines()
})
const Balances = Schema.Array(Schema.Struct({ bal: Schema.Number }))

class Boom extends Data.TaggedError("Boom")<{ readonly reason?: string }> {}

describe("transaction", () => {
  it("commits when the effect succeeds", async () => {
    const program = Effect.gen(function* () {
      yield* transaction(
        Effect.gen(function* () {
          yield* run("CREATE acc:a SET bal = 100")
          yield* run("UPDATE acc:a SET bal = 50")
        })
      )
      return yield* query(Balances, "SELECT bal FROM acc:a")
    })

    const rows = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))
    expect(rows).toEqual([{ bal: 50 }])
  })

  it("rolls back when the effect fails", async () => {
    const program = Effect.gen(function* () {
      yield* run("CREATE acc:seed SET bal = 0") // ensure the table exists
      yield* transaction(
        Effect.gen(function* () {
          yield* run("CREATE acc:b SET bal = 1")
          return yield* Effect.fail(new Boom({}))
        })
      ).pipe(Effect.catchAll(() => Effect.void))
      return yield* query(Schema.Array(Schema.Unknown), "SELECT * FROM acc:b")
    })

    const rows = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))
    expect(rows).toEqual([]) // acc:b was rolled back
  })

  it("runs Crud against the transaction and commits", async () => {
    const Users = Schema.Array(Schema.Struct({ name: Schema.String }))
    const program = Effect.gen(function* () {
      yield* transaction(Crud.create(Users, new RecordId("user", "x"), { name: "X" }))
      return yield* Crud.select(Users, new Table("user"))
    })

    const users = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))
    expect(users.map((u) => u.name)).toEqual(["X"])
  })
})
