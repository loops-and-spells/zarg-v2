import { fileURLToPath } from "node:url"
import { Effect, Redacted, Stream } from "effect"
import { routerBase, routerLogin } from "./auth"
import type { AuthStore } from "@zarg/model"
import { ModelError, openRouterWire, plain, type Provider, secret } from "@zarg/model"

const post = (url: string, body: unknown, f: typeof fetch, headers: Record<string, string> = {}) =>
  Effect.tryPromise({
    try: (signal) => f(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal }),
    catch: (e) => new ModelError({ kind: "transport", message: e instanceof Error ? e.message : String(e) }),
  }).pipe(
    Effect.flatMap((res) =>
      Effect.flatMap(
        Effect.promise(() => res.text().catch(() => "")),
        (text) => {
          if (!res.ok) return Effect.fail(new ModelError({ kind: "status", status: res.status, message: `${res.status} ${text}`.trim() }))
          return Effect.try({
            try: () => (text === "" ? {} : JSON.parse(text)) as unknown,
            catch: () => new ModelError({ kind: "stream", message: `bad JSON from ${url}` }),
          })
        },
      ),
    ),
  )

/**
 * zarg-router: local models behind an OpenRouter-compatible API. Completions need a key
 * (`zarg-router keys new`); /admin/warm does not.
 *   [providers.zarg-router]
 *   base_url = "${ZARG_ROUTER_URL}"
 *   api_key  = "${ZARG_ROUTER_API_KEY:-}"
 */
export const makeZargRouter = (f: typeof fetch = fetch, store?: AuthStore): Provider => ({
  ...(store ? { auth: { label: "Sign in through browser", login: (settings, i) => routerLogin(settings, i, f) } } : {}),
  name: "zarg-router",
  envKeys: ["ZARG_ROUTER_URL", "ZARG_ROUTER_API_KEY"],
  schemaFile: fileURLToPath(new URL("../.env.schema", import.meta.url)),
  settings: { base_url: "${ZARG_ROUTER_URL}", api_key: "${ZARG_ROUTER_API_KEY:-}" },
  connect: (settings) =>
    Effect.gen(function* () {
      const baseUrl = (yield* plain("zarg-router", settings, "base_url")).replace(/\/+$/, "")
      const origin = baseUrl.replace(/\/api\/v1$/, "")
      const manualKey = yield* secret("zarg-router", settings, "api_key")
      // @scenario S-0139 S-0141
      const current = Effect.tryPromise({ try: async () => {
        const record = await store?.read("zarg-router")
        if (record?.mode === "off") throw new Error("Signed out; choose a connection method in /providers")
        if (record?.mode === "browser") {
          if (record.binding !== routerBase(baseUrl) || !record.credential?.key) throw new Error("Router URL changed; sign in again in /providers")
          return Redacted.make(record.credential.key)
        }
        return manualKey
      }, catch: e => new ModelError({ kind: "config", message: e instanceof Error ? e.message : "Reconnect in /providers" }) })
      const client = Effect.map(current, apiKey => openRouterWire({ baseUrl, fetch: f, ...(apiKey ? { apiKey } : {}) }))
      const wire = {
        stream: (req: import("@zarg/model").WireRequest) => Stream.unwrap(Effect.map(client, c => c.stream(req))),
        models: Effect.flatMap(client, c => c.models),
        verify: Effect.flatMap(client, c => c.verify),
      }
      return {
        ...wire,
        warm: (model) => Effect.asVoid(post(`${origin}/admin/warm`, { model }, f)),
        systemone: (body) => Effect.flatMap(current, key => post(`${baseUrl}/systemone`, body, f, key ? { authorization: `Bearer ${Redacted.value(key)}` } : {})),
      }
    }),
})

export const zargRouter = makeZargRouter()
