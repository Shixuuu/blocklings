// Where a phone is folded, and what a layout makes of it.

import assert from "node:assert/strict";
import { test } from "node:test";
import { type Box, foldOf, foldTold, layOf, tallest } from "../fold/fold.ts";

const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });
const open = { width: 740, height: 805 };

test("finds the crease between a window's two parts", () => {
	const halves = [box(0, 0, 370, 805), box(370, 0, 740, 805)];
	assert.deepEqual(foldOf(halves, false, open), { way: "book", start: 370, end: 370 });
	assert.deepEqual(foldOf([box(0, 0, 740, 395), box(0, 410, 740, 805)], false, open), {
		way: "table",
		start: 395,
		end: 410,
	});
	assert.equal(foldOf([box(0, 0, 740, 805)], false, open), undefined);
	assert.equal(foldOf([], false, open), undefined);
});

test("leaves a phone that lies open whole, but for a hinge", () => {
	assert.equal(foldOf([box(0, 0, 370, 805), box(370, 0, 740, 805)], true, open), undefined);
	assert.deepEqual(foldOf([box(0, 0, 360, 805), box(380, 0, 740, 805)], true, open), {
		way: "book",
		start: 360,
		end: 380,
	});
});

test("takes no crease that leaves a part too small", () => {
	assert.equal(foldTold({ way: "book", start: 100, end: 100 }, open), undefined);
	assert.equal(foldTold({ way: "table", start: 402, end: 402 }, { width: 740, height: 505 }), undefined);
	assert.deepEqual(foldTold({ way: "table", start: 402, end: 402 }, open), { way: "table", start: 402, end: 402 });
	for (const said of [undefined, null, 3, {}, { way: "x", start: 300, end: 300 }, { way: "book", start: "300" }])
		assert.equal(foldTold(said, open), undefined);
});

test("lays a bot's computer out for the screen it has", () => {
	const lays = [
		[{ width: 390, height: 844 }, "under"],
		[{ width: 844, height: 390 }, "beside"],
		[{ width: 466, height: 678 }, "under"],
		[{ width: 669, height: 951 }, "under"],
		[{ width: 951, height: 585 }, "beside"],
		[{ width: 740, height: 805 }, "under"],
		[{ width: 1061, height: 744 }, "beside"],
	] as const;
	for (const [size, lay] of lays) assert.equal(layOf(size, undefined), lay, `${size.width}x${size.height}`);
	assert.equal(layOf(open, { way: "table", start: 402, end: 402 }), "table");
	assert.equal(layOf({ width: 951, height: 669 }, { way: "book", start: 475, end: 475 }), "book");
	assert.equal(layOf(open, { way: "book", start: 370, end: 370 }), "under", "half of it is too small a picture");
});

test("keeps its shape while the keyboard is up", () => {
	assert.deepEqual(tallest(open, { width: 740, height: 505 }), open);
	assert.deepEqual(tallest(open, { width: 805, height: 740 }), { width: 805, height: 740 });
	assert.deepEqual(tallest(undefined, open), open);
});
