import { Effect } from "effect"
import type { InboxService } from "./inbox"

const PLUGIN_ITEM = /^plugin-(disabled|failed|needs):/
/** The host's plugin problems as inbox topics: one per problem, settled once it is gone. */
export const syncPluginTopics = (inbox: InboxService, items: ReadonlyArray<{ readonly id: string; readonly title: string; readonly detail: string }>) =>
  Effect.gen(function* () {
    const now = items.filter((i) => PLUGIN_ITEM.test(i.id))
    // One the operator already read or answered stays so: a later sync never raises it again.
    const seen = new Set(inbox.list().filter((t) => t.from.plugin === "zarg" && (t.state === "read" || t.state === "answered")).map((t) => t.key))
    for (const i of now.filter((x) => !seen.has(x.id))) yield* inbox.post({ plugin: "zarg" }, { kind: "plugin", key: i.id, title: i.title, why: "plugin", evidence: i.detail, severity: "high" })
    const keys = new Set(now.map((i) => i.id))
    for (const t of inbox.list())
      if (t.from.plugin === "zarg" && t.kind === "plugin" && t.state === "open" && t.key !== undefined && !keys.has(t.key)) yield* inbox.settle("zarg", t.id, "the plugin loaded")
  })

/** Findings a pass hit on its own (a phase that failed, verify that kept failing): building again may get past them. */
const RETRYABLE = new Set(["pass-error", "verify-failing", "merge-conflict"])
const RETRY = { id: "retry", label: "Retry", recommended: true, why: "reconcile builds it again" }

/** The operator answered a finding topic: Retry clears the finding and wakes reconcile for its scenarios. */
// @scenario S-0055
export const findingAnswered = (t: { readonly kind: string; readonly about?: ReadonlyArray<string> }, r: { readonly answer?: string }, retry: (about: ReadonlyArray<string>) => Effect.Effect<void>) =>
  t.kind === "finding" && r.answer === RETRY.id ? retry(t.about ?? []) : Effect.void

/** Reconcile's findings as inbox topics (zarg takes them up; the operator sees them): one per finding, settled once it clears. */
export const syncFindingTopics = (
  inbox: InboxService,
  findings: ReadonlyArray<{ readonly id: string; readonly kind: string; readonly title: string; readonly detail: string; readonly about: ReadonlyArray<string> }>,
  gone = "the finding cleared",
) =>
  Effect.gen(function* () {
    // One the operator already read stays read while the finding stays.
    const seen = new Set(inbox.list().filter((t) => t.from.plugin === "zarg" && t.kind === "finding" && (t.state === "read" || t.state === "answered")).map((t) => t.key))
    for (const f of findings.filter((x) => !seen.has(`finding:${x.id}`)))
      yield* inbox.post({ plugin: "zarg" }, { kind: "finding", key: `finding:${f.id}`, title: f.title, why: f.kind, evidence: `${f.detail}\n\nzarg takes this up first on its agenda.`, about: f.about, severity: "high", ...(RETRYABLE.has(f.kind) ? { answers: [RETRY] } : {}) })
    const keys = new Set(findings.map((f) => `finding:${f.id}`))
    for (const t of inbox.list())
      if (t.from.plugin === "zarg" && t.kind === "finding" && t.state === "open" && t.key?.startsWith("finding:") === true && !keys.has(t.key)) yield* inbox.settle("zarg", t.id, gone)
  })

/** Built scenarios with no code tagged to them: one topic each, offering to let zarg tag the code that does it. */
// @scenario S-0021
export const syncUntaggedTopics = (inbox: InboxService, scenarios: ReadonlyArray<{ readonly id: string; readonly title: string }>) =>
  Effect.gen(function* () {
    const seen = new Set(inbox.list().filter((t) => t.from.plugin === "zarg" && t.kind === "finding" && t.key?.startsWith("untagged:") === true && (t.state === "read" || t.state === "answered")).map((t) => t.key))
    for (const c of scenarios.filter((x) => !seen.has(`untagged:${x.id}`)))
      yield* inbox.post({ plugin: "zarg" }, {
        kind: "finding",
        key: `untagged:${c.id}`,
        title: `${c.id} ${c.title} has no code tagged to it`,
        why: "untagged",
        evidence: `${c.id} counts as built, but no code or test carries its \`@scenario ${c.id}\` tag: nothing shows what does it.`,
        about: [c.id],
        answers: [{ id: "tag", label: "Let zarg tag it", recommended: true, why: "reconcile finds the code that does it and tags it" }, { id: "leave", label: "Leave it" }],
      })
    const keys = new Set(scenarios.map((c) => `untagged:${c.id}`))
    for (const t of inbox.list())
      if (t.from.plugin === "zarg" && t.key?.startsWith("untagged:") === true && t.state === "open" && !keys.has(t.key)) yield* inbox.settle("zarg", t.id, "its code is tagged now")
  })

/** Let zarg tag it: the scenario goes to reconcile to be built again, following that note. */
export const untaggedAnswered = (t: { readonly key?: string }, r: { readonly answer?: string }, redo: (items: Readonly<Record<string, string>>) => Effect.Effect<void>) => {
  const id = t.key?.startsWith("untagged:") === true ? t.key.slice("untagged:".length) : undefined
  return id !== undefined && r.answer === "tag" ? redo({ [id]: `${id} has no code tagged to it: find the code and test that do it and tag them (the code may already do it).` }) : Effect.void
}
