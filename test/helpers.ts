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

/** Recent servers do not create namespaces/databases on first use, so define the tests' `t`/`t`. */
const defineTestDatabase = async (port: number) => {
  const res = await fetch(`http://127.0.0.1:${port}/sql`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: `Basic ${Buffer.from("root:root").toString("base64")}`
    },
    body: "DEFINE NAMESPACE IF NOT EXISTS t; USE NS t; DEFINE DATABASE IF NOT EXISTS t;"
  })
  const body = await res.text()
  if (!res.ok) throw new Error(`defining the test database failed: ${res.status} ${body}`)
  const results = JSON.parse(body) as ReadonlyArray<{ readonly status: string }>
  if (results.some((result) => result.status !== "OK")) {
    throw new Error(`defining the test database failed: ${body}`)
  }
}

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
      let ready = false
      for (let i = 0; i < 100; i++) {
        try {
          const res = await fetch(`http://127.0.0.1:${port}/health`)
          if (res.ok) {
            ready = true
            break
          }
        } catch {
          // server not up yet
        }
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      if (!ready) throw new Error("surreal server did not become ready")
      await defineTestDatabase(port)
    },
    stop: () => {
      proc?.kill("SIGKILL")
    }
  }
}
