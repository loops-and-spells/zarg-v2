// @scenario S-0123
import { Effect } from "effect";

/**
 * The session gate: a core starts paused — nothing that can reach a model runs until /resume.
 * While paused, `hold` queues an effect (FIFO). `resume` warms the driver's model first; on success it
 * flips to resumed and flushes the queue strictly in enqueue order (a reconcile wake can never pass the
 * startup `main.wake`). A warm failure keeps the core paused with the queue untouched, the reason announced.
 */
export const makeSessionGate = (o: {
	readonly announce: (s: {
		readonly paused: boolean;
		readonly reason?: string;
	}) => Effect.Effect<void>;
}) => {
	let paused = true;
	let reason: string | undefined;
	const held: Array<Effect.Effect<void>> = [];
	return {
		paused: () => paused,
		reason: () => reason,
		hold: (e: Effect.Effect<void>): Effect.Effect<void> =>
			Effect.suspend(() => {
				if (!paused) return e;
				held.push(e);
				return Effect.void;
			}),
		resume: (warm: Effect.Effect<void, unknown>): Effect.Effect<boolean> =>
			Effect.gen(function* () {
				if (!paused) return true;
				const r = yield* Effect.result(warm);
				if (r._tag === "Failure") {
					reason = String(
						(r.failure as { message?: unknown })?.message ?? r.failure,
					).split("\n")[0]!;
					yield* o.announce({ paused: true, reason });
					return false;
				}
				paused = false;
				yield* o.announce({ paused: false });
				for (const e of held.splice(0)) yield* Effect.ignore(e);
				return true;
			}),
	};
};
