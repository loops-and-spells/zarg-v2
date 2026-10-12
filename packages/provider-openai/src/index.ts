import { fileURLToPath } from "node:url"
import { Effect, Redacted, Stream } from "effect"
import { createModels, getSupportedThinkingLevels } from "@earendil-works/pi-ai/models"
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai"
import type { Credential, CredentialStore, ThinkingLevel } from "@earendil-works/pi-ai"
import { ModelError, secret, type AuthStore, type AuthCredential, type Provider, type StreamEvent } from "@zarg/model"
import { contextFor } from "./stream"

const failure = () => new ModelError({ kind: "config", message: "OpenAI authentication failed; reconnect in /providers" })

// @scenario S-0139 S-0141
export const makeOpenAI = (store: AuthStore): Provider => {
  const native = openaiProvider()
  return {
    name: "openai",
    verificationLabel: "configured",
    schemaFile: fileURLToPath(new URL("../.env.schema", import.meta.url)),
    envKeys: ["OPENAI_BASE_URL", "OPENAI_API_KEY"],
    settings: { base_url: "${OPENAI_BASE_URL}", api_key: "${OPENAI_API_KEY:-}" },
    auth: {
      label: "Sign in with ChatGPT",
      login: async (_settings, interaction) => {
        const device = await store.deviceId()
        const credential = await native.auth.oauth!.login(interaction, { agentName: "zarg", getDeviceId: () => device })
        return { mode: "browser", credential }
      },
    },
    connect: settings => Effect.gen(function* () {
      const key = yield* secret("openai", settings, "api_key")
      const manual: Credential | undefined = key ? { type: "api_key", key: Redacted.value(key) } : undefined
      const select = (r: Awaited<ReturnType<AuthStore["read"]>>): Credential | undefined => r?.mode === "off" ? undefined : r?.mode === "browser" ? r.credential as Credential : manual
      const credentials: CredentialStore = {
        read: async () => select(await store.read("openai")),
        list: async () => { const c = select(await store.read("openai")); return c ? [{ providerId: "openai", type: c.type }] : [] },
        modify: async (_id, f) => {
          let result: Credential | undefined
          await store.modify("openai", async r => {
            const current = select(r)
            const changed = await f(current)
            result = changed ?? current
            // Only the OAuth refresh path writes here. Login is committed by the host.
            return r?.mode === "browser" && changed !== undefined && changed !== current ? { ...r, credential: changed as AuthCredential } : undefined
          })
          return result
        },
        delete: async () => { await store.modify("openai", () => ({ mode: "off" })) },
      }
      const models = createModels({ credentials, authContext: { env: async () => undefined, fileExists: async () => false } })
      models.setProvider(native)
      const verify = Effect.tryPromise({ try: async () => {
        if (!await models.getAuth("openai")) throw new Error()
      }, catch: failure })
      return {
        verify,
        models: Effect.flatMap(verify, () => Effect.tryPromise({ try: async () => (await models.getAvailable("openai")).map(m => ({
          id: m.id, contextLength: m.contextWindow, maxOutputTokens: m.maxTokens, supportsTools: true,
          reasoningEfforts: getSupportedThinkingLevels(m), capabilities: [], state: undefined,
        })), catch: failure })),
        stream: req => Stream.unwrap(Effect.sync(() => {
          const abort = new AbortController()
          const run = async function* (): AsyncGenerator<StreamEvent> {
            const auth = await models.getAuth("openai", { signal: abort.signal })
            if (!auth) throw failure()
            const model = models.getModel("openai", req.model)
            if (!model) throw new ModelError({ kind: "limits", message: "OpenAI model is not in the supported catalog" })
            if (req.outputSchema && req.tools?.length) throw new ModelError({ kind: "config", message: "Structured output cannot be combined with tools" })
            const baseUrl = settings.base_url
            // Bind endpoint and credential from one resolution, not a later mode read.
            const isManual = manual?.type === "api_key" && auth.auth.apiKey === manual.key
            const selected = isManual ? { ...model, ...(typeof baseUrl === "string" && baseUrl ? { baseUrl } : {}) } : model
            const options = {
              ...auth.auth,
              signal: abort.signal, timeoutMs: 300_000,
              ...(req.maxTokens !== undefined ? { maxTokens: req.maxTokens } : {}),
              ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
              ...(req.reasoning ? { reasoning: (req.reasoning.enabled === false ? "off" : req.reasoning.effort ?? "medium") as ThinkingLevel } : {}),
              ...(req.outputSchema ? { samplingParams: { text: { format: { type: "json_schema", name: "response", strict: true, schema: req.outputSchema } } } } : {}),
            }
            for await (const event of models.streamSimple(selected, contextFor(req), options)) {
              if (event.type === "text_delta") yield { type: "text", delta: event.delta }
              if (event.type === "thinking_delta") yield { type: "reasoning", delta: event.delta }
              if (event.type === "toolcall_end") yield { type: "toolCall", call: { id: event.toolCall.id, type: "function", function: { name: event.toolCall.name, arguments: JSON.stringify(event.toolCall.arguments) } } }
              if (event.type === "error") throw new ModelError({ kind: "stream", message: "OpenAI request failed; check access in /providers and retry" })
              if (event.type === "done") {
                const u = event.message.usage
                yield { type: "usage", usage: { promptTokens: u.input + u.cacheRead + u.cacheWrite, completionTokens: u.output, reasoningTokens: u.reasoning ?? 0, cacheHitTokens: u.cacheRead, cacheMissTokens: u.input } }
                yield { type: "done", finishReason: event.reason === "toolUse" ? "tool_calls" : event.reason }
              }
            }
          }
          return Stream.fromAsyncIterable(run(), e => e instanceof ModelError ? e : failure()).pipe(Stream.ensuring(Effect.sync(() => abort.abort())))
        })),
      }
    }),
  }
}
