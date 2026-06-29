import { execSync, spawn, type ChildProcess } from "node:child_process"

/** Whether the `surreal` binary is available — server-backed tests skip when it is not. */
export const hasSurreal = (() => {
  try {
    execSync("surreal version", { stdio: "ignore" })
    return true
  } catch {
    return false
  }
})()

/** A throwaway in-memory `surreal` server for tests that need a real WebSocket/HTTP connection. */
export const surrealServer = (port: number) => {
  let proc: ChildProcess | undefined
  return {
    start: async () => {
      proc = spawn(
        "surreal",
        ["start", "--user", "root", "--pass", "root", "--bind", `127.0.0.1:${port}`, "memory"],
        { stdio: "ignore" }
      )
      for (let i = 0; i < 100; i++) {
        try {
          const res = await fetch(`http://127.0.0.1:${port}/health`)
          if (res.ok) return
        } catch {
          // server not up yet
        }
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      throw new Error("surreal server did not become ready")
    },
    stop: () => {
      proc?.kill("SIGKILL")
    }
  }
}
