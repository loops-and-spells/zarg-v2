import { expect, test } from "bun:test"
import { lostTags, planProblem, unchangedRedo } from "../src/phases"

// @scenario S-0057
test("a plan without its sections is no plan: the planner's answer is refused", () => {
  expect(planProblem("placeholder")).toContain("## Approach")
  expect(planProblem("## Approach\nDo it.\n## Files\n- src/a.ts — it\n## Tests\n- a — it\n## Depends on\nnone")).toBeUndefined()
})

// @scenario S-0122
test("a scenario built again for a code plan that changed no file fails: the code still falls short", () => {
  expect(unchangedRedo("S-0004", [], "remove must drop the habit")).toMatchObject({ ok: false, kind: "blocked-scenario" })
  expect(unchangedRedo("S-0004", ["src/tally.ts"], "remove must drop the habit")).toBeUndefined()
  expect(unchangedRedo("S-0004", [], undefined)).toBeUndefined()
})

// @scenario S-0021
test("an implementation that drops another scenario's tagged code or tests fails, naming what it dropped", () => {
  const tag = (id: string, file = "test/t.test.ts") => ({ id, file, line: 1, text: "" })
  const before = [tag("S-0001"), tag("S-0004"), tag("S-0006"), tag("S-0006", "src/a.ts")]
  expect(lostTags("S-0004", before, [tag("S-0001"), tag("S-0004"), tag("S-0004"), tag("S-0006", "src/a.ts")])).toEqual(["S-0006"])
  // Its own tags may move or go; another scenario's tags all kept is fine.
  expect(lostTags("S-0004", before, [tag("S-0001"), tag("S-0006"), tag("S-0006", "src/a.ts")])).toEqual([])
})
