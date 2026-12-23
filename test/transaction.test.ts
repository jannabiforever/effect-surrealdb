import { createNodeEngines } from "@surrealdb/node"
import { Data, Deferred, Effect, Fiber, Schema } from "effect"
import { RecordId, Table } from "surrealdb"
import { describe, expect, it } from "vitest"
import * as Crud from "../src/crud.js"
import { QueryError } from "../src/error.js"
import { query, run } from "../src/query.js"
import { layer, Surreal, transaction } from "../src/surreal.js"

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
      ).pipe(Effect.catch(() => Effect.void))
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

  it("rolls back when interrupted", async () => {
    const program = Effect.gen(function* () {
      yield* run("CREATE acc:seed SET bal = 0")
      const written = yield* Deferred.make<void>()
      const fiber = yield* transaction(
        Effect.gen(function* () {
          yield* run("CREATE acc:c SET bal = 1")
          yield* Deferred.succeed(written, undefined)
          return yield* Effect.never
        })
      ).pipe(Effect.forkChild)
      yield* Deferred.await(written)
      yield* Fiber.interrupt(fiber)
      return yield* query(Schema.Array(Schema.Unknown), "SELECT * FROM acc:c")
    })

    const rows = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))
    expect(rows).toEqual([])
  })

  /** A connection whose transaction handle records calls and commits as instructed. */
  const fakeConnection = (commit: () => Promise<void>) => {
    const calls: Array<string> = []
    const txn = {
      commit: () => {
        calls.push("commit")
        return commit()
      },
      cancel: () => {
        calls.push("cancel")
        return Promise.resolve()
      }
    }
    const connection = {
      client: { beginTransaction: () => Promise.resolve(txn) },
      engine: "embedded"
    } as unknown as Surreal["Service"]
    return { calls, connection }
  }

  it("cancels without committing when the effect fails", async () => {
    const { calls, connection } = fakeConnection(() => Promise.resolve())
    const error = await Effect.runPromise(
      transaction(Effect.fail(new Boom({}))).pipe(
        Effect.flip,
        Effect.provideService(Surreal, connection)
      )
    )
    expect(error).toBeInstanceOf(Boom)
    expect(calls).toEqual(["cancel"])
  })

  it("cancels without committing when interrupted before the commit", async () => {
    const { calls, connection } = fakeConnection(() => Promise.resolve())
    const program = Effect.gen(function* () {
      const started = yield* Deferred.make<void>()
      const fiber = yield* transaction(
        Deferred.succeed(started, undefined).pipe(Effect.andThen(Effect.never))
      ).pipe(Effect.forkChild)
      yield* Deferred.await(started)
      yield* Fiber.interrupt(fiber)
    })
    await Effect.runPromise(program.pipe(Effect.provideService(Surreal, connection)))
    expect(calls).toEqual(["cancel"])
  })

  it("surfaces a commit failure as QueryError and cancels", async () => {
    const { calls, connection } = fakeConnection(() => Promise.reject(new Error("conflict")))
    const error = await Effect.runPromise(
      transaction(Effect.void).pipe(Effect.flip, Effect.provideService(Surreal, connection))
    )
    expect(error).toBeInstanceOf(QueryError)
    expect(error.query).toBe("COMMIT TRANSACTION")
    expect(calls).toEqual(["commit", "cancel"])
  })

  it("can be interrupted while committing, and then cancels", async () => {
    const { calls, connection } = fakeConnection(() => new Promise(() => {}))
    const program = Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(transaction(Effect.void))
      while (!calls.includes("commit")) yield* Effect.sleep("1 millis")
      yield* Fiber.interrupt(fiber)
    })
    await Effect.runPromise(program.pipe(Effect.provideService(Surreal, connection)))
    expect(calls).toEqual(["commit", "cancel"])
  })
})
