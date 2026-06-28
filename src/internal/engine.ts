import type { Surreal as SurrealClient } from "surrealdb"

/** Supported connection engines. Live queries require WebSocket or an embedded engine. */
export type Engine = "websocket" | "http" | "node" | "wasm"

/** Whether the engine can serve live queries (everything except plain HTTP). */
export const supportsLive = (engine: Engine): boolean => engine !== "http"

/** Infer the engine from a connection endpoint scheme. */
export const engineFromEndpoint = (endpoint: string): Engine => {
  if (endpoint.startsWith("ws")) return "websocket"
  if (endpoint.startsWith("http")) return "http"
  if (endpoint.startsWith("mem") || endpoint.startsWith("indxdb")) return "wasm"
  if (endpoint.startsWith("surrealkv") || endpoint.startsWith("rocksdb")) return "node"
  return "websocket"
}

// TODO(v1): build `new Surreal({ engines })`, lazily importing @surrealdb/node / @surrealdb/wasm
//           (optional peers) only when the inferred engine needs them.
export type ClientFactory = () => SurrealClient
