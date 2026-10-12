import type { ReviewChoice, ReviewEntry } from "@zarg/entities"
import { priorityOf, type Topic } from "./inbox"
export type { ReviewChoice, ReviewEntry, ReviewDraft } from "@zarg/entities"
export const REVIEW_DEFAULTS = { status: "needs", sort: "priority", kind: "all", severity: "all", search: "" }
export const TOPIC_DEFAULTS = { status: "needs", sort: "priority", kind: "all", source: "all", search: "" }
export type ReviewFilters = typeof REVIEW_DEFAULTS
export type TopicFilters = typeof TOPIC_DEFAULTS
const severity = (s: string) => ({ high: 0, medium: 1, low: 2 })[s] ?? 3
export const unresolved = (e: ReviewEntry, d: ReadonlyArray<ReviewChoice>) =>
  e.status === "pending" &&
  !d.some((x) => x.id === e.id && x.version === e.version && x.decision !== undefined && (x.decision !== "refine" || !!x.comment.trim()))
// @scenario S-0138
export const reviewRows = (t: Topic, d: ReadonlyArray<ReviewChoice>, f: ReviewFilters = REVIEW_DEFAULTS): ReadonlyArray<ReviewEntry> =>
  (t.review ?? [])
    .filter((e) => {
      const status =
        f.status === "all" ||
        (f.status === "needs" && unresolved(e, d)) ||
        (f.status === "draft" && d.some((x) => x.id === e.id)) ||
        (f.status === "refining" && e.status === "refining") ||
        (f.status === "settled" && (e.status === "accepted" || e.status === "rejected"))
      return (
        status &&
        (f.kind === "all" || e.kind === f.kind) &&
        (f.severity === "all" || e.severity === f.severity) &&
        [e.ref, e.title, e.note].join(" ").toLowerCase().includes(f.search.trim().toLowerCase())
      )
    })
    .sort((a, b) => {
      let n = 0
      if (f.sort === "priority") n = severity(a.severity) - severity(b.severity)
      else if (f.sort === "scenario") n = a.ref.localeCompare(b.ref)
      else if (f.sort === "newest") n = b.created - a.created
      else n = a.created - b.created
      return n || a.created - b.created || a.id.localeCompare(b.id)
    })
// @scenario S-0134
export const nextUnresolved = (rows: ReadonlyArray<ReviewEntry>, id: string, d: ReadonlyArray<ReviewChoice>): string | undefined => {
  const at = rows.findIndex((e) => e.id === id)
  for (let n = 1; n < rows.length; n++) {
    const e = rows[(at + n) % rows.length]!
    if (unresolved(e, d)) return e.id
  }
  return undefined
}
export const reviewSummary = (t: Topic, d: ReadonlyArray<ReviewChoice>, rows: ReadonlyArray<ReviewEntry>) => ({
  accept: d.filter((e) => e.decision === "accept").length,
  reject: d.filter((e) => e.decision === "reject").length,
  refine: d.filter((e) => e.decision === "refine").length,
  hidden: d.filter((e) => !rows.some((x) => x.id === e.id)).length,
  pending: (t.review ?? []).filter((e) => unresolved(e, d)).length,
  invalid: d.some(
    (e) => (e.decision === "refine" && !e.comment.trim()) || !t.review?.some((x) => x.id === e.id && x.version === e.version && x.status === "pending"),
  ),
})
export const topicKind = (t: Topic) => (t.review === undefined ? t.kind : "feedback")
// @scenario S-0137
export const topicRows = (topics: ReadonlyArray<Topic>, f: TopicFilters = TOPIC_DEFAULTS): ReadonlyArray<Topic> =>
  topics
    .filter((t) => {
      let status = t.state === "open"
      if (f.status === "all") status = true
      else if (f.status === "refining") status = t.state === "open" && !!t.review?.some((e) => e.status === "refining")
      else if (f.status === "settled")
        status = t.state !== "open" || (!!t.review?.length && t.review.every((e) => e.status === "accepted" || e.status === "rejected"))
      else if (t.review) status = t.state === "open" && (t.review.some((e) => e.status === "pending") || !!t.reviewDraft?.entries.length)
      return (
        status &&
        (f.kind === "all" || topicKind(t) === f.kind) &&
        (f.source === "all" || [t.from.agent, t.from.plugin].includes(f.source)) &&
        [t.title, t.why, t.from.plugin, t.from.agent ?? ""].join(" ").toLowerCase().includes(f.search.trim().toLowerCase())
      )
    })
    .sort((a, b) => {
      if (f.sort === "newest") return b.created - a.created || a.id.localeCompare(b.id)
      if (f.sort === "oldest") return a.created - b.created || a.id.localeCompare(b.id)
      return priorityOf(a, Date.now()) - priorityOf(b, Date.now()) || a.id.localeCompare(b.id)
    })
