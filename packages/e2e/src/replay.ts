import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

/** Where replayed model turns live: this machine's cache, never the repo (another machine proves live). */
export const REPLAY_DIR = process.env.E2E_REPLAY_DIR ?? join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "zarg", "e2e-replay")

export interface Replay {
  /** The base URL the project's provider points at (the upstream's path, on the proxy). */
  readonly url: string
  /** A step (or its retry) begins; a retry is `live`: it never replays. */
  readonly begin: (live: boolean) => void
  /** The step passed: its new turns are kept for the next run. */
  readonly keep: () => Promise<void>
  /** The step failed: its new turns are forgotten. */
  readonly drop: () => void
  readonly counts: () => { readonly live: number; readonly replayed: number }
  readonly stop: () => void
}

type Turn = { readonly status: number; readonly type: string; readonly body: string }
const MODEL_CALL = /\/(chat\/completions|systemone)$/

/**
 * A proxy in front of the router that replays model turns it has seen: the same request (after `normalize`,
 * the n-th time in this run) gets the answer the model gave it before, so code that did not change what it asks
 * re-proves without the model. Turns are kept only from steps that passed; everything else goes to the router.
 */
// @scenario S-0114
export const replay = (opts: { readonly upstream: string; readonly dir?: string; readonly normalize?: (s: string) => string }): Replay => {
  const dir = opts.dir ?? REPLAY_DIR
  const up = new URL(opts.upstream)
  const seen = new Map<string, number>()
  let pending: Array<Promise<readonly [string, Turn] | undefined>> = []
  let live = false
  let counts = { live: 0, replayed: 0 }
  const keyOf = async (path: string, body: string) => {
    const base = new Bun.CryptoHasher("sha256").update(`${path}\n${(opts.normalize ?? ((s) => s))(body)}`).digest("hex")
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return `${base}-${n}`
  }
  const server = Bun.serve({
    port: 0,
    idleTimeout: 0,
    fetch: async (req) => {
      const url = new URL(req.url)
      const target = `${up.origin}${url.pathname}${url.search}`
      const headers = new Headers(req.headers)
      headers.delete("host")
      if (req.method !== "POST" || !MODEL_CALL.test(url.pathname)) return fetch(target, { method: req.method, headers, body: req.method === "GET" || req.method === "HEAD" ? null : await req.arrayBuffer() })
      const body = await req.text()
      const key = await keyOf(url.pathname, body)
      const file = join(dir, `${key}.json`)
      if (!live && existsSync(file)) {
        const t = JSON.parse(readFileSync(file, "utf8")) as Turn
        counts = { ...counts, replayed: counts.replayed + 1 }
        return new Response(t.body, { status: t.status, headers: { "content-type": t.type } })
      }
      counts = { ...counts, live: counts.live + 1 }
      const res = await fetch(target, { method: "POST", headers, body })
      const type = res.headers.get("content-type") ?? "application/json"
      if (res.body === null || !res.ok) return new Response(await res.text(), { status: res.status, headers: { "content-type": type } })
      // The answer streams to the core as it comes, and is kept whole beside it.
      const [toCore, toCache] = res.body.tee()
      pending.push(new Response(toCache).text().then((text) => [key, { status: res.status, type, body: text }] as const, () => undefined))
      return new Response(toCore, { status: res.status, headers: { "content-type": type } })
    },
  })
  return {
    url: `http://127.0.0.1:${server.port}${up.pathname.replace(/\/$/, "")}`,
    begin: (l) => {
      live = l
      pending = []
    },
    keep: async () => {
      const turns = await Promise.all(pending)
      pending = []
      mkdirSync(dir, { recursive: true })
      for (const t of turns) if (t !== undefined) writeFileSync(join(dir, `${t[0]}.json`), JSON.stringify(t[1]))
    },
    drop: () => {
      pending = []
    },
    counts: () => counts,
    stop: () => server.stop(true),
  }
}
