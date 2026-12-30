// The words routines are told in, how a changed text is marked, and how the blocks settle on the start page.

import assert from "node:assert/strict";
import { test } from "node:test";
import { SHAPES, settle, WELL_COLUMNS } from "../block-shapes.ts";
import { changesOf } from "../changes.ts";
import type { Piece, Routine } from "../model.ts";
import { byDue, clockOf, cronWords, minutesOf, momentWords, standingWords } from "../words.ts";

test("common schedules read as words, others as they are written", () => {
	const words = {
		"0 8 * * *": "Every day at 08:00",
		"30 9 * * 1-5": "Every weekday at 09:30",
		"0 18 * * 5": "Every Friday at 18:00",
		"*/15 * * * *": "Every 15 minutes",
		"0 * * * *": "Every hour at :00",
		"0 9 1 * *": "On day 1 of every month at 09:00",
		"7 3 5 2 *": "Cron: 7 3 5 2 *",
	};
	for (const [cron, told] of Object.entries(words)) assert.equal(cronWords(cron), told);
});

test("a clock's time goes to minutes and back", () => {
	assert.equal(clockOf(22 * 60 + 5), "22:05");
	assert.equal(minutesOf("22:05"), 1325);
	assert.equal(minutesOf("25:00"), undefined);
});

test("a near moment is told by its day", () => {
	const noon = new Date(2026, 4, 10, 12).getTime();
	assert.match(momentWords(new Date(2026, 4, 10, 23, 30).getTime(), noon), /^today /);
	assert.match(momentWords(new Date(2026, 4, 11, 0, 5).getTime(), noon), /^tomorrow /);
	assert.match(momentWords(new Date(2026, 4, 9, 23, 59).getTime(), noon), /^yesterday /);
});

test("a routine says when it is due and how it went", () => {
	const noon = new Date(2026, 4, 10, 12).getTime();
	const at = (hour: number) => new Date(2026, 4, 10, hour).getTime() as never;
	const cron = {
		on: true,
		nextAt: at(18),
		lastAt: at(8),
		failures: 0,
		trigger: { kind: "cron", cron: "0 8 * * *" },
	} as const;
	assert.match(standingWords(cron, noon), /^next today \S.* · last ran today [^·]+$/);
	assert.match(standingWords({ ...cron, on: false, failures: 1 }, noon), /^last ran today [^·]+ · failed$/);
	assert.match(standingWords({ ...cron, failures: 3 }, noon), / · failed 3 times in a row$/);
	const once = { ...cron, lastAt: null, trigger: { kind: "once", at: at(18) } } as const;
	assert.equal(standingWords(once, noon), "not run yet");
});

test("routines of all bots stand by when they are due, those off last", () => {
	const routine = (id: string, on: boolean, nextAt: number | null, createdAt = 0) =>
		({ id, on, nextAt, createdAt }) as Routine;
	const rows = [
		routine("done", false, null, 1),
		routine("webhook", true, null),
		routine("late", true, 20),
		routine("off", false, 5, 2),
		routine("soon", true, 10),
	];
	assert.deepEqual(
		rows.toSorted(byDue).map(({ id }) => id),
		["soon", "late", "webhook", "off", "done"],
	);
});

test("settled blocks never overlap, stay in the well, and rest on something", () => {
	const pieces = [..."IOTSZJLIOTSZJLTTSZ"] as Piece[];
	const taken = new Set<string>();
	settle(pieces).forEach(({ column, height }, index) => {
		const { cells, rows } = SHAPES[pieces[index]!];
		const own = cells.map(([x, y]) => [column + x, height + (rows - 1 - y)] as const);
		for (const [x, y] of own) {
			assert.ok(x >= 0 && x < WELL_COLUMNS && y >= 0, `piece ${index} is in the well`);
			assert.ok(!taken.has(`${x},${y}`), `piece ${index} overlaps at ${x},${y}`);
		}
		assert.ok(
			own.some(([x, y]) => y === 0 || taken.has(`${x},${y - 1}`)),
			`piece ${index} floats`,
		);
		for (const [x, y] of own) taken.add(`${x},${y}`);
	});
	assert.equal(taken.size, pieces.length * 4);
});

test("a changed text keeps its common lines and marks the rest", () => {
	const lines = changesOf("# Tess\nPlans trips.\nIs brief.", "# Tess\nPlans trips by train.\nIs brief.\nAsks first.");
	assert.deepEqual(
		lines.map(({ kind, text }) => `${kind}: ${text}`),
		["same: # Tess", "gone: Plans trips.", "new: Plans trips by train.", "same: Is brief.", "new: Asks first."],
	);
});
