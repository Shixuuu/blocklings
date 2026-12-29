// A finger on a row: pushed aside, scrolled past or tapped.
import assert from "node:assert/strict";
import { it } from "node:test";
import { Swipe } from "../swipe.ts";

/** Moves a finger from 100, 100 over a row 300 wide, a step each 16 ms; where the row lay, and whether it was done. */
function moved(steps: readonly (readonly [number, number])[], rest = 0) {
	const swipe = new Swipe(300, 100, 100);
	const lay = steps.map(([x, y], step) => swipe.move(100 + x, 100 + y, (step + 1) * 16));
	return { lay, done: swipe.done(steps.length * 16 + rest), pushed: swipe.pushed };
}
const slowly = (to: number) => Array.from({ length: 60 }, (_, step) => [(to * (step + 1)) / 60, 0] as const);

it("goes with the finger, either way, and is done once it is far enough", () => {
	const { lay, done } = moved(slowly(180));
	assert.ok(done && lay.at(-1)! > 160 && lay.at(-1)! < 180);
	assert.ok(moved(slowly(-180)).done);
	assert.ok(!moved(slowly(90)).done, "a short, slow one goes back");
});

it("is done by a fast push, not by one that rested or came back", () => {
	const fast = [10, 40, 80].map((x) => [x, 0] as const);
	assert.ok(moved(fast).done);
	assert.ok(!moved(fast, 400).done);
	assert.ok(!moved([...slowly(100), [90, 0], [70, 0], [60, 0]]).done);
});

it("leaves a scroll and a tap alone", () => {
	const scrolled = moved([
		[4, 20],
		[150, 60],
		[200, 60],
	]);
	assert.deepEqual([scrolled.lay, scrolled.done, scrolled.pushed], [[undefined, undefined, undefined], false, false]);
	assert.deepEqual([moved([[2, 1]]).pushed, moved([]).done], [false, false]);
});
