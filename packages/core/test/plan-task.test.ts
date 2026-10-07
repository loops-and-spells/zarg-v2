import { expect, test } from "bun:test"
import { implementPresetOf, implementTaskOf, planTask } from "../src/phases"

// @scenario S-0122
test("a scenario built again for a code plan: its plan task carries the finding to follow", () => {
  const task = planTask("S-0002", "S-0002 Parent removes a chore", "", ["src/chores.ts"], "remove keeps the chore: it must go from every list")
  expect(task).toContain("This scenario is built again, following this finding")
  expect(task).toContain("remove keeps the chore: it must go from every list")
  expect(planTask("S-0002", "S-0002 Parent removes a chore", "", [])).not.toContain("built again, following this finding")
})

// @scenario S-0057
test("the plan task says the scenario is the requirement: code, tests and docs that disagree are what changes, never a reason to block", () => {
  const task = planTask("S-0003", "S-0003 A note keeper finds every note by a word", "", ["src/notes.ts"])
  expect(task).toContain("what to change")
  expect(task).toContain("only when it contradicts another scenario")
})

// @scenario S-0056
test("a large project's plan task maps its folders (and says to search with Fs.grep) instead of listing 80 files", () => {
  const files = Array.from({ length: 300 }, (_, i) => `packages/p${i % 3}/src/f${i}.ts`)
  const task = planTask("S-0001", "S-0001 x", "", files)
  expect(task).toContain("packages/p0/ (100)")
  expect(task).not.toContain("f42.ts")
  expect(task).toContain("Fs.grep")
})

// @scenario S-0021
test("a scenario the code already does: the plan says 'Already done', and the implement task is to tag that code and its test", () => {
  expect(planTask("S-0001", "S-0001 x", "", ["src/a.ts"])).toContain("Already done:")
  const plan = "## Approach\nAlready done: SessionService.append records the message.\n## Files\n- packages/adapter-chat/src/SessionService.ts — tag append\n## Tests\n- appends a message — SessionService.test.ts\n## Depends on\nnone"
  const task = implementTaskOf("S-0001", "S-0001 x", plan)
  expect(task).toContain("already does scenario S-0001")
  expect(task).toContain("@scenario S-0001")
  expect(implementTaskOf("S-0001", "S-0001 x", "## Approach\nAdd a filter.\n## Files\n- a — b\n## Tests\n- t — u\n## Depends on\nnone")).not.toContain("already does scenario")
  // Tagging only: no verify loop (the pass verifies the merge) and a preset that cannot spawn research.
  expect(task).not.toContain("Verify.run")
  expect(implementPresetOf(plan)).toBe("tag-scenario")
  expect(implementPresetOf("## Approach\nAdd a filter.")).toBe("implement-scenario")
})
