import { createNodeEngines } from "@surrealdb/node"
import { Effect, Schema } from "effect"
import { RecordId, Table } from "surrealdb"
import { describe, expect, it } from "vitest"
import { RecordIdFromSelf } from "../src/codecs.js"
import * as Crud from "../src/crud.js"
import { layer } from "../src/surreal.js"

const Person = Schema.Struct({
  id: RecordIdFromSelf,
  name: Schema.String,
  age: Schema.optional(Schema.Number)
})
const Rows = Schema.Array(Person)

const memLayer = layer({
  url: "mem://",
  namespace: "t",
  database: "t",
  engines: createNodeEngines()
})
const run = <A, E>(eff: Effect.Effect<A, E, never>) => Effect.runPromise(eff)
const provide = <A, E, R>(eff: Effect.Effect<A, E, R>) => eff.pipe(Effect.provide(memLayer))

describe("crud", () => {
  it("create / select / update / merge / remove on a record", async () => {
    const program = Effect.gen(function* () {
      const rid = new RecordId("person", "alice")
      const [created] = yield* Crud.create(Rows, rid, { name: "Alice" })
      const selected = yield* Crud.select(Rows, rid)
      const [merged] = yield* Crud.merge(Rows, rid, { age: 30 })
      const [replaced] = yield* Crud.update(Rows, rid, { name: "Alicia" })
      const removed = yield* Crud.remove(Rows, rid)
      const afterDelete = yield* Crud.select(Rows, rid)
      return { created, selected, merged, replaced, removed, afterDelete }
    })

    const r = await run(provide(program))
    expect(r.created?.name).toBe("Alice")
    expect(r.selected).toHaveLength(1)
    expect(r.merged?.age).toBe(30)
    expect(r.replaced?.name).toBe("Alicia")
    expect(r.removed).toHaveLength(1)
    expect(r.afterDelete).toHaveLength(0)
  })

  it("insert many and select a whole table", async () => {
    const program = Effect.gen(function* () {
      yield* Crud.insert(Rows, "person", [
        { id: new RecordId("person", "a"), name: "A" },
        { id: new RecordId("person", "b"), name: "B" }
      ])
      return yield* Crud.select(Rows, new Table("person"))
    })

    const all = await run(provide(program))
    expect(all.map((p) => p.name).sort()).toEqual(["A", "B"])
  })

  it("upsert creates then updates", async () => {
    const program = Effect.gen(function* () {
      const rid = new RecordId("person", "carol")
      const [first] = yield* Crud.upsert(Rows, rid, { name: "Carol" })
      const [second] = yield* Crud.upsert(Rows, rid, { name: "Caroline" })
      return { first, second }
    })

    const { first, second } = await run(provide(program))
    expect(first?.name).toBe("Carol")
    expect(second?.name).toBe("Caroline")
  })

  it("patch applies JSON Patch operations", async () => {
    const program = Effect.gen(function* () {
      const rid = new RecordId("person", "dan")
      yield* Crud.create(Rows, rid, { name: "Dan" })
      const [patched] = yield* Crud.patch(Rows, rid, [
        { op: "replace", path: "/name", value: "Daniel" }
      ])
      return patched
    })

    const patched = await run(provide(program))
    expect(patched?.name).toBe("Daniel")
  })

  it("relate creates a graph edge", async () => {
    const Edge = Schema.Array(Schema.Struct({ id: RecordIdFromSelf }))
    const program = Effect.gen(function* () {
      yield* Crud.create(Rows, new RecordId("person", "a"), { name: "A" })
      yield* Crud.create(Rows, new RecordId("person", "b"), { name: "B" })
      return yield* Crud.relate(
        Edge,
        new RecordId("person", "a"),
        "knows",
        new RecordId("person", "b"),
        { since: 2026 }
      )
    })

    const edges = await run(provide(program))
    expect(edges).toHaveLength(1)
    expect(edges[0]?.id.table.name).toBe("knows")
  })
})
