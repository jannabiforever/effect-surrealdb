import { createNodeEngines } from "@surrealdb/node"
import { Effect, Schema, Stream } from "effect"
import { RecordId } from "surrealdb"
import { describe, expect, it } from "vitest"
import { RecordIdFromSelf } from "../src/codecs.js"
import { QueryError } from "../src/error.js"
import { query, queryStream, run, runFunction } from "../src/query.js"
import { Queryable } from "../src/queryable.js"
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

describe("queryStream", () => {
  it("streams rows decoded through a schema", async () => {
    const Item = Schema.Struct({ n: Schema.Number })
    const program = Effect.gen(function* () {
      for (let i = 1; i <= 3; i++) {
        yield* run(`CREATE item:${i} SET n = ${i}`)
      }
      return yield* Stream.runCollect(queryStream(Item, "SELECT n FROM item ORDER BY n"))
    })

    const items = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))
    expect(items.map((i) => i.n)).toEqual([1, 2, 3])
  })

  it("maps a rejected stream to QueryError", async () => {
    const error = await Effect.runPromise(
      Stream.runCollect(queryStream(Schema.Unknown, "SELECT * FROM")).pipe(
        Effect.flip,
        Effect.provide(memLayer)
      )
    )
    expect(error).toBeInstanceOf(QueryError)
    expect((error as QueryError).query).toBe("SELECT * FROM")
  })

  it.each(["THROW 'x'", "RETURN fn::nope()"])(
    "fails with QueryError when %s fails",
    async (sql) => {
      const error = await Effect.runPromise(
        Stream.runCollect(queryStream(Schema.Unknown, sql)).pipe(
          Effect.flip,
          Effect.provide(memLayer)
        )
      )
      expect(error).toBeInstanceOf(QueryError)
      expect(error).toMatchObject({ query: sql, cause: expect.any(Error) })
    }
  )

  it("fails with SchemaError on the first row that does not decode", async () => {
    const seen: Array<number> = []
    const error = await Effect.runPromise(
      queryStream(Schema.Number, "RETURN [1, 2, 'three', 4]").pipe(
        Stream.runForEach((n) => Effect.sync(() => seen.push(n))),
        Effect.flip,
        Effect.provide(memLayer)
      )
    )
    expect(Schema.isSchemaError(error)).toBe(true)
    expect(seen).toEqual([1, 2])
  })

  it("pulls frames lazily and closes the iterator when the consumer stops", async () => {
    const pulled: Array<number> = []
    let closed = false
    async function* frames() {
      try {
        for (let i = 1; i <= 5; i++) {
          pulled.push(i)
          yield { isDone: () => i === 1, isError: () => false, value: i } // frame 1 is not a value frame
        }
      } finally {
        closed = true
      }
    }
    const fake = { query: () => ({ stream: frames }) } as unknown as Queryable["Service"]

    const rows = await Effect.runPromise(
      queryStream(Schema.Number, "SELECT 1").pipe(
        Stream.take(2),
        Stream.runCollect,
        Effect.provideService(Queryable, fake)
      )
    )
    expect(rows).toEqual([2, 3])
    expect(pulled).toEqual([1, 2, 3])
    expect(closed).toBe(true)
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
