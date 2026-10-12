import { expect, test } from "bun:test"
import { Effect } from "effect"
import { PluginHost } from "@zarg/plugin/server"
import type { ReviewEntry } from "@zarg/entities"
import { makeFeedbackReview } from "../src/review"
import type { Entry } from "../src/feedback"
import type { Stage } from "../src/stages"
import { gherkin, run, type Seen } from "./harness"
const projection = (seen: Seen) => (seen.inbox?.find((t) => t.key === "ask:Review") as unknown as { review: ReadonlyArray<ReviewEntry> })?.review
test("restart after staging but before marking accepted findings queued does not queue twice", async () => {
  let entry: Entry = {
    id: "F-12345678",
    ref: "gherkin/scenario:S-0001@v1",
    journeys: ["Review"],
    persona: "Operator",
    kind: "gap",
    severity: "high",
    note: "Finding",
    from: { agent: "rehearse", run: "r-1" },
    count: 1,
    triage: { on: true, by: "operator", why: "ask" },
    review: { status: "accepted", revision: 1, batch: "batch", history: [] },
  }
  let stage: Stage | undefined,
    writes = 0,
    fail = true
  const d = {
    now: Effect.succeed(1),
    load: Effect.sync(() => [entry]),
    save: (e: Entry) =>
      fail
        ? Effect.fail("interrupted")
        : Effect.sync(() => {
            entry = e
          }),
    states: (es: ReadonlyArray<Entry>) => Effect.succeed(es.map((e) => ({ e, state: "open" }))),
    stages: Effect.sync(() => (stage ? [stage] : [])),
    saveStage: (s: Stage) =>
      Effect.sync(() => {
        stage = s
        writes++
      }),
    walked: () => undefined,
  }
  await Effect.runPromise(Effect.exit(makeFeedbackReview(d).work()))
  expect(stage?.inputs).toEqual([entry.id])
  fail = false
  await Effect.runPromise(makeFeedbackReview(d).work())
  expect(entry.review?.queued).toBe(true)
  stage = { ...stage!, stage: "planned" }
  await Effect.runPromise(makeFeedbackReview(d).work())
  expect(writes).toBe(1)
})
const setup = Effect.gen(function* () {
  yield* gherkin("add-persona", { name: "Operator", kind: "human", text: "The operator." })
  yield* gherkin("add-state", { text: "the inbox is open", entry: true })
  yield* gherkin("add-scenario", {
    title: "Operator reviews",
    when: "the operator reviews",
    by: [{ id: "P-0001" }],
    arrives: { id: "ST-0001" },
    then: [{ text: "the finding is reviewed" }],
  })
  const h = yield* PluginHost
  const s = yield* h.entities.get("gherkin/scenario:S-0001")
  yield* h.invoke("backlog", "file", {
    entries: ["gap", "friction", "feature"].map((kind) => ({
      ref: s.ref,
      journeys: ["Review"],
      persona: "Operator",
      kind,
      severity: "high",
      note: kind + " finding",
      from: { agent: "rehearse", run: "r-1" },
      triage: { on: true, why: "ask: operator decides" },
    })),
  })
  return h
})
// @scenario S-0135 S-0136
test("review submits individual choices, queues only accepted IDs, and returns only the revised finding", async () => {
  const out = await run((seen) =>
    Effect.gen(function* () {
      const h = yield* setup
      const before = projection(seen)
      expect(before?.length).toBe(3)
      const entries = before.map((e, i) => ({
        id: e.id,
        version: e.version,
        decision: ["accept", "reject", "refine"][i],
        comment: i === 2 ? "Explain the concrete change." : "operator comment",
      }))
      const answer = yield* h.invoke("backlog", "reviewed", { id: "topic", key: "ask:Review", entries })
      const states = projection(seen).map((e) => e.status)
      const work = (yield* h.invoke("backlog", "reviewWork", {})) as ReadonlyArray<{ id: string; version: string }>
      const stages = (yield* h.invoke("backlog", "stages", {})) as ReadonlyArray<{ inputs: ReadonlyArray<string> }>
      expect(stages[0]?.inputs).toEqual([before[0]!.id])
      expect(work.map((e) => e.id)).toEqual([before[2]!.id])
      expect(yield* h.invoke("backlog", "next", {})).toBeNull()
      yield* h.invoke("backlog", "revised", { id: work[0]!.id, version: work[0]!.version, note: "A concrete revised finding." })
      const after = projection(seen)
      return { answer, states, after, again: yield* h.invoke("backlog", "revised", { id: work[0]!.id, version: work[0]!.version, note: "late response" }) }
    }),
  )
  expect(out.answer).toMatchObject({ ok: true })
  expect(out.states).toEqual(["accepted", "rejected", "refining"])
  expect(out.after.map((e) => e.status)).toEqual(["accepted", "rejected", "pending"])
  expect(out.after[2]?.note).toBe("A concrete revised finding.")
  expect(out.after[2]?.history[0]?.comment).toBe("Explain the concrete change.")
  expect(out.again).toMatchObject({ ok: false })
})
test("stale, foreign, duplicate and locked selections refuse the entire submission", async () => {
  await run((seen) =>
    Effect.gen(function* () {
      const h = yield* setup
      const es = projection(seen)
      expect(es?.length).toBe(3)
      const a = { id: es[0]!.id, version: es[0]!.version, decision: "accept", comment: "" }
      for (const entries of [[a, { ...a, id: "foreign" }], [a, { ...a, id: es[1]!.id, version: "stale" }], [a, a], [{ ...a, decision: "refine" }]]) {
        expect(yield* h.invoke("backlog", "reviewed", { id: "topic", key: "ask:Review", entries })).toMatchObject({ ok: false })
        expect(projection(seen).map((e) => e.status)).toEqual(["pending", "pending", "pending"])
      }
      yield* h.invoke("backlog", "walking", { run: "r-2", journeys: ["Review"] })
      expect(yield* h.invoke("backlog", "reviewed", { id: "topic", key: "ask:Review", entries: [a] })).toMatchObject({ ok: false })
    }),
  )
})
test("a repeated submission is idempotent and a refinement failure returns its history for retry", async () => {
  await run((seen) =>
    Effect.gen(function* () {
      const h = yield* setup
      const e = projection(seen)?.[0]
      expect(e).toBeDefined()
      const input = { id: "topic", key: "ask:Review", entries: [{ id: e!.id, version: e!.version, decision: "refine", comment: "Narrow this." }] }
      expect(yield* h.invoke("backlog", "reviewed", input)).toMatchObject({ ok: true })
      expect(yield* h.invoke("backlog", "reviewed", input)).toMatchObject({ ok: true })
      const work = (yield* h.invoke("backlog", "reviewWork", {})) as ReadonlyArray<{ id: string; version: string }>
      yield* h.invoke("backlog", "revised", { ...work[0], error: "The model did not answer." })
      expect(projection(seen)[0]).toMatchObject({ status: "pending", notice: "The model did not answer." })
      expect(projection(seen)[0]?.history).toHaveLength(1)
    }),
  )
})
