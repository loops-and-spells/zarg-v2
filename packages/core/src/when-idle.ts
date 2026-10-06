import { Effect } from "effect"

/**
 * Work that must not run while zarg is in a conversation (it would draft over what zarg is still writing): run now
 * when zarg is idle; otherwise once, as soon as it is (wakes meanwhile add nothing).
 */
// @scenario S-0103
export const whenIdle = (status: () => "idle" | "running" | "waiting", work: Effect.Effect<void>, everyMs = 2_000) => {
  let pending = false
  const later = Effect.gen(function* () {
    while (status() !== "idle") yield* Effect.sleep(`${everyMs} millis`)
    pending = false
    yield* work
  })
  return Effect.suspend(() => {
    if (status() === "idle") return work
    if (pending) return Effect.void
    pending = true
    return Effect.asVoid(Effect.forkDetach(later))
  })
}
