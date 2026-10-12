import { afterEach, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Layer, Stream } from "effect"
import { HttpRouter } from "effect/unstable/http"
import type { Thread } from "@zarg/agent-host"
import { makeLog } from "../src/log"
import { makeInbox } from "../src/inbox"
import { Actions, api, ArchiveControl, Heartbeat, InboxControl, Log, PluginCommands, Prompts, ReconcileControl, SessionControl, Threads, Token, YoloControl } from "../src/server"

const handlers: Array<{ dispose: () => Promise<void> }> = []
afterEach(() => Promise.all(handlers.splice(0).map((h) => h.dispose())))
const grant = { kind: "grant", title: "backlog wants to write", why: "fs write", answers: [{ id: "once", label: "Allow once" }, { id: "deny", label: "Deny" }] }

const setup = async (opts: { paused?: () => boolean; thread?: Thread } = {}) => {
  const log = await Effect.runPromise(makeLog(mkdtempSync(join(tmpdir(), "zarg-ir-log-")), (t) => t))
  const inbox = await Effect.runPromise(makeInbox({ log, dir: mkdtempSync(join(tmpdir(), "zarg-ir-")) }))
  const none = () => Effect.succeed({ notice: "" })
  const web = HttpRouter.toWebHandler(
    api.pipe(
      Layer.provide([
        Layer.succeed(InboxControl, inbox),
        Layer.succeed(Threads, (opts.thread !== undefined ? { list: () => [], get: () => Effect.succeed(opts.thread), add: () => {} } : { list: () => [], get: () => Effect.succeed(undefined as never), add: () => {} }) as never),
        Layer.succeed(Log, log),
        Layer.succeed(Token, "tok"),
        Layer.succeed(Heartbeat, "5 seconds"),
        Layer.succeed(ReconcileControl, { turnOn: Effect.succeed({ on: true, pending: 0 }) } as never),
        Layer.succeed(PluginCommands, { list: () => [], run: none } as never),
        Layer.succeed(Actions, { act: none, answer: none, message: none } as never),
        Layer.succeed(Prompts, { answer: none, close: none } as never),
        Layer.succeed(ArchiveControl, { apply: none } as never),
        Layer.succeed(YoloControl, { set: (on: boolean) => Effect.succeed({ on }) } as never),
        Layer.succeed(SessionControl, { resume: Effect.succeed(true), isPaused: Effect.sync(() => opts.paused?.() ?? false) } as never),
      ]),
    ),
    { disableLogger: true },
  )
  handlers.push(web)
  const post = async (path: string, body: unknown) => {
    const res = await web.handler(new Request(`http://core${path}`, { method: "POST", headers: { authorization: "Bearer tok", "content-type": "application/json" }, body: JSON.stringify(body) }))
    return [res.status, await res.json()] as const
  }
  return { inbox, post, web }
}

// @scenario S-0093 S-0095 S-0096
test("POST /inbox/:id/answer answers; a second answer is 409 with the topic's state; batch, snooze and read routes", async () => {
  const { inbox, post } = await setup()
  const from = { plugin: "backlog" }
  const id = await Effect.runPromise(inbox.post(from, grant))
  expect(await post(`/inbox/${id}/answer`, { answer: "once" })).toEqual([200, { notice: "answered" }])
  expect(await post(`/inbox/${id}/answer`, { answer: "once" })).toEqual([409, { notice: "that topic is answered" }])
  const a = await Effect.runPromise(inbox.post(from, grant))
  const b = await Effect.runPromise(inbox.post(from, grant))
  expect(await post("/inbox/answer", { ids: [a, b], answer: "once" })).toEqual([200, { notice: "2 answered" }])
  expect((await post("/inbox/answer", { answer: "once" }))[0]).toBe(400)
  const c = await Effect.runPromise(inbox.post(from, grant))
  expect(await post(`/inbox/${c}/snooze`, {})).toEqual([200, { notice: "snoozed until it changes" }])
  const r = await Effect.runPromise(inbox.post(from, { kind: "report", title: "done", why: "run" }))
  expect(await post(`/inbox/${r}/read`, {})).toEqual([200, { notice: "read" }])
  const q = await Effect.runPromise(inbox.post(from, grant))
  expect(await post(`/inbox/${q}/reply`, { text: "why?" })).toEqual([200, { notice: "sent" }])
  expect((await post(`/inbox/${q}/reply`, {}))[0]).toBe(409)
})

// @scenario S-0134 S-0135
test("review routes preserve drafts on conflicts and unavailable owners, including malformed submit bodies", async () => {
  const { inbox, post } = await setup()
  const entry = { id: "F-1", version: "v1", ref: "gherkin/scenario:S-1", title: "Finding", note: "Finding", kind: "gap", severity: "high" as const, status: "pending" as const, created: 1, updated: 1, history: [] }
  const id = await Effect.runPromise(inbox.post({ plugin: "backlog" }, { kind: "feedback", title: "Review", why: "review", review: [entry] }))
  const entries = [{ id: entry.id, version: entry.version, decision: "accept" as const, comment: "Keep this." }]
  expect((await post(`/inbox/${id}/review-draft`, { revision: 0, entries }))[0]).toBe(200)
  expect((await post(`/inbox/${id}/review-draft`, { revision: 0, entries: [] }))[0]).toBe(409)
  expect((await post(`/inbox/${id}/review-submit`, { revision: 1 }))[0]).toBe(409)
  expect((await post(`/inbox/${id}/review-submit`, null))[0]).toBe(409)
  expect(inbox.list()[0]?.reviewDraft?.entries).toEqual(entries)
})

// @scenario S-0125
const message = (id: string) => ({ id, role: "user", content: "hello" })
test("POST /runs refuses a message run while paused; a resume-only run proceeds; a retry after resume carries the message", async () => {
  let paused = true
  let ran = 0
  const calls: Array<{ runId?: string; message?: string; resume?: Array<{ interruptId: string; status?: string }> }> = []
  const thread = { id: "main", focus: [], run: (call: { runId?: string; message?: string; resume?: Array<{ interruptId: string; status?: string }> }) => (ran += 1, calls.push(call), Stream.empty), wake: Effect.void, stop: Effect.void, status: () => "idle" } as never as Thread
  const { web } = await setup({ paused: () => paused, thread })
  // `/runs` answers with an SSE stream, so a proceeding run is judged by status (the body drained, not parsed).
  const status = async (body: unknown) => {
    const res = await web.handler(new Request("http://core/runs", { method: "POST", headers: { authorization: "Bearer tok", "content-type": "application/json" }, body: JSON.stringify(body) }))
    await res.text()
    return res.status
  }
  const run = { threadId: "main", runId: "r-1", messages: [message("m-1")] }
  const refused = await web.handler(new Request("http://core/runs", { method: "POST", headers: { authorization: "Bearer tok", "content-type": "application/json" }, body: JSON.stringify(run) }))
  expect([refused.status, await refused.json()]).toEqual([409, { error: "zarg is paused — POST /resume first" }])
  expect(ran).toBe(0)
  expect(await status({ ...run, messages: [], resume: [{ interruptId: "inq-1", status: "resolved" }] })).toBe(200)
  expect(ran).toBe(1)
  paused = false
  expect(await status({ ...run, messages: [message("m-2")] })).toBe(200)
  expect(ran).toBe(2)
  // The refusal must not have marked m-1 seen: the same RunAgentInput re-posted after /resume delivers its message.
  expect(await status(run)).toBe(200)
  expect(ran).toBe(3)
  expect(calls[2]).toEqual({ runId: "r-1", message: "hello" })
})
