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

// @scenario S-0086 S-0026
test("Esc leaves provider settings at providers root, then dismisses root", () => {
  const base = view(false)
  const settings: ViewState = { ...base, layout: { ...base.layout, sections: [
    ...base.layout.sections,
    { id: "providers", kind: "table", role: "primary", actions: [{ id: "login", label: "Configure", on: "row", default: true }] },
    { id: "fields", kind: "table", role: "primary" },
  ] }, data: { ...base.data, roles: { hidden: true, rows: [] }, providers: { hidden: true, rows: [{ id: "p", cells: {} }] }, fields: { hidden: false, rows: [] } } }
  const back = onKey(ui(settings), state(settings), { name: "escape" }, 0)
  expect(back.ui.sheet).toBe(true)
  expect(back.action).toMatchObject({ action: "back" })
  const root = { ...settings, data: { ...settings.data, fields: { hidden: true, rows: [] }, providers: { hidden: false, rows: [{ id: "p", cells: {} }] } } }
  expect(onKey(ui(root), state(root), { name: "escape" }, 0).ui.sheet).toBe(false)
})

// @scenario S-0140
test("Esc during browser authorization returns to providers without dismissing setup", () => {
  const base = view(false)
  const v: ViewState = { ...base, layout: { ...base.layout, sections: [...base.layout.sections, { id: "authentication", kind: "table", role: "primary" }] }, data: { roles: { hidden: true }, models: { hidden: true }, fields: { hidden: true }, providers: { hidden: true }, authentication: { hidden: false, rows: [{ id: "callback", cells: {} }] } } }
  const back = onKey(ui(v), state(v), { name: "escape" }, 0)
  expect(back.ui.sheet).toBe(true)
  expect(back.action).toMatchObject({ action: "back" })
})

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
