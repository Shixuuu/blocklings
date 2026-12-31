// The shapes of what is stored. Pi Roam opens no table whose version is another than it wrote, and everything that reads
// it stops with it. A new server has no such table, so only this list notices. Changed a stored shape? Keep the one before
// (`model-before.ts`), evolve the table, and add the new version here. A line that is here never changes.
import assert from "node:assert/strict";
import { it } from "node:test";
import { GoalRows, TaskRows } from "../tasks/book.ts";

type Version = {
	readonly name: string;
	readonly version: number;
	readonly fingerprint: string;
	readonly evolution?: { readonly previous: Version };
};
const historyOf = (table: Version): string[] => [
	...(table.evolution === undefined ? [] : historyOf(table.evolution.previous)),
	`${table.name} ${table.version} ${table.fingerprint}`,
];

it("are the ones that were written, up to the newest", () => {
	assert.deepEqual(
		[TaskRows, GoalRows].flatMap((table) => historyOf(table as unknown as Version)),
		[
			"shixu.blocklings.tasks 1 95c03125aa4bd66a",
			"shixu.blocklings.tasks 2 1031bf9387202108",
			"shixu.blocklings.tasks 3 41f7b5507afc7ff7",
			"shixu.blocklings.goals 1 a1f2e6cf4c568cc8",
		],
	);
});
