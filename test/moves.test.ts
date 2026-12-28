// Which movement each change gets.
import assert from "node:assert/strict";
import { it } from "node:test";
import { isScreen, popupEntrance, screenEntrance } from "../motion/moves.ts";

const DESK = { width: 1500, height: 1000 };
const PHONE = { width: 400, height: 860 };

it("takes a screen from the way the person went, and back the other way", () => {
	const whole = { left: 0, top: 48, width: 400, height: 800 };
	assert.ok(screenEntrance(whole, PHONE, "forward").x > 0);
	assert.ok(screenEntrance(whole, PHONE, "back").x < 0);
	assert.deepEqual(
		screenEntrance(whole, PHONE, "none"),
		{ x: 0, y: 0, scale: 1, time: "fade" },
		"content that came in",
	);
});

it("takes a pane from the edge it stands at, whichever way the person went", () => {
	assert.ok(screenEntrance({ left: 1000, top: 40, width: 500, height: 900 }, DESK, "back").x > 0);
	assert.ok(screenEntrance({ left: 0, top: 40, width: 300, height: 900 }, DESK, "forward").x < 0);
	assert.ok(screenEntrance({ left: 300, top: 40, width: 600, height: 900 }, DESK, "forward").x > 0);
});

it("takes a menu from its button, a sheet from the foot, a drawer from its side", () => {
	assert.ok(popupEntrance({ left: 10, top: 40, width: 200, height: 100 }, DESK, "bottom").y < 0);
	assert.ok(popupEntrance({ left: 10, top: 400, width: 200, height: 100 }, DESK, "top").y > 0);
	assert.equal(popupEntrance({ left: 0, top: 560, width: 400, height: 300 }, PHONE, "none").y, 300);
	assert.equal(popupEntrance({ left: 0, top: 8, width: 310, height: 834 }, PHONE, "none").x, -310);
	assert.equal(popupEntrance({ left: 90, top: 0, width: 310, height: 860 }, PHONE, "none").x, 310);
	assert.equal(popupEntrance({ left: 500, top: 300, width: 500, height: 300 }, DESK, "none").scale, 0.97);
});

it("moves no row or control as if it were a screen", () => {
	assert.equal(isScreen({ left: 0, top: 0, width: 1500, height: 40 }), false);
	assert.equal(isScreen({ left: 0, top: 0, width: 60, height: 600 }), false);
});
