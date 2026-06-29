/**
 * Engine classification by endpoint scheme. Informational only — the authoritative live-query
 * capability check is `client.isFeatureSupported(Features.LiveQueries)` at subscribe time.
 *
 * node vs wasm can't be told apart from the scheme (both register `mem://`), so every embedded
 * endpoint collapses to `"embedded"`.
 */
export type Engine = "websocket" | "http" | "embedded"

/** Classify the engine from a connection endpoint's scheme. */
export const engineFromEndpoint = (endpoint: string): Engine => {
  const i = endpoint.indexOf(":")
  const scheme = (i === -1 ? endpoint : endpoint.slice(0, i)).toLowerCase()
  if (scheme === "ws" || scheme === "wss") return "websocket"
  if (scheme === "http" || scheme === "https") return "http"
  return "embedded"
}
