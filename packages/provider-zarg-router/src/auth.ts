import { createHash, randomBytes } from "node:crypto"
import type { AuthInteraction, AuthRecord, Config } from "@zarg/model"
import { Redacted } from "effect"

export const routerBase = (value: string): string => {
  const u = new URL(value)
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password || u.search || u.hash || !/\/api\/v1\/?$/.test(u.pathname))
    throw new Error("Router URL must be an http(s) /api/v1 endpoint without credentials or query")
  return u.toString().replace(/\/$/, "")
}

// @scenario S-0139 S-0140
export const routerLogin = async (settings: Readonly<Record<string, Config.ConfigValue>>, i: AuthInteraction, f: typeof fetch = fetch): Promise<AuthRecord> => {
  const value = settings.base_url
  const base = routerBase(value === undefined ? "" : Redacted.isRedacted(value) ? Redacted.value(value) : value)
  const state = randomBytes(32).toString("base64url")
  const verifier = randomBytes(32).toString("base64url")
  const challenge = createHash("sha256").update(verifier).digest("base64url")
  let resolve!: (code: string) => void
  let reject!: (e: Error) => void
  const code = new Promise<string>((yes, no) => { resolve = yes; reject = no })
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch: req => {
      const u = new URL(req.url)
      if (req.method !== "GET" || u.pathname !== "/callback") return new Response("Not found", { status: 404 })
      if (u.searchParams.get("state") !== state || !u.searchParams.get("code")) return new Response("Invalid authorization callback", { status: 400 })
      resolve(u.searchParams.get("code")!)
      return new Response("Authorization received. Return to zarg to finish.", { headers: { "content-type": "text/plain" } })
    },
  })
  const callback = `http://127.0.0.1:${server.port}/callback`
  const cancel = () => reject(new Error("Login cancelled"))
  i.signal.addEventListener("abort", cancel, { once: true })
  try {
    i.signal.throwIfAborted()
    const query = new URLSearchParams({ callback_url: callback, code_challenge: challenge, code_challenge_method: "S256", state })
    i.notify({ type: "auth_url", url: `${base.slice(0, -7)}/auth?${query}` })
    const manual = i.prompt({ message: "Paste the final redirect URL", signal: i.signal }).then(value => {
      const u = new URL(value.trim()), expected = new URL(callback)
      if (u.origin !== expected.origin || u.pathname !== expected.pathname || u.searchParams.get("state") !== state || !u.searchParams.get("code")) throw new Error("Invalid authorization callback")
      return u.searchParams.get("code")!
    })
    const response = await f(`${base}/auth/keys`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: await Promise.race([code, manual]), code_verifier: verifier, code_challenge_method: "S256" }), signal: i.signal })
    if (!response.ok) throw new Error("Router refused authorization; try signing in again")
    const body = await response.json() as { key?: unknown }
    if (typeof body.key !== "string" || !body.key) throw new Error("Router returned no key")
    return { mode: "browser", binding: base, credential: { type: "api_key", key: body.key } }
  } finally { i.signal.removeEventListener("abort", cancel); server.stop(true) }
}
