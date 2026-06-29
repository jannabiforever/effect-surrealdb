import { createNodeEngines } from "@surrealdb/node"
import { Effect, Schema } from "effect"
import { RecordId } from "surrealdb"
import { describe, expect, it } from "vitest"
import { RecordIdFromSelf } from "../src/codecs.js"
import { QueryError } from "../src/error.js"
import { query, run, runFunction } from "../src/query.js"
import { layer } from "../src/surreal.js"

const memLayer = layer({
  url: "mem://",
  namespace: "t",
  database: "t",
  engines: createNodeEngines()
})

describe("query", () => {
  it("decodes a single statement result through a schema", async () => {
    const result = await Effect.runPromise(
      query(Schema.Number, "RETURN 1 + 1").pipe(Effect.provide(memLayer))
    )
    expect(result).toBe(2)
  })

  it("passes bindings", async () => {
    const result = await Effect.runPromise(
      query(Schema.Number, "RETURN $a * $b", { a: 6, b: 7 }).pipe(Effect.provide(memLayer))
    )
    expect(result).toBe(42)
  })

  it("decodes rows written earlier in the same scope", async () => {
    const User = Schema.Struct({ name: Schema.String })
    const program = Effect.gen(function* () {
      yield* run("CREATE person:bob SET name = 'Bob'")
      return yield* query(Schema.Array(User), "SELECT name FROM person")
    })

    const users = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))
    expect(users).toEqual([{ name: "Bob" }])
  })

  it("decodes SurrealDB scalars via codecs (RecordId)", async () => {
    const Row = Schema.Struct({ id: RecordIdFromSelf, name: Schema.String })
    const program = Effect.gen(function* () {
      yield* run("CREATE person:carol SET name = 'Carol'")
      return yield* query(Schema.Array(Row), "SELECT id, name FROM person")
    })

    const rows = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))
    expect(rows).toHaveLength(1)
    const row = rows[0]!
    expect(row.id).toBeInstanceOf(RecordId)
    expect(row.id.table.name).toBe("person")
    expect(row.id.id).toBe("carol")
  })

  it("maps a SurrealQL parse error to QueryError", async () => {
    const error = await Effect.runPromise(
      query(Schema.Number, "SELECT * FROM").pipe(Effect.flip, Effect.provide(memLayer))
    )
    expect(error).toBeInstanceOf(QueryError)
  })

  it("rejects multi-statement scripts (use run instead)", async () => {
    const error = await Effect.runPromise(
      query(Schema.Number, "RETURN 1; RETURN 2").pipe(Effect.flip, Effect.provide(memLayer))
    )
    expect(error).toBeInstanceOf(QueryError)
    expect((error as QueryError).cause).toMatch(/exactly one statement/)
  })
})

describe("runFunction", () => {
  it("calls a user-defined function and decodes the result", async () => {
    const program = Effect.gen(function* () {
      yield* run("DEFINE FUNCTION fn::greet($n: string) { RETURN 'hi ' + $n; }")
      return yield* runFunction(Schema.String, "fn::greet", ["bob"])
    })

    const result = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))
    expect(result).toBe("hi bob")
  })
})
