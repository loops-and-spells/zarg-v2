// @scenario S-0123
import { expect, test } from "bun:test";
import { Effect } from "effect";
import { makeSessionGate } from "../src/session-gate";

const gate = () => {
	const announced: Array<{ paused: boolean; reason?: string }> = [];
	const ran: Array<string> = [];
	const g = makeSessionGate({
		announce: (s) => Effect.sync(() => void announced.push(s)),
	});
	const task = (name: string) => Effect.sync(() => void ran.push(name));
	return { g, announced, ran, task };
};

test("starts paused: held effects queue, resume warms then flushes in FIFO order", async () => {
	const { g, announced, ran, task } = gate();
	expect(g.paused()).toBe(true);
	await Effect.runPromise(g.hold(task("a")));
	await Effect.runPromise(g.hold(task("b")));
	expect(ran).toEqual([]);
	const ok = await Effect.runPromise(g.resume(task("warm")));
	expect(ok).toBe(true);
	// warm runs before the flush (its "warm" lands first), then strict FIFO: nothing reordered, nothing dropped
	expect(ran).toEqual(["warm", "a", "b"]);
	expect(g.paused()).toBe(false);
	expect(announced).toEqual([{ paused: false }]);
});

test("a warm failure keeps the core paused with the queue intact; a later resume flushes it", async () => {
	const { g, announced, ran, task } = gate();
	await Effect.runPromise(g.hold(task("a")));
	const ok = await Effect.runPromise(
		g.resume(Effect.fail(new Error("out of memory"))),
	);
	expect(ok).toBe(false);
	expect(g.paused()).toBe(true);
	expect(ran).toEqual([]);
	expect(announced.at(-1)).toMatchObject({
		paused: true,
		reason: "out of memory",
	});
	await Effect.runPromise(g.resume(Effect.void));
	expect(ran).toEqual(["a"]);
	expect(g.paused()).toBe(false);
});

test("resume is idempotent, and hold after resume runs at once", async () => {
	const { g, ran, task } = gate();
	await Effect.runPromise(g.resume(Effect.void));
	expect(await Effect.runPromise(g.resume(Effect.void))).toBe(true);
	await Effect.runPromise(g.hold(task("late")));
	expect(ran).toEqual(["late"]);
});
