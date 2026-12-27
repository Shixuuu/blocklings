// What a watching page can and can't do to a bot's screen.

import assert from "node:assert/strict";
import { test } from "node:test";
import { ScreenGate } from "../screen-gate.ts";

const OPENING = Buffer.concat([Buffer.from("RFB 003.008\n"), Buffer.from([1, 1])]);
const KEY = Buffer.from([4, 1, 0, 0, 0, 0, 0, 97]);
const POINTER = Buffer.from([5, 1, 0, 10, 0, 10]);
const PASTE = Buffer.from([6, 0, 0, 0, 0, 0, 0, 2, 104, 105]);
const ASK = Buffer.from([3, 1, 0, 0, 0, 0, 5, 0, 3, 32]);

test("a watcher sees the screen but its keys, clicks and pastes go nowhere", () => {
	const gate = new ScreenGate(() => false);
	assert.deepEqual(gate.pass(OPENING), OPENING);
	assert.deepEqual(gate.pass(Buffer.concat([KEY, ASK, POINTER, PASTE, ASK])), Buffer.concat([ASK, ASK]));
});

test("a person who took over reaches the screen, and stops reaching it once they hand back", () => {
	let held = true;
	const gate = new ScreenGate(() => held);
	gate.pass(OPENING);
	assert.deepEqual(gate.pass(Buffer.concat([KEY, POINTER, PASTE])), Buffer.concat([KEY, POINTER, PASTE]));
	held = false;
	assert.deepEqual(gate.pass(KEY), Buffer.alloc(0));
});

test("input split over many packets is still held back", () => {
	const gate = new ScreenGate(() => false);
	const passed = [...Buffer.concat([OPENING, PASTE, KEY, ASK])].map((byte) => gate.pass(Buffer.from([byte])));
	assert.deepEqual(Buffer.concat(passed.map((part) => part ?? Buffer.from("ended"))), Buffer.concat([OPENING, ASK]));
});

test("what isn't a screen's client is ended", () => {
	const gate = new ScreenGate(() => true);
	gate.pass(OPENING);
	assert.equal(gate.pass(Buffer.from([99])), undefined);
	const long = new ScreenGate(() => true);
	long.pass(OPENING);
	assert.equal(long.pass(Buffer.from([6, 0, 0, 0, 255, 0, 0, 0])), undefined);
});
