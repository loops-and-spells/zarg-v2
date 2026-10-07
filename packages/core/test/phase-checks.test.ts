import { expect, test } from "bun:test"
import { blockedByBudget, filesOfPlan, lostTags, planMiss, planProblem, strayTags, unchangedRedo, untagged } from "../src/phases"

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

// @scenario S-0021
test("the files a plan names (its Files section) are what the implementer gets to start from", () => {
  const plan = "## Approach\nx\n## Files\n- packages/core/src/a.ts — add the filter\n- `packages/core/test/a.test.ts` — its test\n- README.md: one line\n## Tests\n- t — u\n## Depends on\nnone"
  expect(filesOfPlan(plan)).toEqual(["packages/core/src/a.ts", "packages/core/test/a.test.ts", "README.md"])
})

// @scenario S-0021
test("a scenario built with no code tagged to it fails: the tag shows what does it (existing code that already does it gets tagged)", () => {
  const tag = (id: string) => ({ id, file: "src/a.ts", line: 1, text: "" })
  expect(untagged("S-0004", [tag("S-0001")])).toMatchObject({ ok: false, kind: "blocked-scenario", title: "S-0004 was built with no code tagged to it" })
  expect(untagged("S-0004", [tag("S-0004")])).toBeUndefined()
})

// @scenario S-0024
test("a phase that blocks only because its turns ran out is a pass error to retry, not a scenario that cannot be built", () => {
  expect(blockedByBudget("implement", "S-0005", "budget exhausted before any edit; no files changed. Not a scenario contradiction")).toMatchObject({ ok: false, kind: "pass-error", title: "S-0005: the implement ran out of turns" })
  expect(blockedByBudget("plan", "S-0002", "Turn budget exhausted after reconnaissance")).toMatchObject({ kind: "pass-error" })
  expect(blockedByBudget("implement", "S-0005", "Tagging did not complete: my last cells were malformed and the budget expired")).toMatchObject({ kind: "pass-error" })
  expect(blockedByBudget("implement", "S-0002", "S-0002 contradicts S-0001: a chore cannot leave every list")).toBeUndefined()
})

// @scenario S-0021
test("an implementation that tags code with something other than a scenario (a state's id) fails, naming it", () => {
  const tag = (id: string, line = 1) => ({ id, file: "src/a.ts", line, text: "" })
  expect(strayTags([tag("S-0001")], [tag("S-0001"), tag("ST-0004", 2), tag("S-0004", 3)])).toEqual(["ST-0004"])
  expect(strayTags([], [tag("S-0004")])).toEqual([])
})

// @scenario S-0057
test("a plan with no plan in it is the planner's miss, a pass error to retry, never 'cannot be planned'", () => {
  const o = planMiss("S-0002", "the plan has no ## Approach, ## Files, ## Tests, ## Depends on")
  expect(o.kind).toBe("pass-error")
  expect(o.title).toBe("S-0002: the planner answered with no plan")
  expect(o.detail).toContain("## Approach")
})
