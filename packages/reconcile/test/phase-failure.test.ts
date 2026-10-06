import { expect, test } from "bun:test"
import { phaseFailure } from "../src/pass"

// @scenario S-0055
test("a phase that ran out of turns says so in words (the scenario is fine; Retry builds it again); other errors keep their cause", () => {
  expect(phaseFailure("implement", "S-0003", "Cause([Fail(RlmError: implement-scenario did not finish within its budget (25 turns))])")).toEqual({
    ok: false,
    kind: "pass-error",
    title: "S-0003: the implement ran out of turns",
    detail: "Nothing is wrong with the scenario: the implement used its 25 turns before it finished. Retry builds it again.",
  })
  expect(phaseFailure("plan", "S-0002", "RlmError: plan did not finish within its budget (2000000 tokens)")).toMatchObject({ title: "S-0002: the plan ran out of tokens", detail: "Nothing is wrong with the scenario: the plan used its 2000000 tokens before it finished. Retry builds it again." })
  expect(phaseFailure("plan", "S-0001", "Cause([Die(boom)])")).toEqual({ ok: false, kind: "pass-error", title: "plan failed for S-0001", detail: "Cause([Die(boom)])" })
})
