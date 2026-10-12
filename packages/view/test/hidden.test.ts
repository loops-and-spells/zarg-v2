import { expect, test } from "bun:test"
import { actionFor, checkSet, focusNext, ordered, pickAct, startUi, type ViewState } from "../src"

const view: ViewState = {
  agent: "setup",
  layout: { name: "setup", sections: [
    { id: "models", kind: "table", role: "primary", actions: [{ id: "pick", label: "Pick", on: "row", default: true }] },
    { id: "roles", kind: "table", role: "primary", actions: [{ id: "role", label: "Choose", on: "row", default: true }] },
  ] },
  data: { models: { hidden: true, rows: [{ id: "p:m", cells: {} }] }, roles: { rows: [{ id: "default", cells: {} }] } },
}

// @scenario S-0132
test("a hidden table survives wire validation but is absent from focus, clicks and actions", () => {
  const checked = checkSet(view.layout, "models", view.data.models)
  expect(checked.ok).toBe(true)
  if (checked.ok) expect(checked.data).toMatchObject({ hidden: true })
  expect(ordered(view.layout, view.data).map((s) => s.id)).toEqual(["roles"])
  const ui = startUi(view)
  expect(actionFor(view, ui, "return")).toEqual({ section: "roles", action: "role", rows: ["default"] })
  expect(focusNext(view, ui, 1).focus).toBe(0)
  expect(pickAct(view, ui, "models", 0).act).toBeUndefined()
  const open = { ...view, data: { ...view.data, models: { hidden: false, rows: [{ id: "p:m", cells: {} }] } } }
  expect(actionFor(open, startUi(open), "return")).toEqual({ section: "models", action: "pick", rows: ["p:m"] })
})
