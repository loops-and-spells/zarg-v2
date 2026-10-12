import {
  REVIEW_DEFAULTS,
  TOPIC_DEFAULTS,
  nextUnresolved,
  reviewRows,
  reviewSummary,
  topicKind,
  type ReviewDraft,
  type ReviewFilters,
  type Topic,
  type SessionState,
} from "@zarg/client"
import type { Ui, Action } from "./view"
export type ReviewUi = {
  readonly draft?: ReviewDraft
  readonly filters?: ReviewFilters
  readonly selected?: string | null | undefined
  readonly busy?: boolean
  readonly error?: string
}
type Out = { readonly ui: Ui; readonly action?: Action }
type Key = { readonly name: string; readonly sequence?: string; readonly shift?: boolean; readonly ctrl?: boolean; readonly meta?: boolean }
export const reviewUi = (ui: Ui, t: Topic) => ui.inbox.reviews?.[t.id] ?? {}
export const draftOf = (ui: Ui, t: Topic) => reviewUi(ui, t).draft ?? t.reviewDraft ?? { revision: 0, entries: [] }
export const rowsOf = (ui: Ui, t: Topic) => reviewRows(t, draftOf(ui, t).entries, reviewUi(ui, t).filters ?? REVIEW_DEFAULTS)
export const selectedReview = (ui: Ui, t: Topic) => {
  const rows = rowsOf(ui, t),
    selected = reviewUi(ui, t).selected
  return selected === null ? undefined : (rows.find((e) => e.id === selected) ?? rows[0])
}
export const patchReview = (ui: Ui, t: Topic, patch: Partial<ReviewUi>): Ui => ({
  ...ui,
  inbox: { ...ui.inbox, reviews: { ...ui.inbox.reviews, [t.id]: { ...reviewUi(ui, t), ...patch } } },
})
const cycle = (value: string, choices: ReadonlyArray<string>) => choices[(choices.indexOf(value) + 1) % choices.length]!
const stopTyping = (ui: Ui): Ui => {
  const { typing: _, ...inbox } = ui.inbox
  return { ...ui, inbox }
}
const save = (ui: Ui, t: Topic, entries: ReviewDraft["entries"]): Out => {
  const revision = draftOf(ui, t).revision
  return {
    ui: patchReview(stopTyping(ui), t, { draft: { revision: revision + 1, entries }, busy: true, error: "" }),
    action: { type: "save-review", id: t.id, draft: { revision, entries } },
  }
}
/** Mouse navigation leaves the editor without turning the clicked control into comment text. */
export const reviewPress = (ui: Ui, s: SessionState, k: Key): Out | undefined => {
  if (!ui.inbox.typing?.reviewComment && !ui.inbox.typing?.search) return reviewKey(ui, s, k)
  if (k.name === "c") return { ui }
  if (["a", "x", "r", "backspace"].includes(k.name)) return reviewKey(stopTyping(ui), s, k)
  const saved = reviewKey(ui, s, { name: "escape" })!
  if (k.name === "return") return saved
  const next = reviewKey(stopTyping(ui), s, k) ?? { ui: stopTyping(ui) }
  const topic = s.thread.inbox?.[ui.inbox.open ?? ""]
  if (!topic || !saved.action) return next
  return { ...next, ui: patchReview(next.ui, topic, { draft: draftOf(saved.ui, topic), busy: true }), action: saved.action }
}
export const selectReview = (ui: Ui, s: SessionState, id: string): Out => {
  const topic = s.thread.inbox?.[ui.inbox.open ?? ""]
  if (!topic) return { ui }
  const saved = ui.inbox.typing?.reviewComment ? reviewKey(ui, s, { name: "escape" })! : { ui: stopTyping(ui) }
  return { ...saved, ui: patchReview(saved.ui, topic, { selected: id }) }
}
/** Paste uses the same editor path as typing, never the shell or a decision shortcut. */
export const pasteReview = (ui: Ui, s: SessionState, text: string): Ui => {
  let next = ui
  for (const ch of text
    .replace(/[\r\n]+/g, " ")
    .replace(/[\x00-\x1f\x7f]/g, "")
    .slice(0, 16000))
    next = reviewKey(next, s, { name: ch, sequence: ch })?.ui ?? next
  return next
}
/** Review-only keys run before legacy answer keys: a number can never bulk-answer a review. */
// @scenario S-0134 S-0135 S-0137 S-0138
export const reviewKey = (ui: Ui, s: SessionState, k: Key): Out | undefined => {
  const topic = ui.inbox.open === undefined ? undefined : s.thread.inbox?.[ui.inbox.open],
    typing = ui.inbox.typing
  if (typing?.reviewComment !== undefined || typing?.search !== undefined) {
    let text = typing.text
    if (k.name === "escape" || k.name === "return") {
      if (typing.reviewComment && topic) {
        const entries = draftOf(ui, topic).entries
        return save(ui, topic, entries)
      }
      return { ui: stopTyping(ui) }
    }
    if (k.name === "backspace") text = [...text].slice(0, -1).join("")
    else {
      const ch =
        k.name === "space"
          ? " "
          : k.sequence !== undefined && [...k.sequence].length === 1
            ? k.sequence
            : [...k.name].length === 1
              ? k.shift
                ? k.name.toUpperCase()
                : k.name
              : ""
      if (!ch || k.ctrl || k.meta) return { ui }
      text += ch
    }
    if (text.length > 16000) return { ui }
    let next: Ui = { ...ui, inbox: { ...ui.inbox, typing: { ...typing, text } } }
    if (typing.reviewComment && topic) {
      const e = topic.review?.find((e) => e.id === typing.reviewComment)
      if (!e) return { ui: stopTyping(ui) }
      const draft = draftOf(ui, topic),
        old = draft.entries.find((x) => x.id === e.id)
      next = patchReview(next, topic, {
        draft: {
          ...draft,
          entries: [
            ...draft.entries.filter((x) => x.id !== e.id),
            { id: e.id, version: e.version, ...(old?.decision ? { decision: old.decision } : {}), comment: text },
          ],
        },
      })
    } else if (typing.search === "findings" && topic)
      next = patchReview(next, topic, {
        filters: { ...(reviewUi(ui, topic).filters ?? REVIEW_DEFAULTS), search: text },
        selected: undefined,
      } as Partial<ReviewUi>)
    else next = { ...next, inbox: { ...next.inbox, filters: { ...(ui.inbox.filters ?? TOPIC_DEFAULTS), search: text }, cursor: 0 } }
    return { ui: next }
  }
  if (!topic) {
    if (ui.inbox.open !== undefined) return undefined
    const f = { ...TOPIC_DEFAULTS, ...ui.inbox.filters, ...(ui.inbox.all ? { status: "all" } : {}) }
    const topics = Object.values(s.thread.inbox ?? {})
    if (k.name === "f") return { ui: { ...ui, inbox: { ...ui.inbox, typing: { id: "", text: f.search, search: "topics" } } } }
    if (k.name === "v") f.status = cycle(f.status, ["needs", "refining", "settled", "all"])
    else if (k.name === "s") f.sort = cycle(f.sort, ["priority", "newest", "oldest"])
    else if (k.name === "k") f.kind = cycle(f.kind, ["all", ...new Set(topics.map(topicKind))])
    else if (k.name === "o") f.source = cycle(f.source, ["all", ...new Set(topics.map((t) => t.from.agent ?? t.from.plugin))])
    else if (k.name === "0") Object.assign(f, TOPIC_DEFAULTS)
    else return undefined
    const { at: _, ...inbox } = ui.inbox
    return { ui: { ...ui, inbox: { ...inbox, filters: f, all: false, cursor: 0 } } }
  }
  if (topic.review === undefined) return undefined
  const r = reviewUi(ui, topic),
    draft = draftOf(ui, topic),
    rows = rowsOf(ui, topic),
    e = selectedReview(ui, topic)
  if (k.name === "escape") {
    const { open: _, typing: __, ...inbox } = ui.inbox
    return { ui: { ...ui, inbox } }
  }
  if (k.name === "pageup" || k.name === "pagedown") return { ui, action: { type: "scroll-review", delta: k.name === "pageup" ? -8 : 8 } }
  if (r.busy) return { ui }
  if (k.name === "l" && k.shift) return { ui: patchReview(ui, topic, { draft: topic.reviewDraft ?? { revision: 0, entries: [] }, error: "", selected: null }) }
  const f = { ...(r.filters ?? REVIEW_DEFAULTS) }
  if (k.name === "f") return { ui: { ...ui, inbox: { ...ui.inbox, typing: { id: topic.id, text: f.search, search: "findings" } } } }
  if (k.name === "v") f.status = cycle(f.status, ["needs", "draft", "refining", "settled", "all"])
  else if (k.name === "s") f.sort = cycle(f.sort, ["priority", "newest", "oldest", "scenario"])
  else if (k.name === "k") f.kind = cycle(f.kind, ["all", ...new Set(topic.review.map((x) => x.kind))])
  else if (k.name === "p") f.severity = cycle(f.severity, ["all", "high", "medium", "low"])
  else if (k.name === "0") Object.assign(f, REVIEW_DEFAULTS)
  else if (k.name === "d") Object.assign(f, REVIEW_DEFAULTS, { status: "draft" })
  else if (k.name === "up" || k.name === "down") {
    const at = rows.findIndex((x) => x.id === e?.id),
      to = Math.max(0, Math.min(rows.length - 1, at + (k.name === "up" ? -1 : 1)))
    return { ui: patchReview(ui, topic, { selected: rows[to]?.id ?? null }) }
  } else if (k.name === "return") {
    if (r.error || !draft.entries.length || reviewSummary(topic, draft.entries, rows).invalid) return { ui }
    return { ui: patchReview(ui, topic, { busy: true }), action: { type: "submit-review", id: topic.id, revision: draft.revision } }
  } else if (e?.status === "pending" && (k.name === "c" || k.name === "a" || k.name === "x" || k.name === "r" || k.name === "backspace")) {
    const old = draft.entries.find((x) => x.id === e.id),
      comment = old?.comment ?? ""
    if (k.name === "c" || (k.name === "r" && !comment.trim()))
      return { ui: { ...ui, inbox: { ...ui.inbox, typing: { id: topic.id, text: comment, reviewComment: e.id } } } }
    if (r.error) return { ui }
    const decision = k.name === "a" ? "accept" : k.name === "x" ? "reject" : k.name === "r" ? "refine" : undefined
    const entries: ReviewDraft["entries"] = [
      ...draft.entries.filter((x) => x.id !== e.id),
      { id: e.id, version: e.version, comment, ...(decision ? { decision } : {}) },
    ]
    const next = save(ui, topic, entries)
    return { ...next, ui: patchReview(next.ui, topic, { selected: decision ? (nextUnresolved(rows, e.id, entries) ?? null) : e.id }) }
  } else return { ui }
  const next = patchReview(ui, topic, { filters: f })
  return { ui: patchReview(next, topic, { selected: rowsOf(next, topic)[0]?.id ?? null }) }
}
