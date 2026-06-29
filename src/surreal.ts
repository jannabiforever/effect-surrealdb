import { Config, Context, Effect, Exit, Layer, Redacted } from "effect"
import type { ConfigError, Scope } from "effect"
import { Surreal as SurrealClient } from "surrealdb"
import type {
  AccessRecordAuth,
  AnyAuth,
  ConnectOptions,
  Engines,
  NamespaceDatabase,
  SqlExportOptions,
  Token,
  Tokens,
  VersionInfo
} from "surrealdb"
import { AuthError, ConnectionError, QueryError } from "./error.js"
import { engineFromEndpoint, type Engine } from "./internal/engine.js"
import { Queryable } from "./queryable.js"

/** The live connection held by the {@link Surreal} service. */
export interface SurrealConnection {
  readonly client: SurrealClient
  /** Engine inferred from the endpoint scheme (drives live-query capability). */
  readonly engine: Engine
}

/**
 * The connection service: a live `Surreal` client whose lifecycle is bound to a `Scope`.
 *
 * Built by {@link layer} / {@link make}, which connect (applying namespace, database, and
 * authentication) on acquire and `close` on release.
 */
export class Surreal extends Context.Tag("effect-surrealdb/Surreal")<
  Surreal,
  SurrealConnection
>() {}

/** Options for opening a connection. */
export interface SurrealOptions {
  /** Endpoint, e.g. `wss://…`, `https://…`, `mem://`, `surrealkv://…`. */
  readonly url: string | URL
  readonly namespace?: string
  readonly database?: string
  /** Connection-wide authentication (reused across sessions and reconnects). */
  readonly auth?: NonNullable<ConnectOptions["authentication"]>
  /**
   * Engine map for non-remote endpoints. WebSocket/HTTP work out of the box; embedded engines
   * are injected here from the optional peers, e.g. `createNodeEngines()` / `createWasmEngines()`.
   */
  readonly engines?: Engines
}

const endpointHref = (url: string | URL): string => (typeof url === "string" ? url : url.href)

/**
 * Acquire a connected client as a scoped resource: connect on acquire, `close` on release.
 * Prefer {@link layer} unless you are composing into an existing scope yourself.
 */
export const make = (
  options: SurrealOptions
): Effect.Effect<SurrealConnection, ConnectionError, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: async () => {
        const client =
          options.engines !== undefined
            ? new SurrealClient({ engines: options.engines })
            : new SurrealClient()

        const connectOpts: ConnectOptions = {}
        if (options.namespace !== undefined) connectOpts.namespace = options.namespace
        if (options.database !== undefined) connectOpts.database = options.database
        if (options.auth !== undefined) connectOpts.authentication = options.auth

        await client.connect(options.url, connectOpts)
        return { client, engine: engineFromEndpoint(endpointHref(options.url)) }
      },
      catch: (cause) => new ConnectionError({ cause })
    }),
    ({ client }) => Effect.tryPromise(() => client.close()).pipe(Effect.ignore)
  )

/** Derives the {@link Queryable} service from the live connection. */
const queryableLayer = Layer.effect(
  Queryable,
  Effect.map(Surreal, ({ client }) => client)
)

/** A `Layer` providing the {@link Surreal} and {@link Queryable} services from static options. */
export const layer = (options: SurrealOptions): Layer.Layer<Surreal | Queryable, ConnectionError> =>
  Layer.provideMerge(queryableLayer, Layer.scoped(Surreal, make(options)))

/** A `Layer` providing the {@link Surreal} and {@link Queryable} services from a resolved `Config`. */
export const layerConfig = (
  config: Config.Config<SurrealOptions>
): Layer.Layer<Surreal | Queryable, ConnectionError | ConfigError.ConfigError> =>
  Layer.provideMerge(queryableLayer, Layer.scoped(Surreal, Effect.flatMap(config, make)))

/**
 * A `Config` for the common root-auth setup, read from the environment:
 * `SURREAL_URL`, `SURREAL_NAMESPACE`, `SURREAL_DATABASE`, `SURREAL_USERNAME`, `SURREAL_PASSWORD`.
 */
export const configRoot: Config.Config<SurrealOptions> = Config.map(
  Config.all({
    url: Config.string("SURREAL_URL"),
    namespace: Config.string("SURREAL_NAMESPACE"),
    database: Config.string("SURREAL_DATABASE"),
    username: Config.string("SURREAL_USERNAME"),
    password: Config.redacted("SURREAL_PASSWORD")
  }),
  ({ url, namespace, database, username, password }): SurrealOptions => ({
    url,
    namespace,
    database,
    auth: { username, password: Redacted.value(password) }
  })
)

/** Switch the active namespace/database on the connection. */
export const use = (
  what: NamespaceDatabase
): Effect.Effect<NamespaceDatabase, ConnectionError, Surreal> =>
  Effect.flatMap(Surreal, ({ client }) =>
    Effect.tryPromise({
      try: () => client.use(what),
      catch: (cause) => new ConnectionError({ cause })
    })
  )

/** Authenticate the current session, returning the issued tokens. */
export const signin = (auth: AnyAuth): Effect.Effect<Tokens, AuthError, Surreal> =>
  Effect.flatMap(Surreal, ({ client }) =>
    Effect.tryPromise({
      try: () => client.signin(auth),
      catch: (cause) => new AuthError({ cause })
    })
  )

/** Sign up against a record access method, returning the issued tokens. */
export const signup = (auth: AccessRecordAuth): Effect.Effect<Tokens, AuthError, Surreal> =>
  Effect.flatMap(Surreal, ({ client }) =>
    Effect.tryPromise({
      try: () => client.signup(auth),
      catch: (cause) => new AuthError({ cause })
    })
  )

/** Authenticate the current session with an existing token. */
export const authenticate = (token: Token | Tokens): Effect.Effect<Tokens, AuthError, Surreal> =>
  Effect.flatMap(Surreal, ({ client }) =>
    Effect.tryPromise({
      try: () => client.authenticate(token),
      catch: (cause) => new AuthError({ cause })
    })
  )

/** Invalidate the current session's authentication. */
export const invalidate: Effect.Effect<void, AuthError, Surreal> = Effect.flatMap(
  Surreal,
  ({ client }) =>
    Effect.tryPromise({
      try: () => client.invalidate(),
      catch: (cause) => new AuthError({ cause })
    })
)

/** Define a session parameter usable as `$name` in subsequent queries (SurrealQL `LET`). */
export const setParam = (name: string, value: unknown): Effect.Effect<void, QueryError, Surreal> =>
  Effect.flatMap(Surreal, ({ client }) =>
    Effect.tryPromise({
      try: () => client.set(name, value),
      catch: (cause) => new QueryError({ query: `LET $${name}`, cause })
    })
  )

/** Remove a previously defined session parameter. */
export const unsetParam = (name: string): Effect.Effect<void, QueryError, Surreal> =>
  Effect.flatMap(Surreal, ({ client }) =>
    Effect.tryPromise({
      try: () => client.unset(name),
      catch: (cause) => new QueryError({ query: `UNSET $${name}`, cause })
    })
  )

/** The version of the connected SurrealDB instance, e.g. `"surrealdb-3.0.2"`. */
export const version: Effect.Effect<string, ConnectionError, Surreal> = Effect.flatMap(
  Surreal,
  ({ client }) =>
    Effect.tryPromise({
      try: () => client.version() as Promise<VersionInfo>,
      catch: (cause) => new ConnectionError({ cause })
    }).pipe(Effect.map((info) => info.version))
)

/** Export the database as a SurrealQL string. */
export const exportDb = (
  options?: Partial<SqlExportOptions>
): Effect.Effect<string, QueryError, Surreal> =>
  Effect.flatMap(Surreal, ({ client }) =>
    Effect.tryPromise({
      try: () => (options === undefined ? client.export() : client.export(options)),
      catch: (cause) => new QueryError({ query: "EXPORT", cause })
    })
  )

/** Import SurrealQL into the database. */
export const importDb = (
  input: string | Blob | ReadableStream
): Effect.Effect<void, QueryError, Surreal> =>
  Effect.flatMap(Surreal, ({ client }) =>
    Effect.tryPromise({
      try: () => client.import(input),
      catch: (cause) => new QueryError({ query: "IMPORT", cause })
    })
  )

/**
 * Run `effect` inside a SurrealDB transaction: it commits when `effect` succeeds and cancels
 * (rolls back) when it fails or is interrupted.
 *
 * The transaction handle is supplied as {@link Queryable}, so `query` / `run` / `Crud` /
 * `Repository` used within `effect` execute against the transaction automatically.
 */
export const transaction = <A, E, R>(
  effect: Effect.Effect<A, E, R>
): Effect.Effect<A, E | QueryError, Surreal | Exclude<R, Queryable>> =>
  Effect.flatMap(Surreal, ({ client }) =>
    Effect.acquireUseRelease(
      Effect.tryPromise({
        try: () => client.beginTransaction(),
        catch: (cause) => new QueryError({ query: "BEGIN TRANSACTION", cause })
      }),
      (txn) =>
        effect.pipe(
          Effect.provideService(Queryable, txn),
          Effect.zipLeft(
            Effect.tryPromise({
              try: () => txn.commit(),
              catch: (cause) => new QueryError({ query: "COMMIT TRANSACTION", cause })
            })
          )
        ),
      (txn, exit) =>
        Exit.isFailure(exit)
          ? Effect.tryPromise(() => txn.cancel()).pipe(Effect.ignore)
          : Effect.void
    )
  )
