import { expect, test } from "bun:test"
import { Effect } from "effect"
import { makeInbox } from "../src/inbox"
import { makeLog } from "../src/log"
import { dirs } from "./inbox-helper"

const entry = {
  id: "F-00000001",
  version: "v1",
  ref: "gherkin/scenario:S-0001",
  title: "Missing denial",
  kind: "gap",
  severity: "high" as const,
  note: "No denial path.",
  created: 100,
  updated: 100,
  status: "pending" as const,
  history: [],
}
const choice = { id: entry.id, version: entry.version, decision: "accept" as const, comment: "Keep the reason visible." }
const setup = async (reviewed?: Parameters<typeof makeInbox>[0]["reviewed"]) => {
  const d = dirs()
  const log = await Effect.runPromise(makeLog(d.log, (t) => t))
  const inbox = await Effect.runPromise(makeInbox({ log, dir: d.dir, ...(reviewed ? { reviewed } : {}) }))
  const id = await Effect.runPromise(
    inbox.post({ plugin: "backlog" }, { kind: "feedback", key: "ask:Journey", title: "Journey", why: "review", review: [entry] }),
  )
  return { inbox, id, log, d }
}
// @scenario S-0134
test("structured entries and versioned drafts survive a restart without dispatch", async () => {
  const { inbox, id, log, d } = await setup()
  expect(inbox.list()[0]?.review).toEqual([entry])
  expect(await Effect.runPromise(inbox.draftReview(id, { revision: 0, entries: [choice] }))).toMatchObject({ ok: true })
  const restored = await Effect.runPromise(makeInbox({ log, dir: d.dir }))
  expect(restored.list()[0]?.reviewDraft).toEqual({ revision: 1, entries: [choice] })
  expect(restored.list()[0]?.state).toBe("open")
})
// @scenario S-0135
test("submit routes the entire draft once, keeps the topic open and clears only a successful draft", async () => {
  const calls: unknown[] = []
  const { inbox, id } = await setup((_t, entries) =>
    Effect.sync(() => {
      calls.push(entries)
      return { ok: true, notice: "queued" }
    }),
  )
  await Effect.runPromise(inbox.draftReview(id, { revision: 0, entries: [choice] }))
  expect(await Effect.runPromise(inbox.submitReview(id, 1))).toEqual({ ok: true, notice: "queued" })
  expect(calls).toEqual([[choice]])
  expect(inbox.list()[0]?.state).toBe("open")
  expect(inbox.list()[0]?.reviewDraft?.entries).toEqual([])
  expect((await Effect.runPromise(inbox.submitReview(id, 1))).ok).toBe(false)
})
test("concurrent submits dispatch once and an owner error preserves the draft", async () => {
  let calls = 0
  const a = await setup(() => Effect.gen(function* () {
    calls++
    yield* Effect.sleep("10 millis")
    return { ok: true, notice: "queued" }
  }))
  await Effect.runPromise(a.inbox.draftReview(a.id, { revision: 0, entries: [choice] }))
  const results = await Promise.all([a.inbox.submitReview(a.id, 1), a.inbox.submitReview(a.id, 1)].map(e => Effect.runPromise(e)))
  expect(calls).toBe(1)
  expect(results.map(r => r.ok)).toEqual([true, false])
  const b = await setup(() => Effect.fail("owner disconnected"))
  await Effect.runPromise(b.inbox.draftReview(b.id, { revision: 0, entries: [choice] }))
  expect((await Effect.runPromise(b.inbox.submitReview(b.id, 1))).ok).toBe(false)
  expect(b.inbox.list()[0]?.reviewDraft?.entries).toEqual([choice])
})
test("malformed, duplicate, foreign and stale drafts never change the saved draft", async () => {
  const { inbox, id } = await setup()
  for (const entries of [[{ ...choice, id: "elsewhere" }], [{ ...choice, version: "old" }], [choice, choice], [{ ...choice, decision: "run-code" }], null])
    expect((await Effect.runPromise(inbox.draftReview(id, { revision: 0, entries }))).ok).toBe(false)
  expect(inbox.list()[0]?.reviewDraft).toBeUndefined()
  await Effect.runPromise(inbox.draftReview(id, { revision: 0, entries: [choice] }))
  expect((await Effect.runPromise(inbox.draftReview(id, { revision: 0, entries: [] }))).ok).toBe(false)
})
test("a refused dispatch or missing refinement comment preserves all choices", async () => {
  const { inbox, id } = await setup(() => Effect.succeed({ ok: false, notice: "journey is locked" }))
  await Effect.runPromise(inbox.draftReview(id, { revision: 0, entries: [choice] }))
  expect((await Effect.runPromise(inbox.submitReview(id, 1))).ok).toBe(false)
  expect(inbox.list()[0]?.reviewDraft?.entries).toEqual([choice])
  await Effect.runPromise(inbox.draftReview(id, { revision: 1, entries: [{ ...choice, decision: "refine", comment: " " }] }))
  expect((await Effect.runPromise(inbox.submitReview(id, 2))).ok).toBe(false)
})
test("owner projection changes do not erase a draft or permit review topics to be read as reports", async () => {
  const { inbox, id } = await setup()
  await Effect.runPromise(inbox.draftReview(id, { revision: 0, entries: [choice] }))
  await Effect.runPromise(
    inbox.post({ plugin: "backlog" }, { kind: "feedback", key: "ask:Journey", title: "Journey", why: "review", review: [{ ...entry, version: "v2" }] }),
  )
  expect(inbox.list()[0]?.reviewDraft?.entries).toEqual([choice])
  expect((await Effect.runPromise(inbox.read(id))).ok).toBe(false)
  expect((await Effect.runPromise(inbox.answer(id, { answer: "on" }))).ok).toBe(false)
})
