# Model roles picker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (subagent-driven is unavailable this session). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The setup sheet leads with a Model roles summary — default and decisions, both mandatory and explicit — and a review save writes both at once; nothing auto-closes except that save.

**Architecture:** All state lives in the core's setup module (`packages/core/src/setup.ts`): `pending` roles plus the role whose model list is open. The sheet's sections become: summary (roles + paused note), `roles` table (two rows, "choose" action each, plus the save action), providers, login fields, and the `models` table rendered only while a role is open. The client and view-tui need no new section kinds — it is tables and actions as today. Click-acts (S-0127) work unchanged: the roles rows have default actions.

**Tech Stack:** Bun + Effect; `@zarg/view` schema (tables, actions, `on: "none"` key actions); the e2e harness (`journey`, `proves`, `command`, `click`).

## Global Constraints

- Run everything through mise: `mise x -- bun …`; package tasks `mise //packages/<name>:test`.
- Bun only; tests spawn `process.execPath`, never a bare bun.
- Tag code and tests with `// @scenario <id>` comments (S-0132, S-0133, and the amended S-0085 flow). Never edit `.zarg/graph` by hand — only `mise run -q zarg -- tool call`.
- `packages/client` and `packages/view-tui` never import `@zarg/core` or a `/server` subpath.
- `mise run verify` passes before any commit; the spec is `docs/superpowers/specs/2026-10-12-model-roles-picker-design.md`.
- Clauses ≤15 words, no "if", no "and" (graph edits).

---

### Task 1: The roles state machine in the setup module

**Files:**
- Modify: `packages/core/src/setup.ts` (the module state beside `let selected`, ~line 46; the render body ~line 99–112; the `act` actions ~line 138–220)
- Test: `packages/core/test/setup.test.ts` (extend the existing makeSetup tests)

**Interfaces:**
- Produces: module state `pending: { default?: string; decisions?: string }`, `openRole?: "default" | "decisions"`; the act actions `role` (open a role's list), `save` (write both). The `default` models-table action becomes `pick` and sets the open role's pending ref without saving.

- [ ] **Step 1: Write the failing tests**

In `packages/core/test/setup.test.ts`, following the file's existing makeSetup harness (fake providers, config, agentEvents):

```ts
// @scenario S-0132
test("roles: a role's pick is pending; save writes both roles at once and closes; a lone pick saves nothing", async () => {
  // Build makeSetup with one ready provider listing e2e/one (tools) and e2e/two (no tools).
  // act("role", ["default"]) → openRole "default"; act("pick", ["zarg:e2e/one"]) → pending.default set, nothing written.
  // expect(configWriteCount).toBe(0)
  // act("role", ["decisions"]); act("pick", ["zarg:e2e/one"]) → pending.decisions set.
  // act("save", []) → writeUserConfig saw { default: "zarg:e2e/one", decision: "zarg:e2e/one" } exactly once,
  //   and a close event was emitted (agentEvents "close", surface "setup").
})

// @scenario S-0132
test("roles: save is refused while a role is unpicked; esc-free reopening shows both roles from the config", () => {
  // Only default pending: act("save", []) → notice names the missing role, config untouched, no close event.
  // A config that already carries roles.default and roles.decision: a fresh makeSetup renders both roles set
  //   (the roles rows' cells name them) without any pick.
})
```

Assert via the harness's existing seams (the fake `writeUserConfig` counting edits, `agentEvents` collecting events) — copy the file's current default-action test for construction.

- [ ] **Step 2: Run them to verify they fail**

Run: `mise x -- bun test packages/core/test/setup.test.ts`
Expected: FAIL — no `role`/`save`/`pick` actions exist.

- [ ] **Step 3: Implement**

In `setup.ts`:

```ts
// The Model roles section: both roles mandatory and explicit — the pending pair is saved at once or not at all.
// @scenario S-0132
const pending: { default?: string; decisions?: string } = {}
let openRole: "default" | "decisions" | undefined
```

Seed from the live config at first render: `if (pending.default === undefined) pending.default = d.config.roles.default` and likewise `pending.decisions = d.config.roles.decision` (an existing config opens with both roles shown).

Rework `render`:

- The summary line names both roles and the paused rule: `default: X · decisions: Y` plus, when `d.paused?.() === true`, ` · picks wait for /resume`. Keep the warm-failure prefix as is, but change its hint to "pick another model below" only while a role's list is open — otherwise "choose a role above".
- New section `roles`: two rows (`id: "default"`, `id: "decisions"`), cells naming the role and its current value (`pending.default ?? "not chosen"`; the decisions row shows `pending.decisions ?? "not chosen"`), with a tone glyph on rows whose value changed against the config (pending ≠ config → `⚠`). Actions: `choose` (`on: "row"`, `default: true`) and `save` (`on: "none"`, `key: "s"`, label "Save these roles").
- The `models` section stays but renders **only while `openRole` is set**, its rows unchanged (ST-0033), and its row action renamed `pick`.

In `act`:

- Remove the `default` action's body; add:

```ts
// @scenario S-0132
if (action === "role") {
  openRole = rows[0] === "default" || rows[0] === "decisions" ? rows[0] : undefined
  yield* render
  return { notice: openRole === undefined ? "pick a role" : `choose ${openRole === "default" ? "the default model" : "the decision model"}` }
}
if (action === "pick") {
  const ref = rows[0]
  if (ref === undefined || openRole === undefined) return { notice: "pick a model" }
  // @scenario S-0036 — both roles refuse models without tool calls, with the reason.
  const [provider, ...rest] = ref.split(":")
  const st = known.get(provider ?? "")
  const m = st?.ok === true ? st.models.find((x) => x.id === rest.join(":")) : undefined
  if (m !== undefined && !m.supportsTools && !m.capabilities.includes("tools")) return { notice: `${ref} cannot fill a role: it has no tool calls, and every agent works through them` }
  pending[openRole] = ref
  yield* render
  return { notice: `${openRole}: ${ref} — s to save both roles` }
}
if (action === "save") {
  if (pending.default === undefined || pending.decisions === undefined) return { notice: `both roles are needed: ${pending.default === undefined ? "default" : "decisions"} is not chosen` }
  const before = yield* d.writeUserConfig({ default: pending.default, decision: pending.decision !== undefined ? undefined : pending.decisions })
  // ^ writeUserConfig's edit shape: extend it to accept decision directly (Task 1 Step 4).
  yield* d.reloadConfig.pipe(Effect.catch((e) => Effect.andThen(Effect.andThen(d.restoreUserConfig(before), Effect.ignore(d.reloadConfig)), Effect.fail(e))))
  failure = undefined
  const role0 = openRole
  openRole = undefined
  yield* render
  d.agentEvents("core", { event: "close", surface: "setup", id: AGENT })
  // @scenario S-0126 — the warm waits for /resume while paused; otherwise it warms at once.
  if (d.onDefault !== undefined && (d.paused?.() !== true || (yield* needed))) yield* Effect.forkDetach(d.onDefault)
  return { notice: `roles saved: default ${pending.default} · decisions ${pending.decisions}` }
}
```

- [ ] **Step 4: Extend `Config.setUserConfig` to take `decision` directly**

`packages/model/src/config.ts` — the edit shape gains `decision?: string` (the operator's explicit choice, replacing `decisionIfUnset`): `role("decision", edit.decision, true)` (replace semantics). Keep `decisionIfUnset` for one release? **No** — remove it: its only caller is the setup module, which this plan rewrites. Update its docstring and the existing config tests.

- [ ] **Step 5: Run the tests**

Run: `mise //packages/core:test && mise //packages/model:test`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/setup.ts packages/core/test/setup.test.ts packages/model/src/config.ts packages/model/test/
git commit -m "core: the Model roles section — both roles pending, one save writes both (S-0132)"
```

---

### Task 2: Nothing closes but the save

**Files:**
- Modify: `packages/core/src/setup.ts` (the `default` action's close — now gone — and `openIfNeeded`/`failed`)
- Test: `packages/core/test/setup.test.ts`

**Interfaces:**
- Consumes: Task 1's state machine.
- Produces: the sheet's only close is the save; `openIfNeeded` still opens while the driver has no working model; `failed(reason)` opens the roles (not the model list).

- [ ] **Step 1: Write the failing tests**

```ts
// @scenario S-0085
test("roles: a pick never closes the sheet; only the save does; a warm failure reopens on the roles", async () => {
  // Both roles picked and saved: exactly one close event. Then act("pick") again (reopen): no further close.
  // setup.failed("x") re-renders with failure set and the roles visible, no model list open.
})
```

- [ ] **Step 2: Implement**

- The old `default` action's `if (!(yield* needed)) d.agentEvents(...close...)` is deleted with the action (Task 1).
- `failed(reason)` keeps `failure = reason` but calls `open()` (roles view), not `open("models")`.
- `openIfNeeded` unchanged.

- [ ] **Step 3: Run and commit**

Run: `mise //packages/core:test`
Expected: PASS

```bash
git add packages/core/src/setup.ts packages/core/test/setup.test.ts
git commit -m "core: the setup sheet closes on the roles save alone (S-0085)"
```

---

### Task 3: The terminal renders the roles

**Files:**
- Modify: `packages/view-tui/src/sections.tsx` — nothing structurally new (tables already render hints/buttons); verify the `save` action's `s` key binding renders in the hint line
- Test: `packages/view-tui/src/sections.test.tsx` (a render with the setup layout: roles rows, the save key hint, the scoped list hidden while no role is open)

- [ ] **Step 1: Write the failing render test**

```tsx
// @scenario S-0132
test("the setup sheet's roles rows and save key render; the model list stays hidden until a role opens", () => {
  const screen = renderView(setupLayoutWithRoles()) // reuse the sections tests' render helper with a defineView layout:
  // sections: summary(text), roles(table with actions [{id:"choose",on:"row",default:true},{id:"save",on:"none",key:"s"}]), providers(table)
  expect(screen).toContain("1 · default")
  expect(screen).toContain("2 · decisions")
  expect(screen).toContain("s Save these roles")
  expect(screen).not.toContain("model") // the scoped list is absent while no role is open
})
```

- [ ] **Step 2: Run to verify, then fix whatever the renderer lacks**

Run: `mise //packages/view-tui:test`
Expected: FAIL only if a section with no rows hides its actions or the hint line omits `on: "none"` key actions — fix in `sections.tsx` (the hint builder from Task 9 already lists key-bound actions; ensure an empty table still renders its buttons row).

- [ ] **Step 3: Run the package suites and commit**

Run: `mise //packages/view-tui:test && mise //packages/view:test`

```bash
git add packages/view-tui/src/sections.tsx packages/view-tui/src/sections.test.tsx
git commit -m "tui: the roles rows, the save key, and the scoped model list"
```

---

### Task 4: E2E proofs and the graph flips

**Files:**
- Modify: `packages/e2e/journeys/J-0002.test.ts` — rework the setup proves for the roles flow; add proves for S-0132 and S-0133
- Graph: flip S-0132/S-0133 planned → false via `mise run -q zarg -- tool call gherkin/edit-scenario` after their proofs pass

**Interfaces:**
- Consumes: the roles actions (`role`, `pick`, `save`), the click helper from the paused-start work, the `resume` helper.

- [ ] **Step 1: Rework the affected proves, add the new ones**

- S-0035 (pick the default) becomes: choose the default role → click the model row → the notice names the pending role and "s to save" → the sheet stays open. Then complete via `command(t, "/save")`? — no: save is the roles action; run it by clicking the roles' save button (`t.click("Save these roles")`) or pressing `s`. Assert the close ("esc closes" gone) and the config's roles (read `~/.config/zarg`-equivalent world user dir… the project config: read `s.w.project/.zarg/config.toml` — no: roles live in the USER config; the journey asserts via `s.cli(["tool", "call", …])`? — assert on the notice + the closed sheet, and on the world's `user/config.toml` content).
- S-0085: after the save, the sheet closes (its proof) — fold into the S-0035 step above or keep separate per the journey's structure.
- S-0036 (refusal without tools): choose a role, click the no-tools model, the refusal notice shows, nothing saved.
- New S-0132 proves: both roles picked → save → both roles in the world's user config, the sheet closed, one close event.
- New S-0133 proves: choose the decisions role → pick → the roles summary shows it beside the default.
- S-0086/0087 (`/login`, `/models` reopen) keep working — adjust waits for the roles summary if their text changed.

- [ ] **Step 2: Run the tier, flip, audit**

Run: `mise run e2e -- J-0002` then per journey as needed; flip S-0132/S-0133 planned → false once proven; `mise run audit --summary` → proof 0 problems.

- [ ] **Step 3: Commit**

```bash
git add packages/e2e .zarg/evidence .zarg/graph
git commit -m "req: the model roles picker proven end to end (S-0132, S-0133)"
```

---

### Task 5: Verify and DOX

- [ ] `mise run verify` — the whole monorepo, green.
- [ ] Root `AGENTS.md`: the `packages/core` bullet's setup sentence gains the roles summary and the mandatory pair (replacing the `roles.decision`-when-offered wording); the client/view-tui bullets only if their surface wording changed.
- [ ] Commit: `docs: the model roles picker in the package descriptions`.

---

## Self-Review

- **Spec coverage:** roles summary leading (T1/T3), both roles mandatory + Save gating (T1), save writes both at once and closes (T1/T2), no other close (T2), scoped list + refusal for both roles (T1), paused deferral (T1, S-0126), warm failure reopens on the roles (T2), existing configs show their roles (T1), decisionIfUnset removed (T1 Step 4), e2e proofs + graph flips (T4), DOX (T5).
- **Placeholders:** the e2e step names the assertion surfaces concretely (notice text, world user-config path, close events); Task 3's test uses the sections tests' existing helper — named, not TBD.
- **Type consistency:** `pending`/`openRole` are Task 1's names, used by T2/T4; `role`/`pick`/`save` action ids match the view-tui hints and the journey's key presses.
