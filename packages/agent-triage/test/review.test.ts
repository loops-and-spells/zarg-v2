import { expect, test } from "bun:test"
import { Deferred, Effect, Fiber } from "effect"
import { makeRefinementWorker } from "../src/review"
// @scenario S-0136
test("a refinement uses only its finding/comment, returns its original version and records model failure", async () => {
  const returned: unknown[] = []
  const prompts: string[] = []
  const w = makeRefinementWorker(
    {
      work: () =>
        Effect.succeed([
          { id: "F-1", version: "v1", ref: "gherkin/scenario:S-1", note: "Original", comment: "Clarify denial." },
          { id: "F-2", version: "v2", ref: "gherkin/scenario:S-2", note: "Second", comment: "Separate case." },
        ]),
      complete: (messages) =>
        Effect.sync(() => {
          prompts.push(messages[1]!.content)
          return { text: prompts.length === 1 ? '{"note":"The denial path is explicit."}' : "not JSON" }
        }),
      revised: (r) =>
        Effect.sync(() => {
          returned.push(r)
        }),
      status: () => Effect.void,
      enabled: () => true,
    },
    1,
  )
  await Effect.runPromise(w.tick)
  expect(prompts[0]).toContain("Clarify denial.")
  expect(prompts[0]).not.toContain("Second")
  expect(returned[0]).toEqual({ id: "F-1", version: "v1", note: "The denial path is explicit." })
  expect(returned[1]).toMatchObject({ id: "F-2", version: "v2", error: expect.any(String) })
})
test("overlapping ticks do not dispatch the same refinement twice; paused workers do not call a model", async () => {
  const gate = await Effect.runPromise(Deferred.make<void>())
  let calls = 0
  let enabled = true
  const w = makeRefinementWorker(
    {
      work: () => Effect.succeed([{ id: "F", version: "v", ref: "ref", note: "n", comment: "c" }]),
      complete: () =>
        Effect.andThen(
          Effect.sync(() => calls++),
          Effect.as(Deferred.await(gate), { text: '{"note":"Revised."}' }),
        ),
      revised: () => Effect.void,
      status: () => Effect.void,
      enabled: () => enabled,
    },
    1,
  )
  const a = Effect.runFork(w.tick)
  await Bun.sleep(5)
  await Effect.runPromise(w.tick)
  expect(calls).toBe(1)
  await Effect.runPromise(Deferred.succeed(gate, undefined))
  await Effect.runPromise(Fiber.join(a))
  enabled = false
  await Effect.runPromise(w.tick)
  expect(calls).toBe(1)
})
