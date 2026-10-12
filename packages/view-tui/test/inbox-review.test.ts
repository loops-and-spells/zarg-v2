import { expect, test } from "bun:test"
import { initial, type SessionState, type Topic } from "@zarg/client"
import { inboxKey, openTopicUi } from "../src/inbox-keys"
import { initialUi, type Ui } from "../src/view"
import { pasteReview, reviewPress, selectReview } from "../src/inbox-review-keys"
const entries = [1, 2, 3].map((n) => ({
  id: "F-" + n,
  version: "v1",
  ref: "gherkin/scenario:S-" + n,
  title: "Finding " + n,
  note: "Note",
  kind: "gap",
  severity: n === 2 ? ("high" as const) : ("low" as const),
  created: n,
  updated: n,
  status: "pending" as const,
  history: [],
}))
const topic: Topic = {
  id: "T-1",
  kind: "question",
  title: "Review",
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
const state: SessionState = { core: "up", thread: { ...initial("main"), inbox: { [topic.id]: topic } } }
const home: Ui = { ...initialUi, main: "inbox", focus: "tile" }
const key = (name: string) => ({ name, shift: false, ctrl: false, meta: false })
// @scenario S-0134
test("review topics are not read as reports; comments precede staged actions and Accept advances", () => {
  const opened = openTopicUi(home, topic)
  expect(opened.action).toBeUndefined()
  let ui = inboxKey(opened.ui, state, key("c")).ui
  expect(ui.inbox.typing?.reviewComment).toBe("F-2")
  for (const name of ["h", "i"]) ui = inboxKey(ui, state, key(name)).ui
  const saved = inboxKey(ui, state, key("return"))
  expect(saved.action).toMatchObject({ type: "save-review", id: "T-1", draft: { revision: 0, entries: [{ id: "F-2", comment: "hi" }] } })
  ui = { ...saved.ui, inbox: { ...saved.ui.inbox, reviews: { "T-1": { ...saved.ui.inbox.reviews!["T-1"]!, busy: false } } } }
  const accepted = inboxKey(ui, state, key("a"))
  expect(accepted.action).toMatchObject({ type: "save-review", draft: { entries: [{ id: "F-2", decision: "accept", comment: "hi" }] } })
  expect(accepted.ui.inbox.reviews?.["T-1"]?.selected).toBe("F-1")
})
test("Refine without a comment asks for one; digits never invoke old bulk answers on review topics", () => {
  const ui = openTopicUi(home, { ...topic, answers: [{ id: "on", label: "All on" }] }).ui
  expect(inboxKey(ui, state, key("r")).ui.inbox.typing?.reviewComment).toBe("F-2")
  expect(inboxKey(ui, state, key("1")).action).toBeUndefined()
})
test("pasted and Unicode comments stay attached to their finding", () => {
  const ui = inboxKey(openTopicUi(home, topic).ui, state, key("c")).ui
  const pasted = pasteReview(ui, state, "Please keep café 🧭\nvisible.")
  expect(pasted.inbox.typing?.text).toBe("Please keep café 🧭 visible.")
  expect(pasted.inbox.reviews?.["T-1"]?.draft?.entries[0]?.comment).toBe("Please keep café 🧭 visible.")
})
test("clicking a filter or another finding saves the comment instead of typing a shortcut", () => {
  const ui = pasteReview(inboxKey(openTopicUi(home, topic).ui, state, key("c")).ui, state, "Keep this.")
  const filtered = reviewPress(ui, state, key("s"))
  expect(filtered?.ui.inbox.typing).toBeUndefined()
  expect(filtered?.ui.inbox.reviews?.["T-1"]?.filters?.sort).toBe("newest")
  expect(filtered?.action).toMatchObject({ type: "save-review", draft: { entries: [{ id: "F-2", comment: "Keep this." }] } })
  const selected = selectReview(ui, state, "F-3")
  expect(selected.ui.inbox.typing).toBeUndefined()
  expect(selected.ui.inbox.reviews?.["T-1"]?.selected).toBe("F-3")
  expect(selected.action).toMatchObject({ type: "save-review" })
  const accepted = reviewPress(ui, state, key("a"))
  expect(accepted?.action).toMatchObject({ type: "save-review", draft: { entries: [{ id: "F-2", comment: "Keep this.", decision: "accept" }] } })
})
// @scenario S-0137 S-0138
test("filter and sort controls are keyboard reachable at both levels", () => {
  const filtered = inboxKey(home, state, key("s")).ui
  expect(filtered.inbox.filters?.sort).toBe("newest")
  const opened = openTopicUi(filtered, topic).ui
  const sorted = inboxKey(opened, state, key("s")).ui
  expect(sorted.inbox.reviews?.["T-1"]?.filters?.sort).toBe("newest")
  const search = inboxKey(sorted, state, key("f")).ui
  expect(search.inbox.typing?.search).toBe("findings")
})
