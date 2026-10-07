import { expect, test } from "bun:test"
import { Effect } from "effect"
import { findingAnswered, syncFindingTopics, syncPluginTopics, syncUntaggedTopics, untaggedAnswered } from "../src/plugin-topics"
import { setup } from "./inbox-helper"

test("a disabled plugin becomes a plugin topic; syncing again with it gone settles it", async () => {
  const { inbox } = await setup()
  const item = { id: "plugin-disabled:x", title: "Plugin x was disabled after 3 restarts", detail: "Restart zarg to try it again.", about: [], priority: 1 }
  await Effect.runPromise(syncPluginTopics(inbox, [item, { id: "backlog:needs:B-1", title: "t", detail: "", about: [], priority: 1 }]))
  await Effect.runPromise(syncPluginTopics(inbox, [item]))
  expect(inbox.list().map((t) => [t.kind, t.key, t.state, t.evidence])).toEqual([["plugin", "plugin-disabled:x", "open", "Restart zarg to try it again."]])
  await Effect.runPromise(syncPluginTopics(inbox, []))
  expect(inbox.list()[0]).toMatchObject({ state: "moot", moot: "the plugin loaded" })
})

test("a plugin topic the operator read does not come back as a new one when the host syncs again", async () => {
  const { inbox } = await setup()
  const item = { id: "plugin-disabled:x", title: "Plugin x was disabled", detail: "Restart zarg.", about: [], priority: 1 }
  await Effect.runPromise(syncPluginTopics(inbox, [item]))
  await Effect.runPromise(inbox.read(inbox.list()[0]!.id))
  await Effect.runPromise(syncPluginTopics(inbox, [item, { id: "plugin-failed:y", title: "Plugin y failed", detail: "", about: [], priority: 1 }]))
  expect(inbox.list().map((t) => [t.key, t.state]).sort()).toEqual([["plugin-disabled:x", "read"], ["plugin-failed:y", "open"]])
})

test("a reconcile finding is a finding topic (zarg takes it up: no answers); it settles when the finding clears", async () => {
  const { inbox } = await setup()
  const f = { id: "finding-1", kind: "verify-failing" as const, title: "verify still fails after the fix attempts", detail: "2 tests failed", about: ["S-0023"], pass: "p1", at: "2026-09-30" }
  await Effect.runPromise(syncFindingTopics(inbox, [f]))
  await Effect.runPromise(syncFindingTopics(inbox, [f]))
  expect(inbox.list().map((t) => [t.kind, t.key, t.title, t.about, t.answers?.map((a) => a.id), t.state])).toEqual([["finding", "finding:finding-1", "verify still fails after the fix attempts", ["S-0023"], ["retry"], "open"]])
  await Effect.runPromise(syncFindingTopics(inbox, []))
  expect(inbox.list()[0]).toMatchObject({ state: "moot", moot: "the finding cleared" })
})

test("a finding topic the operator read is not raised again while the finding stays; reconcile off settles with that reason", async () => {
  const { inbox } = await setup()
  const f = { id: "finding-2", kind: "blocked-scenario" as const, title: "S-0024 cannot be implemented", detail: "contradicts S-0023", about: ["S-0024"], pass: "p1", at: "2026-09-30" }
  await Effect.runPromise(syncFindingTopics(inbox, [f]))
  await Effect.runPromise(inbox.read(inbox.list()[0]!.id))
  await Effect.runPromise(syncFindingTopics(inbox, [f]))
  expect(inbox.list().map((t) => t.state)).toEqual(["read"])
  await Effect.runPromise(syncFindingTopics(inbox, [{ ...f, id: "finding-3" }]))
  await Effect.runPromise(syncFindingTopics(inbox, [], "reconcile is off"))
  expect(inbox.list().find((t) => t.key === "finding:finding-3")).toMatchObject({ state: "moot", moot: "reconcile is off" })
})

// @scenario S-0055
test("a pass that failed on its own (verify, a phase error) offers Retry: the answer clears the finding and wakes reconcile; a scenario zarg must settle does not", async () => {
  const { inbox } = await setup()
  const blocked = { id: "finding-4", kind: "blocked-scenario" as const, title: "S-0024 cannot be implemented", detail: "contradicts S-0023", about: ["S-0024"], pass: "p1", at: "2026-09-30" }
  const broke = { id: "finding-5", kind: "pass-error" as const, title: "implement failed for S-0003", detail: "budget", about: ["S-0003"], pass: "p2", at: "2026-09-30" }
  await Effect.runPromise(syncFindingTopics(inbox, [blocked, broke]))
  expect(inbox.list().map((t) => [t.key, t.answers?.map((a) => a.id)])).toEqual([["finding:finding-4", undefined], ["finding:finding-5", ["retry"]]])
  const retried: Array<ReadonlyArray<string>> = []
  await Effect.runPromise(findingAnswered(inbox.list()[1]!, { answer: "retry" }, (about) => Effect.sync(() => void retried.push(about))))
  await Effect.runPromise(findingAnswered(inbox.list()[0]!, { answer: "other" }, (about) => Effect.sync(() => void retried.push(about))))
  expect(retried).toEqual([["S-0003"]])
})

// @scenario S-0054
test("a scenario that conflicted with others in its pass offers Retry: alone, the next pass builds it", async () => {
  const { inbox } = await setup()
  const f = { id: "finding-6", kind: "merge-conflict" as const, title: "S-0007 conflicts with other scenarios in this pass", detail: "branch could not be merged", about: ["S-0007"], pass: "p3", at: "2026-10-06" }
  await Effect.runPromise(syncFindingTopics(inbox, [f]))
  expect(inbox.list()[0]?.answers?.map((a) => a.id)).toEqual(["retry"])
})

// @scenario S-0021
test("a built scenario with no code tagged to it is a topic offering to tag it; tagged or gone, the topic settles", async () => {
  const { inbox } = await setup()
  await Effect.runPromise(syncUntaggedTopics(inbox, [{ id: "S-0001", title: "Agent opens a session" }, { id: "S-0004", title: "Agent closes the session" }]))
  expect(inbox.list().map((t) => [t.key, t.title, t.answers?.map((a) => a.id)])).toEqual([
    ["untagged:S-0001", "S-0001 Agent opens a session has no code tagged to it", ["tag", "leave"]],
    ["untagged:S-0004", "S-0004 Agent closes the session has no code tagged to it", ["tag", "leave"]],
  ])
  await Effect.runPromise(syncUntaggedTopics(inbox, [{ id: "S-0004", title: "Agent closes the session" }]))
  expect(inbox.list().find((t) => t.key === "untagged:S-0001")?.state).toBe("moot")
  const queued: Array<Record<string, string>> = []
  await Effect.runPromise(untaggedAnswered({ key: "untagged:S-0004" }, { answer: "tag" }, (items) => Effect.sync(() => void queued.push(items))))
  expect(Object.keys(queued[0] ?? {})).toEqual(["S-0004"])
})
