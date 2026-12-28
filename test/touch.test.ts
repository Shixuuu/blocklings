// Fingers on a phone working a bot's computer: what each movement does to its mouse, and what its keyboard types.

import assert from "node:assert/strict";
import { test } from "node:test";
import { Fingers, type Later, trackpad } from "../touch.ts";
import { FILLER, typed } from "../typing.ts";
import { grown, settle, showing, whole } from "../zoom.ts";

/** A trackpad under a clock that only the test moves. */
function pad() {
	const did: string[] = [];
	let now = 0;
	let waits: { readonly at: number; readonly work: () => void }[] = [];
	const later: Later = (work, ms) => {
		const one = { at: now + ms, work };
		waits.push(one);
		return () => {
			waits = waits.filter((other) => other !== one);
		};
	};
	const mouse = {
		moveBy: (dx: number, dy: number) => void did.push(`move ${Math.sign(dx)} ${Math.sign(dy)}`),
		press: (button: number) => void did.push(`down ${button}`),
		release: (button: number) => void did.push(`up ${button}`),
	};
	const fingers = new Fingers(trackpad(mouse, later), later);
	const wait = (ms: number) => {
		now += ms;
		const due = waits.filter(({ at }) => at <= now);
		waits = waits.filter(({ at }) => at > now);
		for (const { work } of due) work();
	};
	return {
		wait,
		down: (id: number, x: number, y: number) => fingers.down(id, x, y, now),
		move: (id: number, x: number, y: number) => fingers.move(id, x, y, now),
		up: (id: number) => fingers.up(id, now),
		cancel: () => fingers.cancel(),
		did: () => did.splice(0),
	};
}

test("a slide moves the mouse and clicks nothing, and a finger that trembles moves nothing", () => {
	const { down, move, up, wait, did } = pad();
	down(1, 100, 100);
	move(1, 102, 101);
	assert.deepEqual(did(), []);
	wait(20);
	move(1, 120, 100);
	wait(20);
	move(1, 120, 130);
	up(1);
	wait(1000);
	assert.deepEqual(did(), ["move 1 -1", "move 0 1"]);
});

test("a tap clicks once, two taps click twice", () => {
	const { down, up, wait, did } = pad();
	down(1, 50, 50);
	wait(60);
	up(1);
	wait(400);
	assert.deepEqual(did(), ["down 1", "up 1"]);
	for (const id of [2, 3]) {
		down(id, 50, 50);
		wait(60);
		up(id);
		wait(80);
	}
	wait(400);
	assert.deepEqual(did(), ["down 1", "up 1", "down 1", "up 1"]);
});

test("a tap and a slide drags until the finger leaves", () => {
	const { down, move, up, wait, did } = pad();
	down(1, 50, 50);
	wait(50);
	up(1);
	wait(80);
	down(2, 50, 50);
	wait(500);
	move(2, 80, 50);
	assert.deepEqual(did(), ["down 1", "move 1 0"]);
	up(2);
	assert.deepEqual(did(), ["up 1"]);
});

test("a finger the system takes away lets the button go", () => {
	const { down, up, wait, cancel, did } = pad();
	down(1, 50, 50);
	up(1);
	wait(50);
	down(2, 50, 50);
	cancel();
	wait(1000);
	assert.deepEqual(did(), ["down 1", "up 1"]);
});

test("two fingers tap for a right click, and slide to scroll the way they go", () => {
	const { down, move, up, wait, did } = pad();
	down(1, 50, 50);
	down(2, 90, 50);
	wait(60);
	up(1);
	up(2);
	assert.deepEqual(did(), ["down 4", "up 4"]);
	down(3, 50, 100);
	down(4, 90, 100);
	for (let y = 100; y >= 60; y -= 10) {
		move(3, 50, y);
		move(4, 90, y);
	}
	// The one left behind doesn't move the mouse.
	up(3);
	move(4, 200, 60);
	up(4);
	const scrolled = did();
	assert.ok(scrolled.length >= 2);
	assert.ok(scrolled.every((one) => one === "down 16" || one === "up 16"));
});

const SCREEN = { width: 1280, height: 800 };
const ROOM = { width: 390, height: 400 };

test("the screen is whole and centred at first, and never leaves a gap when it is larger", () => {
	const all = whole(SCREEN, ROOM);
	assert.equal(all.x, 0);
	assert.equal(Math.round(all.y), Math.round((400 - 800 * (390 / 1280)) / 2));
	assert.deepEqual(settle({ x: 500, y: 90, scale: 1 }, SCREEN, ROOM), { x: 0, y: 0, scale: 1 });
	assert.deepEqual(settle({ x: -5000, y: -5000, scale: 1 }, SCREEN, ROOM), { x: 390 - 1280, y: -400, scale: 1 });
	assert.equal(settle({ x: 0, y: 0, scale: 0.01 }, SCREEN, ROOM).scale, all.scale);
});

test("zooming keeps what is under the fingers there, and the mouse stays in sight", () => {
	const before = settle({ x: -400, y: -200, scale: 0.8 }, SCREEN, ROOM);
	const at = { x: 200, y: 150 };
	const after = grown(before, 1.5, at, SCREEN, ROOM);
	assert.ok(Math.abs((at.x - before.x) / before.scale - (at.x - after.x) / after.scale) < 1e-6);
	assert.ok(Math.abs((at.y - before.y) / before.scale - (at.y - after.y) / after.scale) < 1e-6);
	for (const mouse of [
		{ x: 0, y: 0 },
		{ x: 1279, y: 799 },
		{ x: 900, y: 100 },
	]) {
		const seen = showing(before, mouse, SCREEN, ROOM);
		const [x, y] = [seen.x + mouse.x * seen.scale, seen.y + mouse.y * seen.scale];
		assert.ok(x >= 0 && x <= ROOM.width && y >= 0 && y <= ROOM.height);
	}
	assert.deepEqual(showing(before, { x: 750, y: 500 }, SCREEN, ROOM), before);
});

test("what a phone's keyboard changes in its field is what gets typed", () => {
	assert.deepEqual(typed(FILLER, `${FILLER}h`), { deletes: 0, text: "h" });
	assert.deepEqual(typed(`${FILLER}teh`, `${FILLER}the `), { deletes: 2, text: "he " });
	assert.deepEqual(typed(FILLER, FILLER.slice(1)), { deletes: 1, text: "" });
	assert.deepEqual(typed(`${FILLER}hi `, `${FILLER}hi. `), { deletes: 1, text: ". " });
	// The caret was moved back into the filler: what is behind it isn't typed again.
	assert.deepEqual(typed("____", "__a__", 3), { deletes: 0, text: "a" });
	assert.deepEqual(typed(`${FILLER}ok`, `${FILLER}ok👍\n`), { deletes: 0, text: "👍\n" });
});
