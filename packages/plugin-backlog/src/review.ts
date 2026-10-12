import { Effect, Schema } from "effect"
import { ReviewChoices, ReviewHistory, versionOf, type ReviewChoice, type ReviewEntry } from "@zarg/entities"
import type { Entry } from "./feedback"
import { fresh, inTriage, nextQueued, startRefine, type Stage } from "./stages"

export const FeedbackReview = Schema.Struct({
  status: Schema.Literals(["pending", "accepted", "rejected", "refining"]),
  revision: Schema.Number,
  batch: Schema.String,
  history: Schema.Array(ReviewHistory),
  queued: Schema.optionalKey(Schema.Boolean),
  notice: Schema.optionalKey(Schema.String),
})
export const ReviewRequest = Schema.Struct({ id: Schema.String, key: Schema.String, entries: ReviewChoices })
import type { Revised } from "./contract"
export const journeyOf = (e: Entry) => e.journeys[0] ?? "(no journey)"
export const reviewVersion = (e: Entry) => versionOf({ ref: e.ref, note: e.note, review: e.review, triage: e.triage, operatorNote: e.operatorNote })
// @scenario S-0134 S-0136
export const reviewEntry = (e: Entry): ReviewEntry => ({
  id: e.id,
  version: reviewVersion(e),
  ref: e.ref,
  title: e.note.split(/[.!?] /)[0] ?? e.note,
  kind: e.kind,
  severity: e.severity,
  note: e.note,
  created: e.created ?? 0,
  updated: e.updated ?? e.created ?? 0,
  status: e.review?.status ?? "pending",
  history: e.review?.history ?? [],
  ...(e.review?.notice ? { notice: e.review.notice } : {}),
})
type Deps = {
  now: Effect.Effect<number, unknown>
  load: Effect.Effect<ReadonlyArray<Entry>, unknown>
  save: (e: Entry) => Effect.Effect<unknown, unknown>
  states: (es: ReadonlyArray<Entry>) => Effect.Effect<ReadonlyArray<{ e: Entry; state: string }>, unknown>
  stages: Effect.Effect<ReadonlyArray<Stage>, unknown>
  saveStage: (s: Stage) => Effect.Effect<unknown, unknown>
  walked: (journeys: ReadonlyArray<string>) => string | undefined
}
/** The owner validates the entire review before writes. Per-entry batch IDs make interrupted dispatch retryable. */
export const makeFeedbackReview = (d: Deps) => ({
  // @scenario S-0135
  reviewed: (input: typeof ReviewRequest.Type) =>
    Effect.gen(function* () {
      const { entries, key } = input
      if (!key.startsWith("ask:") || !entries.length || new Set(entries.map((e) => e.id)).size !== entries.length)
        return { ok: false, notice: "invalid review selection" }
      const batch = versionOf(input),
        all = yield* d.load,
        states = yield* d.states(all),
        rounds = new Set((yield* d.stages).filter(inTriage).flatMap((s) => s.inputs ?? []))
      const changed: Array<Entry> = []
      for (const choice of entries) {
        const e = all.find((e) => e.id === choice.id)
        if (!e || journeyOf(e) !== key.slice(4)) return { ok: false, notice: "a finding does not belong to this topic" }
        if (e.review?.batch === batch) continue
        if (reviewVersion(e) !== choice.version || states.find((s) => s.e.id === e.id)?.state !== "open" || (e.review?.status ?? "pending") !== "pending")
          return { ok: false, notice: e.id + " changed; review it again" }
        if (rounds.has(e.id) || d.walked(e.journeys) !== undefined) return { ok: false, notice: e.id + " is locked by a running review or rehearsal" }
        if (e.kind === "drift" || (!e.review && !e.triage.why.startsWith("ask"))) return { ok: false, notice: e.id + " is not available for this review" }
        if (choice.comment.length > 16000 || (choice.decision === "refine" && !choice.comment.trim()))
          return { ok: false, notice: "Refine needs a comment (at most 16000 characters)" }
        const at = yield* d.now
        const status = choice.decision === undefined ? "pending" : ({ accept: "accepted", reject: "rejected", refine: "refining" } as const)[choice.decision]
        changed.push({
          ...e,
          updated: at,
          operatorNote: choice.comment,
          triage: { ...e.triage, on: choice.decision === "accept", by: "operator" },
          ...(choice.decision === "reject" ? { state: "closed" as const } : {}),
          review: {
            status,
            revision: (e.review?.revision ?? 0) + 1,
            batch,
            history: [
              ...(e.review?.history ?? []),
              { version: choice.version, note: e.note, comment: choice.comment, ...(choice.decision ? { decision: choice.decision } : {}), at },
            ],
          },
        })
      }
      for (const e of changed) yield* d.save(e)
      return { ok: true, notice: "Review submitted: accepted findings wait for planning; code changes still require a Ready plan." }
    }),
  /** Runs only on the Triage Agent's session-gated tick, not during submission. */
  work: () =>
    Effect.gen(function* () {
      const all = yield* d.load,
        states = yield* d.states(all),
        stages = [...(yield* d.stages)]
      const open = new Set(states.filter((s) => s.state === "open").map((s) => s.e.id))
      // The stage is the durable scheduling receipt. Recover a crash between its write and the per-entry receipt.
      const held = new Set(stages.flatMap((s) => s.inputs ?? []))
      const waiting = all.filter((e) => open.has(e.id) && e.review?.status === "accepted" && !e.review.queued)
      for (const e of waiting.filter((e) => held.has(e.id))) yield* d.save({ ...e, review: { ...e.review!, queued: true } })
      const accepted = waiting.filter((e) => !held.has(e.id))
      for (const j of new Set(accepted.map(journeyOf))) {
        const st = stages.find((s) => s.journey === j) ?? fresh(j)
        if (inTriage(st) || d.walked([j]) !== undefined) continue
        const es = accepted.filter((e) => journeyOf(e) === j),
          next = startRefine(st, es)
        if (typeof next === "string") continue
        const { worker: _, ...rest } = next
        const queued = { ...rest, queued: nextQueued(stages) }
        yield* d.saveStage(queued)
        stages.push(queued)
        for (const e of es) yield* d.save({ ...e, review: { ...e.review!, queued: true } })
      }
      return all
        .filter((e) => open.has(e.id) && e.review?.status === "refining" && d.walked(e.journeys) === undefined)
        .map((e) => ({ id: e.id, version: reviewVersion(e), ref: e.ref, note: e.note, comment: e.operatorNote ?? "" }))
    }),
  // @scenario S-0136
  revised: (input: typeof Revised.Type) =>
    Effect.gen(function* () {
      const e = (yield* d.load).find((e) => e.id === input.id)
      if (!e || e.review?.status !== "refining" || reviewVersion(e) !== input.version) return { ok: false, notice: "that refinement moved on" }
      if (!input.error && !input.note?.trim()) return { ok: false, notice: "the revision is empty" }
      const state = (yield* d.states([e]))[0]?.state
      const notice = state !== "open" ? "The scenario changed during refinement; run rehearse again." : input.error
      const review = { ...e.review, status: "pending" as const, revision: e.review.revision + 1, ...(notice ? { notice } : {}) }
      yield* d.save({ ...e, ...(!notice ? { note: input.note!.trim() } : {}), updated: yield* d.now, review })
      return { ok: true, notice: notice ?? "Revised finding returned for review" }
    }),
})
