import { Context } from "effect"
import type { Surreal as SurrealClient } from "surrealdb"

/**
 * The connection service: a live `Surreal` client whose lifecycle is bound to a `Scope`.
 *
 * Scope (v1): connect / use(ns, db) / signin / close / ping. Constructed by the engine-specific
 * layers (see `internal/engine.ts`); engine is selected from the endpoint scheme.
 */
export class Surreal extends Context.Tag("effect-surrealdb/Surreal")<
  Surreal,
  {
    readonly client: SurrealClient
  }
>() {}

// TODO(v1): `layer(config)` — acquireRelease(connect → use(ns, db) → signin, close),
//           credentials/namespace/database sourced from `Config`.
