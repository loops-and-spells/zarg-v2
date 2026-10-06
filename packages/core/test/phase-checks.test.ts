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
test("an implementation that drops all of another scenario's tagged code and tests fails, naming it", () => {
  const tag = (id: string, file = "test/t.test.ts") => ({ id, file, line: 1, text: "" })
  const before = [tag("S-0001"), tag("S-0004"), tag("S-0006"), tag("S-0006", "src/a.ts")]
  // S-0006 and S-0001 gone entirely: a rewrite dropped them.
  expect(lostTags("S-0004", before, [tag("S-0004"), tag("S-0004")])).toEqual(["S-0001", "S-0006"])
  // A tag moved off another scenario that keeps others (a test wrongly tagged, now its own): fine.
  expect(lostTags("S-0004", before, [tag("S-0001"), tag("S-0004"), tag("S-0004"), tag("S-0006", "src/a.ts")])).toEqual([])
  // Its own tags may move or go.
  expect(lostTags("S-0004", before, [tag("S-0001"), tag("S-0006"), tag("S-0006", "src/a.ts")])).toEqual([])
})
