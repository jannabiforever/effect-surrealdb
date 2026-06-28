/**
 * Engine classification by endpoint scheme, used to gate engine-specific features (live queries).
 *
 * The node-vs-wasm choice for embedded endpoints is the caller's, made by injecting the matching
 * engine map — it can't be inferred from the scheme (both register `mem://`), so both collapse to
 * `"embedded"`.
 */
export type Engine = "websocket" | "http" | "embedded"

/** Live queries are available on every engine except plain HTTP. */
export const supportsLive = (engine: Engine): boolean => engine !== "http"

/** Classify the engine from a connection endpoint's scheme. */
export const engineFromEndpoint = (endpoint: string): Engine => {
  const i = endpoint.indexOf(":")
  const scheme = (i === -1 ? endpoint : endpoint.slice(0, i)).toLowerCase()
  if (scheme === "ws" || scheme === "wss") return "websocket"
  if (scheme === "http" || scheme === "https") return "http"
  return "embedded"
}
