import { expect, test } from "bun:test"
import { planTask } from "../src/phases"

// @scenario S-0122
test("a scenario built again for a code plan: its plan task carries the finding to follow", () => {
  const task = planTask("S-0002", "S-0002 Parent removes a chore", "", ["src/chores.ts"], "remove keeps the chore: it must go from every list")
  expect(task).toContain("The code does not do what this scenario says yet")
  expect(task).toContain("remove keeps the chore: it must go from every list")
  expect(planTask("S-0002", "S-0002 Parent removes a chore", "", [])).not.toContain("does not do what this scenario says")
})

// @scenario S-0057
test("the plan task says the scenario is the requirement: code, tests and docs that disagree are what changes, never a reason to block", () => {
  const task = planTask("S-0003", "S-0003 A note keeper finds every note by a word", "", ["src/notes.ts"])
  expect(task).toContain("what to change")
  expect(task).toContain("only when it contradicts another scenario")
})
