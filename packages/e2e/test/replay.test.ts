import { expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { replay } from "../src/replay"

// A router that answers each completion with a new sample, and counts what reached it.
const upstream = () => {
  let n = 0
  const server = Bun.serve({
    port: 0,
    fetch: async (req) => {
      const path = new URL(req.url).pathname
      if (req.method === "GET") return Response.json({ models: ["m"] })
      n++
      return new Response(`data: {"answer":"sample ${n} for ${path}"}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } })
    },
  })
  return { url: `http://127.0.0.1:${server.port}/api/v1`, hits: () => n, stop: () => server.stop(true) }
}
const post = (base: string, path: string, body: unknown) => fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.text())

// @scenario S-0114
test("a model turn the cache has is replayed; a new one goes to the router and is kept only when its step passes", async () => {
  const up = upstream()
  const dir = mkdtempSync(join(tmpdir(), "zt-replay-"))
  try {
    const first = replay({ upstream: up.url, dir })
    first.begin(false)
    const a = await post(first.url, "/chat/completions", { messages: ["hi"] })
    expect(a).toContain("sample 1")
    expect(first.counts()).toEqual({ live: 1, replayed: 0 })
    await first.keep()
    // A failed step's turns are not kept.
    first.begin(false)
    await post(first.url, "/systemone", { state: "x" })
    first.drop()
    first.stop()

    // The next run: the same request, the same answer, and the router never sees it.
    const second = replay({ upstream: up.url, dir })
    second.begin(false)
    expect(await post(second.url, "/chat/completions", { messages: ["hi"] })).toBe(a)
    expect(up.hits()).toBe(2)
    // The same request again in one run is its next turn, not the first one again.
    expect(await post(second.url, "/chat/completions", { messages: ["hi"] })).toContain("sample 3")
    // The dropped decision was never kept.
    expect(await post(second.url, "/systemone", { state: "x" })).toContain("sample 4")
    // Other calls (models, warming) always go to the router.
    expect(await fetch(`${second.url}/models`).then((r) => r.json())).toEqual({ models: ["m"] })
    expect(second.counts()).toEqual({ live: 2, replayed: 1 })
    second.stop()
  } finally {
    up.stop()
  }
})

// @scenario S-0114
test("a retry goes live: it never replays the turns that just failed", async () => {
  const up = upstream()
  const dir = mkdtempSync(join(tmpdir(), "zt-replay-live-"))
  try {
    const r = replay({ upstream: up.url, dir })
    r.begin(false)
    await post(r.url, "/chat/completions", { messages: ["hi"] })
    await r.keep()
    r.stop()
    const again = replay({ upstream: up.url, dir })
    again.begin(true)
    expect(await post(again.url, "/chat/completions", { messages: ["hi"] })).toContain("sample 2")
    again.stop()
  } finally {
    up.stop()
  }
})

// @scenario S-0114
test("the world's own paths do not make a turn new: a run in another temp dir replays it", async () => {
  const up = upstream()
  const dir = mkdtempSync(join(tmpdir(), "zt-replay-world-"))
  try {
    const r = replay({ upstream: up.url, dir, normalize: (s) => s.replaceAll("/tmp/zarg-e2e-AAAA", "<world>") })
    r.begin(false)
    await post(r.url, "/chat/completions", { messages: ["read /tmp/zarg-e2e-AAAA/project/src/a.ts"] })
    await r.keep()
    r.stop()
    const again = replay({ upstream: up.url, dir, normalize: (s) => s.replaceAll("/tmp/zarg-e2e-BBBB", "<world>") })
    again.begin(false)
    expect(await post(again.url, "/chat/completions", { messages: ["read /tmp/zarg-e2e-BBBB/project/src/a.ts"] })).toContain("sample 1")
    expect(up.hits()).toBe(1)
    again.stop()
  } finally {
    up.stop()
  }
})
