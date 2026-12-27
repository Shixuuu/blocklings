// When routines are due, in local time.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isQuiet, nextCron, parseCron } from "../schedule.ts";

const next = (cron: string, ...from: [number, number, number, number, number]) => {
	const at = nextCron(parseCron(cron), new Date(...from).getTime());
	return at === undefined ? undefined : new Date(at).toString().slice(0, 21);
};

describe("a schedule", () => {
	it("names the next minute that fits, never the one it is", () => {
		assert.equal(next("0 8 * * *", 2026, 4, 4, 8, 0), "Tue May 05 2026 08:00");
		assert.equal(next("*/15 * * * *", 2026, 4, 4, 8, 1), "Mon May 04 2026 08:15");
	});
	it("knows weekdays, with Sunday as 0 and 7", () => {
		assert.equal(next("30 9 * * 1-5", 2026, 4, 8, 10, 0), "Mon May 11 2026 09:30");
		assert.equal(next("0 0 * * 7", 2026, 4, 4, 0, 0), "Sun May 10 2026 00:00");
	});
	it("takes either a day or a weekday when both are given", () => {
		assert.equal(next("0 0 13 * 5", 2026, 4, 4, 0, 0), "Fri May 08 2026 00:00");
	});
	it("crosses years, and gives up on a day that never comes", () => {
		assert.equal(next("0 0 29 2 *", 2026, 4, 4, 0, 0), "Tue Feb 29 2028 00:00");
		assert.equal(next("0 0 30 2 *", 2026, 4, 4, 0, 0), undefined);
	});
	it("says what is wrong with one it can't read", () => {
		assert.throws(() => parseCron("0 25 * * *"), /"25" isn't a valid hour: use 0-23/);
		assert.throws(() => parseCron("daily"), /has five fields/);
	});
});

describe("quiet hours", () => {
	const at = (hour: number) => new Date(2026, 4, 4, hour, 30);
	it("run over midnight, and equal ends mean none", () => {
		assert.equal(isQuiet(at(23), 22 * 60, 8 * 60), true);
		assert.equal(isQuiet(at(7), 22 * 60, 8 * 60), true);
		assert.equal(isQuiet(at(12), 22 * 60, 8 * 60), false);
		assert.equal(isQuiet(at(12), 0, 0), false);
	});
});
