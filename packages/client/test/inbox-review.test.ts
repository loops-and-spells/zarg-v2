import { expect, test } from "bun:test"
import { reviewRows, nextUnresolved, reviewSummary, topicRows, REVIEW_DEFAULTS, TOPIC_DEFAULTS } from "../src/inbox-review"
import type { Topic } from "../src/inbox"
import type { ReviewEntry } from "@zarg/entities"
const entries: ReadonlyArray<ReviewEntry> = [1, 2, 3].map((n) => ({
  id: "F-" + n,
  version: "v1",
  ref: "gherkin/scenario:S-000" + n,
  title: "Finding " + n,
  note: "Note " + n,
  kind: n === 2 ? "gap" : "friction",
  severity: n === 2 ? "high" : "low",
  created: n,
  updated: n,
  status: "pending",
  history: [],
}))
const topic: Topic = {
  id: "T-1",
  kind: "question",
  title: "Journey",
  why: "review",
  from: { plugin: "backlog" },
  about: [],
  blocking: false,
  messages: [],
  state: "open",
  created: 1,
  updated: 1,
  review: entries,
}
// @scenario S-0137 S-0138
test("defaults prioritize pending findings; filters and sort compose without mutating their input", () => {
  expect(reviewRows(topic, [], REVIEW_DEFAULTS).map((e) => e.id)).toEqual(["F-2", "F-1", "F-3"])
  expect(reviewRows(topic, [], { ...REVIEW_DEFAULTS, kind: "gap", search: "S-0002" }).map((e) => e.id)).toEqual(["F-2"])
  expect(reviewRows(topic, [], { ...REVIEW_DEFAULTS, severity: "low", sort: "newest" }).map((e) => e.id)).toEqual(["F-3", "F-1"])
  expect(entries.map((e) => e.id)).toEqual(["F-1", "F-2", "F-3"])
})
// @scenario S-0134 S-0138
test("advance follows the visible order and summaries include hidden drafts", () => {
  const draft = [{ id: "F-2", version: "v1", decision: "accept" as const, comment: "keep this" }]
  const before = reviewRows(topic, [], REVIEW_DEFAULTS)
  expect(nextUnresolved(before, "F-2", draft)).toBe("F-1")
  const rows = reviewRows(topic, draft, { ...REVIEW_DEFAULTS, severity: "high" })
  expect(rows).toEqual([])
  expect(reviewSummary(topic, draft, rows)).toMatchObject({ accept: 1, hidden: 1, pending: 2 })
  expect(
    nextUnresolved(
      before.filter((e) => e.severity === "high"),
      "F-2",
      draft,
    ),
  ).toBeUndefined()
})
test("an incomplete Refine remains unresolved and visible", () => {
  const draft = [{ id: "F-2", version: "v1", decision: "refine" as const, comment: " " }]
  expect(reviewRows(topic, draft).map((e) => e.id)).toContain("F-2")
  expect(reviewSummary(topic, draft, [])).toMatchObject({ invalid: true, pending: 3 })
})
test("topic filters keep grants discoverable and distinguish refining from settled reviews", () => {
  const refining = { ...topic, id: "T-2", review: entries.map((e) => ({ ...e, status: "refining" as const })) }
  const done = { ...topic, id: "T-3", review: entries.map((e) => ({ ...e, status: "accepted" as const })) }
  expect(topicRows([topic, refining, done], TOPIC_DEFAULTS).map((t) => t.id)).toEqual(["T-1"])
  expect(topicRows([topic, refining, done], { ...TOPIC_DEFAULTS, status: "refining" }).map((t) => t.id)).toEqual(["T-2"])
  expect(topicRows([topic, refining, done], { ...TOPIC_DEFAULTS, status: "settled" }).map((t) => t.id)).toEqual(["T-3"])
  expect(topicRows([topic], { ...TOPIC_DEFAULTS, source: "intent" })).toEqual([])
})
