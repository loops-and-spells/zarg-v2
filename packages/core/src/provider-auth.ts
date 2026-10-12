import type { AuthStore, Config, Provider } from "@zarg/model"

type Attempt = { abort: AbortController; url?: string | undefined; message: string; pending: boolean; answer?: ((text: string) => void) | undefined; task?: Promise<void> }
export type AuthAnswer = { readonly notice: string; readonly openUrl?: string }

// @scenario S-0139 S-0140 S-0141
/** Credentials and callback inputs remain in this live controller, never in view events. */
export const makeProviderAuth = (
  store: AuthStore,
  connected: (provider: Provider) => Promise<void>,
  changed: () => void,
  timeoutMs = 600_000,
) => {
  const attempts = new Map<string, Attempt>()
  const status = (id: string) => {
    const a = attempts.get(id)
    return { pending: a?.pending ?? false, message: a?.message ?? "", hasLink: !!a?.url }
  }
  const cancel = (id: string) => {
    const a = attempts.get(id)
    if (!a?.pending) return
    a.pending = false
    a.message = "Sign-in cancelled; previous connection kept"
    a.url = undefined
    a.abort.abort()
    a.answer = undefined
    changed()
  }
  const start = async (provider: Provider, settings: Readonly<Record<string, Config.ConfigValue>>): Promise<AuthAnswer> => {
    cancel(provider.name)
    if (!provider.auth) return { notice: "This provider uses manual settings" }
    const revision = (await store.read(provider.name))?.revision
    const a: Attempt = { abort: new AbortController(), message: "Starting browser sign-in", pending: true }
    attempts.set(provider.name, a)
    let first!: (result: AuthAnswer) => void
    const ready = new Promise<AuthAnswer>(resolve => { first = resolve })
    const timer = setTimeout(() => { cancel(provider.name); a.message = "Sign-in expired; try again"; changed() }, timeoutMs)
    a.task = (async () => {
      try {
        const record = await provider.auth!.login(settings, {
          signal: a.abort.signal,
          notify: event => {
            if (a.abort.signal.aborted) return
            if (event.type === "auth_url" && event.url) {
              const u = new URL(event.url)
              if (!["http:", "https:"].includes(u.protocol)) throw new Error()
              a.url = u.toString()
              a.message = "Waiting for browser approval · paste the final redirect URL when needed"
              first({ notice: a.message, openUrl: a.url })
            }
            changed()
          },
          prompt: prompt => new Promise<string>((resolve, reject) => {
            const signal = prompt.signal ? AbortSignal.any([a.abort.signal, prompt.signal]) : a.abort.signal
            if (signal.aborted) { reject(new Error("Cancelled")); return }
            const aborted = () => { a.answer = undefined; reject(new Error("Cancelled")) }
            signal.addEventListener("abort", aborted, { once: true })
            a.answer = text => { signal.removeEventListener("abort", aborted); a.answer = undefined; resolve(text) }
          }),
        })
        a.abort.signal.throwIfAborted()
        if (attempts.get(provider.name) !== a) return
        await store.modify(provider.name, async current => {
          a.abort.signal.throwIfAborted()
          if (current?.revision !== revision) throw new Error("Connection changed elsewhere")
          await connected(provider)
          a.abort.signal.throwIfAborted()
          return { ...record, revision: crypto.randomUUID() }
        }, { signal: a.abort.signal })
        a.message = "Signed in · choose model roles with /models"
        a.url = undefined
      } catch {
        if (!a.abort.signal.aborted) a.message = "Sign-in failed; check browser approval or callback port, then retry"
      } finally {
        clearTimeout(timer)
        a.pending = false
        a.answer = undefined
        a.abort.abort()
        first({ notice: a.message })
        if (attempts.get(provider.name) === a) changed()
      }
    })()
    changed()
    return ready
  }
  return {
    start, status, cancel,
    link: (id: string): AuthAnswer => {
      const a = attempts.get(id)
      return a?.pending && a.url ? { notice: "Continue in your browser", openUrl: a.url } : { notice: "Start sign-in first" }
    },
    input: (id: string, value: string): AuthAnswer => {
      const a = attempts.get(id)
      if (!a?.pending || !a.answer) return { notice: "No authorization input is waiting" }
      if (!value.trim() || value.length > 16_384) return { notice: "Paste the complete redirect URL" }
      a.answer(value.trim())
      return { notice: "Completing authorization" }
    },
    logout: async (id: string) => { cancel(id); await store.modify(id, () => ({ mode: "off", revision: crypto.randomUUID() })); attempts.delete(id); changed() },
    manual: async (id: string) => { cancel(id); await store.modify(id, () => ({ mode: "manual", revision: crypto.randomUUID() })); attempts.delete(id); changed() },
    close: () => { for (const id of attempts.keys()) cancel(id) },
  }
}
