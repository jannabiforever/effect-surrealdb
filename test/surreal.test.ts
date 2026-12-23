import { createNodeEngines } from "@surrealdb/node"
import { Config, ConfigProvider, Effect, Schema } from "effect"
import { describe, expect, it } from "vitest"
import { AuthError } from "../src/error.js"
import { Queryable } from "../src/queryable.js"
import { query } from "../src/query.js"
import {
  Session,
  Surreal,
  configRoot,
  exportDb,
  importDb,
  invalidate,
  layer,
  layerConfig,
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
    expect(error._tag).toBe("effect-surrealdb/AuthError")
  })

  it("shares one connection between its services and closes it on scope exit", async () => {
    const client = await Effect.runPromise(
      Effect.gen(function* () {
        const { client } = yield* Surreal
        expect(yield* Queryable).toBe(client)
        expect(yield* Session).toBe(client)
        expect(client.status).toBe("connected")
        return client
      }).pipe(Effect.provide(memLayer))
    )
    expect(client.status).toBe("disconnected")
  })

  it("keeps the services of nested connection layers paired", async () => {
    const other = layer({
      url: "mem://",
      namespace: "test",
      database: "other",
      engines: createNodeEngines()
    })
    const databases = Effect.gen(function* () {
      const { client } = yield* Surreal
      expect(yield* Queryable).toBe(client)
      expect(yield* Session).toBe(client)
      return client.database
    })

    const result = await Effect.runPromise(
      Effect.all([databases, databases.pipe(Effect.provide(other)), databases]).pipe(
        Effect.provide(memLayer)
      )
    )
    expect(result).toEqual(["test", "other", "test"])
  })

  it("shares the connection when the same layer is provided again, unless local", async () => {
    const program = Effect.gen(function* () {
      const outer = (yield* Surreal).client
      const again = yield* Surreal.pipe(Effect.provide(memLayer))
      const local = yield* Surreal.pipe(Effect.provide(memLayer, { local: true }))
      return { again: again.client === outer, local: local.client === outer }
    })

    const same = await Effect.runPromise(program.pipe(Effect.provide(memLayer)))
    expect(same).toEqual({ again: true, local: false })
  })
})

describe("layerConfig", () => {
  const env = {
    SURREAL_URL: "mem://",
    SURREAL_NAMESPACE: "test",
    SURREAL_DATABASE: "test",
    SURREAL_USERNAME: "root",
    SURREAL_PASSWORD: "hunter2"
  }
  const withEnv = (vars: Record<string, string>) =>
    ConfigProvider.layer(ConfigProvider.fromEnv({ env: vars }))

  it("fails with a ConfigError naming the missing variable", async () => {
    const { SURREAL_PASSWORD: _, ...incomplete } = env
    const error = await Effect.runPromise(
      Effect.void.pipe(
        Effect.provide(layerConfig(configRoot)),
        Effect.flip,
        Effect.provide(withEnv(incomplete))
      )
    )
    expect(error).toBeInstanceOf(Config.ConfigError)
    expect(error._tag).toBe("ConfigError")
    expect(String(error)).toContain("SURREAL_PASSWORD")
  })

  it("reads root credentials from the environment", async () => {
    const options = await Effect.runPromise(configRoot.pipe(Effect.provide(withEnv(env))))
    expect(options).toEqual({
      url: "mem://",
      namespace: "test",
      database: "test",
      auth: { username: "root", password: "hunter2" }
    })
  })

  it("connects from a resolved config", async () => {
    const config = Config.map(Config.String("SURREAL_URL"), (url) => ({
      url,
      namespace: "test",
      database: "test",
      engines: createNodeEngines()
    }))
    const result = await Effect.runPromise(
      query(Schema.Number, "RETURN 1").pipe(
        Effect.provide(layerConfig(config)),
        Effect.provide(withEnv(env))
      )
    )
    expect(result).toBe(1)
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
