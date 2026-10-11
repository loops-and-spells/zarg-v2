# Paused start and /resume — design

Date: 2026-10-11
Scenarios: S-0123, S-0124, S-0125, S-0126 (journey J-0002 "Set up"), S-0039 amended
Approved approach: A — pause as core state, wakes deferred

## Problem

The default model (`zarg-router:deepseek-v4.1-flash-exl3` in `~/.config/zarg/config.toml`) warms at core startup:
`live.ts` forks `warmup.ensure`, which posts `/admin/warm` to the zarg-router, swapping deepseek into VRAM and
evicting whatever else was loaded (glm-5.3-flash). Zarg can also wake on agenda items right after start, so it makes
inference calls on its own. The operator wants to start zarg, manage models first (`/models`), and only begin the
session deliberately.

## Behavior

- Every core start begins `paused`. Nothing transitions it except `/resume`. Resumed state is per-session, never
  persisted; a restart is paused again.
- While paused:
  - No startup warmup (the startup fork of `warmup.ensure` goes away).
  - `wakeMain`, `planner.tick`, `triageTick`, and `intentTick` enqueue into one FIFO queue of thunks instead of
    firing. The reconcile phase's wake enters the same queue, so it can never flush ahead of the startup
    `main.wake`. `/resume` flushes strictly in enqueue order.
  - Setup's `onDefault` (warm-on-pick) is a no-op — except while the driver has no working model at all, where the
    pick must still verify the model (first-run setup refuses a model without tool calls; that check is user-driven
    login, not autonomous inference).
  - Plugin loading, grants, inbox, and graph tools run normally, so `/models` and the views needed to manage models
    are live.
- `/resume` (new): `POST /resume` on the core API. It runs `warmup.ensure` (the warmup agent shows progress); on
  success it flips to `resumed` and flushes the queue. Idempotent when already resumed.
- Warm failure keeps the core paused: `setup.failed` opens the models picker as today, the banner shows the reason,
  and the queue is untouched. A later `/resume` retries the warm from scratch.
- The core announces a `zarg.session` activity event on every transition: `paused` at start (with the warm-failure
  reason when it failed), `resumed` on resume. The client's `reduce` folds it into session state; the TUI renders a
  banner in zarg's conversation area: "zarg is paused — /resume to start · /models to switch".
- A plain message typed while paused is refused client-side with the same hint, keeping the draft. No action implies
  resume — the gate is hard (scenario S-0125).
- Stub cores (`ZARG_CORE_STUB`) are unaffected.

## Setup sheet: clicking acts, and the sheet says how (S-0127, S-0128)

The operator could not set a model: a click on a table row only moves the selection, the working path (⏎ on the
row, or the "Use as default" button below the fold of a 16-model list) is undiscoverable, and the sheet says nothing
about how to act.

- A click on a plain selection table's row runs that row's **default action** through the same `pressAction` path —
  so an action with `input` opens its input first, and one with choices drops them down — but only when the table
  declares a default row action at all. Read-only rows keep reporting, toggle rows keep flipping, ticked rows keep
  marking; no default action means the click only selects, as today.
- Actions that are destructive stay non-default ("Clear", backlog "Drop"), so a click can never fire them.
- Every section of the setup sheet shows a hint line with its actions and keys ("⏎ on a row uses it as default ·
  type to search"), and a table's action buttons render where they cannot fall below the fold of its rows.

## Out of scope

- A `--resume` flag for headless cores (a headless start is paused until a client resumes it).
- Any auto-resume heuristic.

## Graph changes

- S-0123 Operator starts zarg paused → ST-0141 "zarg is paused until the operator resumes".
- S-0124 Operator resumes zarg → ST-0037, ST-0038 (reuse).
- S-0125 Operator holds a message while paused → ST-0142, ST-0143.
- S-0126 Operator picks a model while paused → ST-0144.
- S-0039 gains ST-0141 as a Then (a failed warm leaves zarg paused).

## Code changes

- `packages/core/src/live.ts` — session state, wake queue, warmup wiring, `onDefault` gating, `zarg.session` events.
- `packages/core/src/server.ts` — `POST /resume`.
- `packages/client/src/client.ts` — `resume()`.
- `packages/client/src/session.ts` — `/resume` built-in (beside `/login`, `/models`).
- `packages/client/src/state.ts` — fold `zarg.session` into session state.
- `packages/view/src/behaviour.ts` — row-click resolution: a plain selection table's click resolves to its default
  row action when one exists (still `undefined` — pure selection — when it does not).
- `packages/view-tui/src/app.tsx` — dispatch the resolved action from `onPick`.
- `packages/view-tui/src/sections.tsx` — per-section hint lines; table action buttons kept above the fold.
- `packages/view-tui/src/commands.ts` — `/resume` command entry.
- `packages/view-tui/src/view.ts` (or layers) — paused banner; refuse plain messages while paused, keep the draft.

## Config

`~/.config/zarg/config.toml`: `default = "zarg-router:glm-5.3-flash"` (the router serves that id), edited
line-preserving. Not part of the repo.

## Testing

- Core unit tests: the gate holds everything while paused; FIFO flush order (reconcile wake cannot precede the
  startup `main.wake`); warm failure keeps the core paused with the queue intact.
- Client reducer test for `zarg.session`; view-tui banner rendering and refused-message test.
- View behaviour tests: click on a table with a default row action resolves to that action (with `input` opening the
  input first); tables without one, read-only, toggle and ticked rows keep their behavior; destructive actions never
  resolve from a click. Sections render their hint lines.
- J-0002 e2e gains a paused-start proof (fast tier). S-0037/S-0039 proofs may go stale from the warmup change;
  re-run their journeys via `mise run e2e`.

## Implementation notes

- Warmup is moved behind the transition, not removed: `/resume` and a post-resume model pick both call
  `warmup.ensure` (fresh `makeWarmup` per call, as `warmNow` does today).
- While paused, zarg's `makeThread` still exists (views, commands work); only wake-driven turns and warmup are held.
