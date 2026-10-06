import { expect, test } from "bun:test"
import { Effect } from "effect"
import { whenIdle } from "../src/when-idle"

// @scenario S-0103
test("work deferred while zarg is busy runs once when it goes idle; wakes meanwhile do not pile up", async () => {
  let status: "idle" | "running" | "waiting" = "running"
  let runs = 0
  const tick = whenIdle(() => status, Effect.sync(() => void runs++), 20)
  await Effect.runPromise(tick)
  await Effect.runPromise(tick)
  await Bun.sleep(60)
  expect(runs).toBe(0)
  status = "waiting"
  await Bun.sleep(60)
  expect(runs).toBe(0)
  status = "idle"
  await Bun.sleep(80)
  expect(runs).toBe(1)
  await Effect.runPromise(tick)
  expect(runs).toBe(2)
})
