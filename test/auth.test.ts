import { Effect } from "effect"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { run } from "../src/query.js"
import { authenticate, layer, signin, signup } from "../src/surreal.js"
import { hasSurreal, surrealServer } from "./helpers.js"

describe.skipIf(!hasSurreal)("auth", () => {
  const PORT = 18235
  const server = surrealServer(PORT)
  const rootLayer = layer({
    url: `ws://127.0.0.1:${PORT}`,
    namespace: "t",
    database: "t",
    auth: { username: "root", password: "root" }
  })

  beforeAll(server.start, 30_000)
  afterAll(server.stop)

  it("signs up a record user and authenticates with the issued token", async () => {
    const program = Effect.gen(function* () {
      yield* run(`DEFINE ACCESS account ON DATABASE TYPE RECORD
        SIGNUP ( CREATE user SET email = $email, pass = crypto::argon2::generate($pass) )
        SIGNIN ( SELECT * FROM user WHERE email = $email AND crypto::argon2::compare(pass, $pass) )
        DURATION FOR SESSION 1h;`)
      const tokens = yield* signup({
        namespace: "t",
        database: "t",
        access: "account",
        variables: { email: "a@b.c", pass: "pw" }
      })
      yield* authenticate(tokens.access)
      return tokens
    })

    const tokens = await Effect.runPromise(program.pipe(Effect.provide(rootLayer)))
    expect(typeof tokens.access).toBe("string")
  }, 15_000)

  it("re-authenticates with a signin token", async () => {
    const program = Effect.gen(function* () {
      const tokens = yield* signin({ username: "root", password: "root" })
      return yield* authenticate(tokens.access)
    })

    const tokens = await Effect.runPromise(program.pipe(Effect.provide(rootLayer)))
    expect(typeof tokens.access).toBe("string")
  }, 15_000)
})
