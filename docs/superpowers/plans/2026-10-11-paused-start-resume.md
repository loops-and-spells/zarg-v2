# Paused start and /resume Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Zarg starts paused — no warmup, no agenda wakes, no automatic inference — and `/resume` warms the default model and flushes the held triggers in FIFO order; the setup sheet acts on a click and says how.

**Architecture:** A small `session-gate` module in the core owns the paused state and the FIFO queue of held effects. `liveCore` routes every automatic trigger (`main.wake`, planner/triage/intent ticks, the reconcile phase's wake, startup warmup) through the gate; `POST /resume` warms then flips and flushes. The client folds a `zarg.session` custom event into session state; the TUI renders a paused banner in zarg's sheet and refuses plain messages client-side. Click-to-act and hint lines are platform-level changes in `@zarg/view` / `view-tui`.

**Tech Stack:** Bun + Effect (TypeScript), `@zarg/view` (platform-free view behaviour), `@zarg/view-tui` (terminal platform), `@zarg/e2e` harness (`world()`, `cli()`, `zarg()` TUI on a PTY, `fakeRouter`).

## Global Constraints

- Run everything through mise: `mise x -- bun …`; package tasks `mise //packages/<name>:test`; tests spawn `process.execPath`, never a bare `bun`.
- Bun only (never npm/npx/yarn/pnpm/node); `bunx` in place of `npx`.
- Tag implementing code and its test with `// @scenario <id>` comments (ids as in `S-0123`). Never edit `.zarg/graph` by hand — only `mise run -q zarg -- tool call`.
- `packages/client` and `packages/view-tui` never import `@zarg/core` or a `/server` subpath (a test fails if they do).
- Never print, log or commit a secret value; test env vars use names unique to the test.
- `mise run verify` must pass before any commit lands; the e2e fast tier (`mise run e2e`) runs before push.
- Clauses in the graph stay ≤15 words, no "if", no "and".
- The spec is `docs/superpowers/specs/2026-10-11-paused-start-resume-design.md`; scenarios S-0123…S-0128 are planned in `.zarg/graph` (journey J-0002).

---

### Task 1: The session gate module

**Files:**

- Create: `packages/core/src/session-gate.ts`
- Test: `packages/core/test/session-gate.test.ts`

**Interfaces:**

- Consumes: nothing (Effect only).
- Produces: `makeSessionGate(o: { announce: (s: { paused: boolean; reason?: string }) => Effect.Effect<void> })` → `{ paused(): boolean; hold(e: Effect.Effect<void>): Effect.Effect<void>; resume(warm: Effect.Effect<void, unknown>): Effect.Effect<boolean> }`. Task 2 and Task 3 rely on these exact names.

- [ ] **Step 1: Write the failing tests**

```ts
// packages/core/test/session-gate.test.ts
import { expect, test } from "bun:test"
import { Effect } from "effect"
import { makeSessionGate } from "../src/session-gate"

const gate = () => {
  const announced: Array<{ paused: boolean; reason?: string }> = []
  const ran: Array<string> = []
  const g = makeSessionGate({ announce: (s) => Effect.sync(() => void announced.push(s)) })
  const task = (name: string) => Effect.sync(() => void ran.push(name))
  return { g, announced, ran, task }
}

test("starts paused: held effects queue, resume warms then flushes in FIFO order", async () => {
  const { g, announced, ran, task } = gate()
  expect(g.paused()).toBe(true)
  await Effect.runPromise(g.hold(task("a")))
  await Effect.runPromise(g.hold(task("b")))
  expect(ran).toEqual([])
  const ok = await Effect.runPromise(g.resume(task("warm")))
  expect(ok).toBe(true)
  expect(ran).toEqual(["a", "b"]) // strict FIFO: nothing reordered, nothing dropped
  expect(g.paused()).toBe(false)
  expect(announced).toEqual([{ paused: false }])
})

test("a warm failure keeps the core paused with the queue intact; a later resume flushes it", async () => {
  const { g, announced, ran, task } = gate()
  await Effect.runPromise(g.hold(task("a")))
  const ok = await Effect.runPromise(g.resume(Effect.fail(new Error("out of memory"))))
  expect(ok).toBe(false)
  expect(g.paused()).toBe(true)
  expect(ran).toEqual([])
  expect(announced.at(-1)).toMatchObject({ paused: true, reason: "out of memory" })
  await Effect.runPromise(g.resume(Effect.void))
  expect(ran).toEqual(["a"])
  expect(g.paused()).toBe(false)
})

test("resume is idempotent, and hold after resume runs at once", async () => {
  const { g, ran, task } = gate()
  await Effect.runPromise(g.resume(Effect.void))
  expect(await Effect.runPromise(g.resume(Effect.void))).toBe(true)
  await Effect.runPromise(g.hold(task("late")))
  expect(ran).toEqual(["late"])
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `mise //packages/core:test` (or `mise x -- bun test packages/core/test/session-gate.test.ts`)
Expected: FAIL — `Cannot find module '../src/session-gate'`

- [ ] **Step 3: Write the module**

```ts
// packages/core/src/session-gate.ts
import { Effect } from "effect"

/**
 * The session gate: a core starts paused — nothing that can reach a model runs until /resume.
 * While paused, `hold` queues an effect (FIFO). `resume` warms the driver's model first; on success it
 * flips to resumed and flushes the queue strictly in enqueue order (a reconcile wake can never pass the
 * startup `main.wake`). A warm failure keeps the core paused with the queue untouched, the reason announced.
 */
export const makeSessionGate = (o: {
  readonly announce: (s: { readonly paused: boolean; readonly reason?: string }) => Effect.Effect<void>
}) => {
  let paused = true
  let reason: string | undefined
  const held: Array<Effect.Effect<void>> = []
  return {
    paused: () => paused,
    reason: () => reason,
    hold: (e: Effect.Effect<void>): Effect.Effect<void> =>
      Effect.suspend(() => {
        if (!paused) return e
        held.push(e)
        return Effect.void
      }),
    resume: (warm: Effect.Effect<void, unknown>): Effect.Effect<boolean> =>
      Effect.gen(function* () {
        if (!paused) return true
        const r = yield* Effect.result(warm)
        if (r._tag === "Failure") {
          reason = String((r.failure as { message?: unknown })?.message ?? r.failure).split("\n")[0]!
          yield* o.announce({ paused: true, reason })
          return false
        }
        paused = false
        yield* o.announce({ paused: false })
        for (const e of held.splice(0)) yield* Effect.ignore(e)
        return true
      }),
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `mise x -- bun test packages/core/test/session-gate.test.ts`
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/session-gate.ts packages/core/test/session-gate.test.ts
git commit -m "core: the session gate — starts paused, holds automatic triggers until /resume"
```

---

### Task 2: Wire the gate into the live core

**Files:**

- Modify: `packages/core/src/live.ts` (wake/tick sites around lines 285–330, warmup wiring at 363–371, the startup chain at ~376, setup deps at ~340)
- Test: existing suite stays green; behavior is proven by Task 10's e2e.

**Interfaces:**

- Consumes: `makeSessionGate` from Task 1; `makeWarmup`, `newWork`, `whenIdle` as already imported.
- Produces: `liveCore` returns `{ …, session: { resume: Effect.Effect<boolean> } }` (Task 3 wires it into the server); a `zarg.session` CUSTOM event on the main log announcing `{ paused: boolean, reason?: string }`; model picks warm only per the paused rule.

- [ ] **Step 1: Create the gate and announce paused at start**

Just after `const log = yield* makeLog(...)` (before any agent can be started):

```ts
// @scenario S-0123
// The session gate: a core starts paused — nothing that can reach a model runs until /resume.
const announceSession = (s: { readonly paused: boolean; readonly reason?: string }) => log.append("main", E.custom("zarg.session", s))
const session = makeSessionGate({ announce: announceSession })
yield* announceSession({ paused: true })
```

Import: `import { makeSessionGate } from "./session-gate"` beside `import { makeWarmup } from "./warmup"`.

- [ ] **Step 2: Hold every automatic trigger**

Replace the wake and tick call sites (all currently direct forks) with `session.hold(...)`:

```ts
// The agenda wake queues while paused; /resume flushes it in enqueue order.
wakeMain = Effect.ignore(
  Effect.flatMap(agenda(undefined), (items) => (fresh(items.map((i) => i.id)) ? session.hold(main.wake) : Effect.void)),
)
```

In `control.setAgendaChanged`, wrap each model-using trigger:

```ts
control.setAgendaChanged((plugin) => {
  if (plugin === "host") return void Effect.runFork(syncPlugins) // inbox topics only: no model
  Effect.runFork(session.hold(wakeMain))
  if (plugin === "backlog") Effect.runFork(session.hold(planner.tick))
  if (plugin === "backlog" || plugin === "rehearse") Effect.runFork(session.hold(triageTick))
  if (plugin === "backlog") Effect.runFork(session.hold(intentTick))
})
```

In the startup chain, hold the same four (plugin loading and inbox sync stay ungated — they make no calls):

```ts
yield* Effect.forkDetach(
  Effect.andThen(loadPlugins, Effect.andThen(syncPlugins, Effect.andThen(session.hold(planner.tick), Effect.andThen(session.hold(planner.sweep), Effect.andThen(session.hold(triageTick), session.hold(intentTick)))))),
)
```

Where the reconcile phase is woken (`reconcile.notify()` call sites in `turnOn` and wherever the loop is nudged), route it through the same queue so ordering holds:

```ts
reconcile.notify()
```

becomes

```ts
yield* session.hold(Effect.sync(() => reconcile.notify()))
```

(only where `reconcile` is non-undefined at that point; keep the existing guards).

- [ ] **Step 3: Move warmup behind the gate**

Delete the startup fork (`if (warmup !== undefined) yield* Effect.forkDetach(warmup.ensure)`). Redefine warmup/warmNow so a resume warms, and a post-resume pick warms immediately (as today):

```ts
const newWarmup = () => makeWarmup({ driver: () => config.roles.driver ?? config.roles.default, model, agentEvents, onFailed: (reason) => setup.failed(reason) })
warmup = opts.stub ? undefined : newWarmup()
// /resume (and setup's own verification while the driver has no working model): warm first, then live.
const warmNow = Effect.suspend(() => {
  if (opts.stub) return Effect.asVoid(session.resume(Effect.void))
  warmup = newWarmup()
  return Effect.asVoid(session.resume(warmup.ensure))
})
```

- [ ] **Step 4: Guard model picks while paused**

Give `makeSetup` a `paused` dep and use it in the `default` action (in `packages/core/src/setup.ts`):

```ts
readonly paused?: () => boolean
```

In the `default` action, replace

```ts
if (d.onDefault !== undefined) yield* Effect.forkDetach(d.onDefault)
```

with

```ts
// @scenario S-0126
// A pick while the session is paused warms only to verify the driver's first model (first-run setup);
// otherwise the pick waits for /resume.
if (d.onDefault !== undefined && (d.paused?.() !== true || (yield* needed))) yield* Effect.forkDetach(d.onDefault)
```

(`needed` is already defined in setup; the reference is fine because `act` runs after the const is initialized.)

Pass it in live.ts where setup is built:

```ts
paused: () => session.paused(),
```

- [ ] **Step 5: Refuse runs while paused at the API**

In `packages/core/src/server.ts`'s `POST /runs` route, before `thread.run`, guard so a direct API caller gets a clear error instead of a hung turn:

```ts
// @scenario S-0125
const sessionGate = yield* Effect.serviceOption(SessionControl)
if (sessionGate._tag === "Some" && message !== undefined && (yield* sessionGate.value.isPaused)) return error(409, "zarg is paused — POST /resume first")
```

Task 3 defines `SessionControl` with `resume` and `isPaused` (an `Effect.Effect<boolean>`). A run with only a `resume` payload (no message) still proceeds so a parked zarg can be woken after resume.

- [ ] **Step 6: Expose the session on the core's return value**

```ts
return { log, threads, driver: roles.driver, turnOn, yolo, actions, commands, prompts, archive, inbox, setup, session: { resume: warmNow } }
```

- [ ] **Step 7: Run the core tests**

Run: `mise //packages/core:test`
Expected: PASS (no regressions; warmup.test.ts still passes — `makeWarmup` itself is unchanged)

- [ ] **Step 8: Commit**

```bash
git add packages/core/src/live.ts packages/core/src/setup.ts packages/core/src/server.ts
git commit -m "core: route automatic triggers through the session gate; warmup runs on /resume"
```

---

### Task 3: `POST /resume`

**Files:**

- Modify: `packages/core/src/server.ts` (Context services at lines 10–75, routes after `/setup/open` at line ~177)
- Modify: `packages/core/src/main.ts:50` (the Layer.succeed list)

**Interfaces:**

- Consumes: `session: { resume: Effect.Effect<boolean> }` from Task 2.
- Produces: `SessionControl` service `{ readonly resume: Effect.Effect<boolean>; readonly isPaused: Effect.Effect<boolean> }` — Task 2's `/runs` guard consumes `isPaused`; the client's `resume()` (Task 4) consumes the route.

- [ ] **Step 1: Declare the service**

Beside `SetupControl` (line 35):

```ts
export class SessionControl extends Context.Service<SessionControl, { readonly resume: Effect.Effect<boolean>; readonly isPaused: Effect.Effect<boolean> }>()("@zarg/core/SessionControl") {}
```

- [ ] **Step 2: Add the route**

After the `/setup/open` route:

```ts
HttpRouter.route(
  "POST",
  "/resume",
  Effect.gen(function* () {
    const s = yield* Effect.serviceOption(SessionControl)
    if (s._tag === "None") return error(404, "this core has no session gate")
    const resumed = yield* s.value.resume
    return HttpServerResponse.jsonUnsafe({ paused: !resumed })
  }),
),
```

- [ ] **Step 3: Provide it**

In `main.ts:50` add to the `Layer.succeed` list:

```ts
Layer.succeed(SessionControl, { resume: core.session.resume, isPaused: Effect.suspend(() => Effect.succeed(!resumedFlag())) })
```

Because the gate's paused state is mutable, expose the check directly from live.ts instead: make `session: { resume: warmNow, isPaused: Effect.suspend(() => Effect.succeed(session.paused() === false ? false : true)) }` — simpler and exact: `isPaused: Effect.sync(() => session.paused())`. Adjust the return in live.ts:

```ts
session: { resume: warmNow, isPaused: Effect.sync(() => session.paused()) }
```

and `Layer.succeed(SessionControl, { resume: core.session.resume, isPaused: core.session.isPaused })`.

- [ ] **Step 4: Run the core tests and the boundary test of client**

Run: `mise //packages/core:test && mise //packages/client:test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/server.ts packages/core/src/main.ts packages/core/src/live.ts
git commit -m "core: POST /resume warms the default model and flushes held triggers"
```

---

### Task 4: Client — resume command, session state, send refusal

**Files:**

- Modify: `packages/client/src/client.ts` (beside `setup` at line ~95)
- Modify: `packages/client/src/state.ts` (CUSTOM reducer at line ~217–225)
- Modify: `packages/client/src/session.ts` (`send` at line ~44, `command` after the `/login` branch at line ~178, `BUILT_IN` at line 7)
- Test: `packages/client/test/state.test.ts`, `packages/client/test/session.test.ts`

**Interfaces:**

- Consumes: the `POST /resume` route (Task 3).
- Produces: `ThreadState.paused: boolean` and `ThreadState.pausedReason?: string` (Task 6's banner reads them); `client.resume()`; `session.command("/resume")`.

- [ ] **Step 1: Write the failing reducer test**

In `packages/client/test/state.test.ts`, following the file's existing event-fixture pattern:

```ts
test("zarg.session folds the paused state (and its reason) into the thread", () => {
  const started = reduce([customEvent("zarg.session", { paused: true })])
  expect(started.thread.paused).toBe(true)
  const failed = reduce([...started.events, customEvent("zarg.session", { paused: true, reason: "glm did not start: 500" })])
  expect(failed.thread.paused).toBe(true)
  expect(failed.thread.pausedReason).toBe("glm did not start: 500")
  const live = reduce([...failed.events, customEvent("zarg.session", { paused: false })])
  expect(live.thread.paused).toBe(false)
  expect(live.thread.pausedReason).toBeUndefined()
})
```

(Use the file's actual helper for building CUSTOM events — copy how the `zarg.yolo` test builds its event; the shape is `{ type: "CUSTOM", name, value, threadId: "main", seq }`.)

- [ ] **Step 2: Run it to verify it fails**

Run: `mise x -- bun test packages/client/test/state.test.ts`
Expected: FAIL — `paused` undefined

- [ ] **Step 3: Implement the reducer and the client call**

state.ts, beside the `zarg.yolo` case:

```ts
if (e.type === "CUSTOM" && e.name === "zarg.session" && e.seq > s.seq) {
  const v = e.value as { paused?: unknown; reason?: unknown }
  return { ...t, paused: v.paused === true, ...(v.paused === true && typeof v.reason === "string" ? { pausedReason: v.reason } : { pausedReason: undefined }) }
}
```

client.ts, beside `setup`:

```ts
resume: () => request("/resume", { method: "POST", body: "{}" }).pipe(Effect.flatMap((res) => Effect.promise(() => res.json() as Promise<{ paused?: boolean }>))),
```

- [ ] **Step 4: Refuse plain messages while paused, handle `/resume`**

session.ts `send`:

```ts
// @scenario S-0125
send: (text) => {
  if (text.trim().length === 0) return
  if (state.thread.paused === true) {
    set({ ...state, notice: "zarg is paused — /resume to start" })
    return
  }
  post({ message: text })
},
```

session.ts `command`, after the `/login`//`/models` branch:

```ts
// @scenario S-0124
if (name === "/resume") {
  fork(
    opts.client.resume().pipe(
      Effect.map((r) => (r.paused === true ? "zarg stays paused: the model did not start — /models to pick another, then /resume again" : "zarg is resumed: warming the default model, then it takes its turns")),
      Effect.catch((e) => Effect.succeed(e.message)),
      Effect.flatMap((notice) => Effect.sync(() => set({ ...state, notice }))),
    ),
  )
  return
}
```

Add `"/resume"` to the `BUILT_IN` set at line 7 (beside `"/reconcile"`, `"/yolo"` — it is a client built-in, never a plugin command).

- [ ] **Step 5: Run the client tests**

Run: `mise //packages/client:test`
Expected: PASS (state test passes; session tests: add one that a `send` while `thread.paused` posts nothing — assert via the fake core's runs count, following the file's existing fake-core assertions)

- [ ] **Step 6: Commit**

```bash
git add packages/client/src/client.ts packages/client/src/state.ts packages/client/src/session.ts packages/client/test/
git commit -m "client: /resume, zarg.session state, and messages refused while paused"
```

---

### Task 5: `/resume` in the TUI command table

**Files:**

- Modify: `packages/view-tui/src/commands.ts` (the `table` array at line ~51)

- [ ] **Step 1: Add the entry**

```ts
{ cmd: "/resume", desc: "start the session (warms the default model)", arg: { kind: "none" } },
```

- [ ] **Step 2: Run the view-tui tests**

Run: `mise //packages/view-tui:test`
Expected: PASS (the palette/parsing tests cover the table generically; if a test pins the command list verbatim, update its expectation)

- [ ] **Step 3: Commit**

```bash
git add packages/view-tui/src/commands.ts
git commit -m "tui: /resume in the command table"
```

---

### Task 6: The paused banner and the kept draft

**Files:**

- Modify: `packages/view-tui/src/app.tsx` (zarg's `sheet` body, the scrollbox at line ~419)
- Modify: `packages/view-tui/src/view.ts` (`onSubmit` at line ~820)
- Test: `packages/view-tui/src/view.test.ts` (or wherever `onSubmit` is tested today — `rg onSubmit packages/view-tui`)

**Interfaces:**

- Consumes: `thread.paused` / `thread.pausedReason` from Task 4.
- Produces: none (render + input behavior).

- [ ] **Step 1: Write the failing onSubmit test**

```ts
test("while zarg is paused, a plain message is not sent: the sheet opens for the banner and the draft is kept", () => {
  const s = { ...baseState, thread: { ...baseState.thread, paused: true } }
  const r = onSubmit(startUi(), s as never, "hello there")
  expect(r.action).toBeUndefined()
  expect(r.draft).toBe("hello there")
  expect(r.ui.sheet).toBe(true)
  // A command still works while paused.
  const c = onSubmit(startUi(), s as never, "/models")
  expect(c.action).toMatchObject({ type: "command", text: "/models" })
})
```

(`baseState`: reuse the fixture the file's existing onSubmit tests use.)

- [ ] **Step 2: Run it to verify it fails**

Run: `mise x -- bun test packages/view-tui`
Expected: FAIL — the message is sent (`action.type === "send"`)

- [ ] **Step 3: Implement**

view.ts `onSubmit`, just before the final send return:

```ts
// @scenario S-0125
// The gate is hard: nothing implies resume. The message stays in the bar; the banner explains.
if (s.thread.paused === true) return { ui: { ...ui, sheet: true }, draft: text }
```

app.tsx zarg's sheet, as the first child inside the scrollbox (before `conversation(s).map`):

```tsx
{/* @scenario S-0123 */}
{s.thread.paused === true ? (
  <box style={{ flexShrink: 0, paddingLeft: 2, paddingRight: 2 }}>
    <text wrapMode="none" fg={C.attention}>
      <b>{`zarg is paused — /resume to start${s.thread.pausedReason !== undefined ? ` · ${s.thread.pausedReason}` : ""} · /models to switch`}</text>
    </text>
  </box>
) : null}
```

- [ ] **Step 4: Run the view-tui tests**

Run: `mise //packages/view-tui:test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/view-tui/src/app.tsx packages/view-tui/src/view.ts
git commit -m "tui: paused banner in zarg's sheet; plain messages keep their draft while paused"
```

---

### Task 7: Click runs a table's default row action (`@zarg/view`)

**Files:**

- Modify: `packages/view/src/behaviour.ts` (beside `pickRow`, line ~453)
- Test: `packages/view/test/behaviour.test.ts` (the file that already covers `pickRow`/`pressAction` — `rg "pickRow" packages/view/test`)

**Interfaces:**

- Consumes: `pickRow`, `pressAction`, `enabledActions`, `shownRows`, `leafOf` (all already in behaviour.ts).
- Produces: `pickAct(view, ui, sectionId, index, platform = "terminal")` → `{ ui: ViewUi; act?: Act }`. Task 8 consumes it.

- [ ] **Step 1: Write the failing tests**

```ts
// @scenario S-0127
test("a click on a plain row of a table with a default row action runs it (rows from the clicked row)", () => {
  const view = viewWithTable({ actions: [{ id: "default", label: "Use as default", on: "row", default: true }] })
  const r = pickAct(view, startUi(view), "models", 1)
  expect(r.act).toMatchObject({ section: "models", action: "default", rows: ["p:two"] })
})

test("a click on a row of a table without a default action only selects; toggle and ticked rows keep their behavior", () => {
  const view = viewWithTable({ columns: [...], actions: [] })
  expect(pickAct(view, startUi(view), "models", 0).act).toBeUndefined()
  // toggle rows: the sections layer already routes them to onToggle — pickAct is only called for plain rows,
  // but pickAct itself must never fire an action for a read-only or toggle leaf:
  const ro = viewWithTable({ readonly: true, actions: [{ id: "report", label: "Report", on: "row", default: true }] })
  expect(pickAct(ro, startUi(ro), "log", 0).act).toBeUndefined()
})
```

(`viewWithTable`: reuse the fixture helpers the behaviour tests already build views with — a `defineView` layout with one table section whose rows are `[{ id: "p:one" }, { id: "p:two" }]`. Copy the construction from the existing `pressAction` test; do not invent a new schema.)

- [ ] **Step 2: Run to verify failure**

Run: `mise x -- bun test packages/view`
Expected: FAIL — `pickAct` is not exported

- [ ] **Step 3: Implement**

```ts
/** @scenario S-0127 A click or tap on a plain row: the cursor moves there and, when the table declares a default
 * row action, it runs through `pressAction` (an `input` action opens its input first; choices drop down).
 * No default action — or a read-only leaf — means the click only selects, as `pickRow` does. */
export const pickAct = (view: ViewState, ui: ViewUi, sectionId: string, index: number, platform = "terminal"): { readonly ui: ViewUi; readonly act?: Act } => {
  const moved = pickRow(view, ui, sectionId, index)
  const c = leafOf(view, moved, sectionId)
  if (c === undefined || c.leaf.kind !== "table" || c.leaf.readonly === true || c.leaf.toggle === true || c.leaf.selectable === true) return { ui: moved }
  const a = enabledActions(view, c.path).find((x) => x.default === true && x.on !== "none")
  if (a === undefined) return { ui: moved }
  const all = shownRows(view, moved, c.path)
  const row = all[index]
  const sel = (moved.selected[c.path] ?? []).filter((id) => all.some((r) => r.id === id))
  const rows = a.on === "row" ? (row !== undefined ? [row.id] : []) : sel.length > 0 ? sel : row !== undefined ? [row.id] : []
  if (rows.length === 0) return { ui: moved }
  const r = pressAction(view, moved, c.path, a.id, rows)
  return { ui: r.ui, act: r.act }
}
```

Destructive actions stay safe: they are never `default`, so a click cannot resolve them (the spec's rule).

- [ ] **Step 4: Run the view tests**

Run: `mise //packages/view:test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/view/src/behaviour.ts packages/view/test/
git commit -m "view: a click on a plain row runs the table's default row action (S-0127)"
```

---

### Task 8: Dispatch the click's action in the TUI

**Files:**

- Modify: `packages/view-tui/src/app.tsx` (the open agent view's `onPick` at line ~477, and the plugin sheet's `onPick` at line ~720)

- [ ] **Step 1: Dispatch from the tile view's onPick**

```ts
onPick={(section, i) => {
  const v = props.session.state().thread.views?.[viewing]
  if (v === undefined) return
  const r = pickAct(v, latest().view ?? startUi(v), section, i)
  setUi({ ...latest(), focus: "tile", view: r.ui })
  if (r.act !== undefined) act({ type: "act", ...r.act, view: v.agent })
}}
```

Apply the same shape to the plugin sheet's `onPick` (it uses `ui.sheetOf` and `sheetView`; dispatch with `view: sheetViewState.agent`).

- [ ] **Step 2: Run the view-tui tests**

Run: `mise //packages/view-tui:test`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add packages/view-tui/src/app.tsx
git commit -m "tui: a click on a plain row runs its default action (setup models, login fields)"
```

---

### Task 9: The setup sheet says how to act

**Files:**

- Modify: `packages/view-tui/src/sections.tsx` (the table leaf renderer: title line ~200–215 and `TableButtons` at lines ~368–385)
- Test: `packages/view-tui/src/sections.test.ts` (existing sections render tests)

**Interfaces:**

- Consumes: `enabledActions` (from `@zarg/view`), the leaf's `search` flag.
- Produces: none.

- [ ] **Step 1: Write the failing render test**

```ts
// @scenario S-0128
test("a table section's title line carries its hint: the default action, Enter, and search", () => {
  const screen = renderView(viewWithTable({ search: true, actions: [{ id: "default", label: "Use as default", on: "row", default: true }] }))
  expect(screen).toContain("⏎ on a row Use as default")
  expect(screen).toContain("type to search")
})
```

(Reuse the sections tests' render helper; `renderView` stands for whatever the file already uses to draw a view to text.)

- [ ] **Step 2: Run to verify failure**

Run: `mise x -- bun test packages/view-tui`
Expected: FAIL

- [ ] **Step 3: Implement**

In the table leaf renderer, build the hint from what the table offers now:

```ts
const acts = leaf.kind === "table" ? enabledActions(view, path).filter((a) => a.on !== "none" && a.highlight !== true) : []
const def = acts.find((a) => a.default === true)
const hint = [
  ...(def !== undefined ? [`⏎ on a row ${def.label.toLowerCase()}`] : []),
  ...(leaf.search === true ? ["type to search"] : []),
  ...(acts.some((a) => a.key !== undefined) ? [`space marks`, ...acts.filter((a) => a.key !== undefined).map((a) => `${a.key} ${a.label.toLowerCase()}`)] : []),
].join(" · ")
```

Render it dim and right-aligned on the section's title line (same fit pattern the Log in input's hint uses at lines 156–167: `fit(hint, Math.max(0, width - title.length - 6))`), and move the `TableButtons` row so it renders directly under the title (above the rows) instead of after them, so a long list cannot push the buttons below the fold.

- [ ] **Step 4: Run the view-tui tests and the whole-package suites touched so far**

Run: `mise //packages/view-tui:test && mise //packages/view:test && mise //packages/client:test && mise //packages/core:test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/view-tui/src/sections.tsx
git commit -m "tui: every table section shows how to act, buttons above the rows"
```

---

### Task 10: E2E proofs for the new scenarios, then tags and the config flip

**Files:**

- Modify: `packages/e2e/journeys/J-0002.test.ts` (add proves for S-0123, S-0124, S-0125, S-0126, S-0127, S-0128)
- Modify: the implementing files, to add `// @scenario` tags where not already added in Tasks 1–9
- Graph (via `mise run -q zarg -- tool call gherkin/edit-scenario '{"id":"S-0123","planned":false}'` for each of S-0123…S-0128 once proven)
- Modify: `~/.config/zarg/config.toml` (outside the repo; last)

**Interfaces:**

- Consumes: the harness exports used by J-0002 today (`journey`, `proves` via the callback, `s.open()`, `termOf`, `command`, `fakeRouter`), and `fakeRouter`'s `state()`/`coldTurns()` from `packages/e2e/src/fake-router.ts`.

- [ ] **Step 1: Add the journey steps**

Model the steps on the existing ones (`s.open()` boots the TUI; `command(t, …)` runs a slash command; `t.waitFor`/`t.waitGone` poll the screen):

```ts
// A zarg-router stand-in so the warm path is observable: state() says cold/running, coldTurns() counts pre-warm turns.
const router = fakeRouter({ model: "e2e-glm", cells: ['yield* Rlm.done({ value: "ok" })'] })

proves("S-0123", async (s) => {
  const t = await s.open()
  // The session starts paused: the banner names /resume and /models, and no warm call reached the router.
  await t.waitFor("zarg is paused", 30_000)
  expect(router.state()).toBe("cold")
  s.note("log", "screen at start (paused banner)", t.screen())
})

proves("S-0124", async (s) => {
  const t = termOf(s.term, "S-0124")
  await command(t, "/resume")
  await t.waitGone("zarg is paused", 15_000)
  // The default model warms before the first turn: the router is running and no turn was served cold.
  await t.waitFor(/warming|zarg is resumed/, 15_000)
  expect(router.state()).toBe("running")
  expect(router.coldTurns()).toBe(0)
})

proves("S-0125", async (s) => {
  const t = termOf(s.term, "S-0125")
  // (Fresh world: still paused.) A plain message is refused: the draft stays, the banner shows, nothing ran.
  await t.waitFor("zarg is paused", 30_000)
  await t.type("do the thing")
  t.press("enter")
  await Bun.sleep(1_000)
  expect(t.screen()).toContain("do the thing") // draft kept
  expect(t.screen()).toContain("zarg is paused")
  expect(router.state()).toBe("cold")
})

proves("S-0126", async (s) => {
  const t = termOf(s.term, "S-0126")
  await command(t, "/models")
  await t.waitFor("Use as default", 10_000)
  await t.choose("e2e-glm") // highlight the model row
  t.press("enter")
  await Bun.sleep(1_000)
  // The pick took (the summary says the default) but nothing warmed while paused.
  expect(t.screen()).toMatch(/default: .*e2e-glm/)
  expect(router.state()).toBe("cold")
})

proves("S-0127", async (s) => {
  const t = termOf(s.term, "S-0127")
  // (Setup still open from S-0126's world.) A click on the model row runs "Use as default" directly.
  await t.click("e2e-glm")
  await t.waitFor(/default: .*e2e-glm/, 10_000)
})

proves("S-0128", async (s) => {
  const t = termOf(s.term, "S-0128")
  // Every section's title line carries its hint.
  expect(t.screen()).toContain("⏎ on a row")
  expect(t.screen()).toContain("type to search")
})
```

Match each step's world setup to how J-0002 configures providers today (the journey file's `provider`/`fakeProvider` setup; add the `router` beside it and point the zarg-router provider's `ZARG_ROUTER_URL` at `router.url` the way the existing router-based journeys do — copy their pattern). `t.click` must match the harness's actual click step name in `packages/e2e/src/steps.ts` — read it and use the real API (the TUI's rows are clickable via `onMouseDown`, so a PTY mouse event or the harness's row-act helper both prove the same path; prefer whatever `steps.ts` already exposes).

- [ ] **Step 2: Run the fast tier**

Run: `mise run e2e`
Expected: the new proofs pass; previously-green proofs stay green. Fix journey code (not product code) until they do.

- [ ] **Step 3: Clear `planned` and tag**

Once each scenario is proven: `mise run -q zarg -- tool call gherkin/edit-scenario '{"id":"S-0123","planned":false}'` (same for S-0124…S-0128), confirm every implementing file carries its `// @scenario <id>` comment (the tags are written in Tasks 1–9; add any missing ones now), and check the tags resolve:

Run: `mise run audit --scenario S-0123` (repeat per id)
Expected: the scenario is proven at its current version (evidence at `.zarg/evidence/S-01xx.json`)

- [ ] **Step 4: Run the full verification**

Run: `mise run verify`
Expected: PASS (typecheck + tests for every package)

- [ ] **Step 5: Commit graph, evidence and code**

```bash
git add .zarg/graph .zarg/evidence packages/
git commit -m "req: paused start proven end to end (S-0123..S-0128 built)"
```

- [ ] **Step 6: Flip the default model (operator's machine, last)**

Edit `~/.config/zarg/config.toml` line-preserving: under `[roles]`, set `default = "zarg-router:glm-5.3-flash"`. Leave `decision = "zarg-router:jevk5"` as written. Do not print or commit the file's other contents.

---

### Task 11: DOX pass and closeout

**Files:**

- Modify: `packages/core/AGENTS.md` and `packages/view/AGENTS.md` / `packages/view-tui/AGENTS.md` (only where the change affects a documented contract)
- Read: root `AGENTS.md` (Child DOX Index)

- [ ] **Step 1: Walk the DOX chain for every changed path** (`packages/core/src/session-gate.ts`, `live.ts`, `server.ts`, `setup.ts`, `packages/client/src/*`, `packages/view/src/behaviour.ts`, `packages/view-tui/src/*`) and read each owning AGENTS.md.

- [ ] **Step 2: Update the nearest owning AGENTS.md** where a contract changed: the core's (the session gate: a core starts paused; `/resume` warms and flushes; `/runs` refuses while paused), the view platform's (click on a plain row runs the table's default row action; sections carry hint lines), and view-tui's (the paused banner; `/resume`). Refresh the parents' Child DOX Index entries only if a section's scope description changed. Remove stale text the change contradicts (e.g. any "warms at startup" wording in the core's docs).

- [ ] **Step 3: Report docs left unchanged and why** — package docs that never described startup/warm/click behavior stay as they are.

---

## Self-Review (done while writing)

- **Spec coverage:** paused start + held triggers (Tasks 1–2), `/resume` end to end (Task 3, 5), warm failure keeps paused (Task 1 tests, Task 2's `setup.failed` path), banner + refused messages (Task 6), picks don't warm while paused with the first-run exception (Task 2 Step 4), click acts + scoping (Task 7–8), hints + buttons (Task 9), e2e proofs and stale-proof re-runs via `mise run e2e` (Task 10), config flip last (Task 10 Step 6), DOX pass (Task 11). S-0123–S-0128 all map to tasks.
- **Placeholders:** the e2e step says to match the harness's real click API from `steps.ts` — that is a research instruction with a named file, not a TBD; every other step carries concrete code.
- **Type consistency:** `makeSessionGate`'s names (`paused()`, `hold`, `resume`) are used identically in Tasks 2–3; `pickAct`'s `{ui, act?}` matches Task 8's dispatch; `ThreadState.paused`/`pausedReason` match Task 6's reads.
