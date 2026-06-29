import { createNodeEngines } from "@surrealdb/node"
import { Effect, Option, Schema } from "effect"
import { RecordId } from "surrealdb"
import { describe, expect, it } from "vitest"
import { RecordIdFromSelf } from "../src/codecs.js"
import { make } from "../src/repository.js"
import { layer } from "../src/surreal.js"

const Person = Schema.Struct({
  id: RecordIdFromSelf,
  name: Schema.String,
  age: Schema.optional(Schema.Number)
})

const memLayer = layer({
  url: "mem://",
  namespace: "t",
  database: "t",
  engines: createNodeEngines()
})

const people = make("person", Person)

describe("repository", () => {
  it("creates and decodes a record (id included)", async () => {
    const created = await Effect.runPromise(
      people
        .create({ id: new RecordId("person", "alice"), name: "Alice" })
        .pipe(Effect.provide(memLayer))
    )
    expect(created.name).toBe("Alice")
    expect(created.id).toBeInstanceOf(RecordId)
    expect(created.id.id).toBe("alice")
  })

  it("finds an existing record and returns none for a missing one", async () => {
    const program = Effect.gen(function* () {
      yield* people.create({ id: new RecordId("person", "alice"), name: "Alice" })
      const found = yield* people.find("alice")
      const missing = yield* people.find("ghost")
      return { found, missing }
    })

    const { found, missing } = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))
    expect(Option.isSome(found)).toBe(true)
    expect(Option.getOrThrow(found).name).toBe("Alice")
    expect(Option.isNone(missing)).toBe(true)
  })

  it("lists all records", async () => {
    const program = Effect.gen(function* () {
      yield* people.create({ id: new RecordId("person", "alice"), name: "Alice" })
      yield* people.create({ id: new RecordId("person", "bob"), name: "Bob" })
      return yield* people.all()
    })

    const all = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))
    expect(all.map((p) => p.name).sort()).toEqual(["Alice", "Bob"])
  })

  it("merges a partial patch on update", async () => {
    const program = Effect.gen(function* () {
      yield* people.create({ id: new RecordId("person", "alice"), name: "Alice" })
      return yield* people.update("alice", { age: 30 })
    })

    const updated = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))
    expect(updated.name).toBe("Alice") // untouched
    expect(updated.age).toBe(30) // merged
  })

  it("removes a record", async () => {
    const program = Effect.gen(function* () {
      yield* people.create({ id: new RecordId("person", "alice"), name: "Alice" })
      yield* people.remove("alice")
      return yield* people.find("alice")
    })

    const afterRemove = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))
    expect(Option.isNone(afterRemove)).toBe(true)
  })
})
