import { expect, test } from "bun:test"
import { initial, type SessionState } from "@zarg/client"
import { startUi, type ViewState } from "@zarg/view"
import { onKey } from "../src/layers"
import { initialUi } from "../src/view"

const view = (open: boolean): ViewState => ({
  agent: "core:setup",
  layout: { name: "setup", sections: [
    { id: "models", kind: "table", role: "primary", actions: [{ id: "pick", label: "Choose model", on: "row", default: true }] },
    { id: "roles", kind: "table", role: "primary", actions: [{ id: "role", label: "Choose role", on: "row", default: true }, { id: "save", label: "Save these roles", on: "none", key: "s" }] },
  ] },
  data: { models: { hidden: !open, rows: [{ id: "p:one", cells: {} }] }, roles: { rows: [{ id: "default", cells: {} }, { id: "decisions", cells: {} }], actions: ["role"] } },
})
const state = (v: ViewState): SessionState => ({ core: "up", thread: { ...initial("main"), views: { "core:setup": v } } })
const ui = (v: ViewState) => ({ ...initialUi, focus: "tile" as const, sheet: true, sheetOf: "core:setup", sheetView: startUi(v) })

// @scenario S-0132
test("Esc in the model list returns to roles; Esc on roles discards the draft and dismisses", () => {
  const open = view(true)
  const back = onKey(ui(open), state(open), { name: "escape" }, 0)
  expect(back.ui.sheet).toBe(true)
  expect(back.action).toMatchObject({ type: "act", agent: "core:setup", action: "back", rows: [] })
  const roles = view(false)
  const cancel = onKey(ui(roles), state(roles), { name: "escape" }, 0)
  expect(cancel.ui.sheet).toBe(false)
  expect(cancel.action).toMatchObject({ type: "act", agent: "core:setup", action: "cancel", rows: [] })
  expect(onKey(ui(roles), state(roles), { name: "s" }, 0).action).toBeUndefined()
})
