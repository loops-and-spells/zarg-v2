import { expect, test } from "bun:test"
import { passMessage } from "../src/phases"
import { landedTopic, passSummary } from "../src/reconcile"

test("a pass that built nothing says so: its commit holds plans, never a feat with no scenarios", () => {
  expect(passMessage(["S-0001", "S-0002"], [])).toBe("feat: implement S-0001, S-0002")
  expect(passMessage([], ["S-0001"])).toBe("chore: plan S-0001 (not built yet: see the findings)")
  expect(passSummary({ status: "landed", landed: [], failed: ["S-0001"], commit: "71fa0421234" } as never)).toBe("Nothing built: S-0001 need your attention (see the driver's agenda). Its plan is in 71fa042.")
  expect(passSummary({ status: "landed", landed: ["S-0002"], failed: [], commit: "abcdef0123" } as never)).toBe("Landed S-0002 in abcdef0.")
})

// @scenario S-0022
test("a landed pass reports to the inbox what it built, by the scenarios' titles; one that built nothing does not", () => {
  const titles: Record<string, string> = { "S-0001": "A note keeper writes a note", "S-0002": "A note keeper lists notes" }
  expect(landedTopic({ status: "landed", landed: ["S-0001", "S-0002"], failed: [], commit: "8977b96aaaa" } as never, (id) => titles[id])).toEqual({
    kind: "report",
    key: "landed:8977b96aaaa",
    title: "Built: A note keeper writes a note; A note keeper lists notes (8977b96)",
    why: "reconcile",
    about: ["S-0001", "S-0002"],
  })
  expect(landedTopic({ status: "landed", landed: [], failed: ["S-0001"], commit: "71fa042" } as never, () => undefined)).toBeUndefined()
})
