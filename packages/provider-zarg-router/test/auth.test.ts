import { expect, test } from "bun:test"
import { Effect, Redacted } from "effect"
import { makeZargRouter } from "../src"
import type { AuthRecord, AuthStore } from "@zarg/model"
const store = (): AuthStore => { let r: AuthRecord | undefined; return { read: async () => r, modify: async (_p, f) => (r = await f(r)), deviceId: async () => crypto.randomUUID() } }

// @scenario S-0139 S-0140 S-0141
test("router browser login binds PKCE key to configured prefix; wrong state cannot complete", async () => {
  const s = store()
  const p = makeZargRouter(fetch, s)
  expect(p.auth).toBeDefined()
  let exchange: any, url = ""
  const router = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: async req => {
    const path = new URL(req.url).pathname
    if (path === "/prefix/api/v1/auth/keys") { exchange = await req.json(); return Response.json({ key: "zt-router-browser-secret" }) }
    return Response.json({ data: [] })
  } })
  const abort = new AbortController()
  try {
    const login = p.auth!.login({ base_url: `${router.url}prefix/api/v1` }, {
      signal: abort.signal, notify: e => { url = e.url ?? url },
      prompt: () => new Promise(() => {}),
    })
    for (let n=0;!url && n<50;n++) await Bun.sleep(5)
    const auth = new URL(url)
    expect(auth.pathname).toBe("/prefix/auth")
    expect(auth.searchParams.get("code_challenge_method")).toBe("S256")
    const callback = new URL(auth.searchParams.get("callback_url")!)
    callback.searchParams.set("code", "zt-code")
    callback.searchParams.set("state", "wrong")
    expect((await fetch(callback)).status).toBe(400)
    callback.searchParams.set("state", auth.searchParams.get("state")!)
    expect((await fetch(callback)).status).toBe(200)
    const record = await login
    expect(record.credential?.key).toBe("zt-router-browser-secret")
    expect(Buffer.from(new Bun.CryptoHasher("sha256").update(exchange.code_verifier).digest()).toString("base64url")).toBe(auth.searchParams.get("code_challenge")!)
    await s.modify("zarg-router", () => record)
    const wrong = await Effect.runPromise(p.connect({ base_url: "http://127.0.0.1:1/api/v1", api_key: Redacted.make("manual") }))
    expect(await Effect.runPromise(Effect.flip(wrong.verify))).toMatchObject({ kind: "config" })
    await s.modify("zarg-router", () => ({ mode: "off" }))
    const off = await Effect.runPromise(p.connect({ base_url: `${router.url}prefix/api/v1`, api_key: Redacted.make("manual") }))
    expect(await Effect.runPromise(Effect.flip(off.verify))).toMatchObject({ kind: "config" })
  } finally { abort.abort(); router.stop(true) }
})
