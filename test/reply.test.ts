import assert from "node:assert/strict";
import { test } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { quoteOfTask } from "../reply.ts";

test("a task is quoted with what was done last, as one piece in Pi's composer", () => {
	const task = {
		id: "t1",
		title: "Sort the photos",
		did: "Which album first?",
		didAt: 5 as EpochMs,
		ask: "sort my photos",
	};
	const quote = quoteOfTask(task);
	assert.ok(quote.kind === "answer");
	assert.equal(quote.key, "task:t1:5");
	assert.equal(quote.markdown, "Sort the photos\n\nWhich album first?\n\nFrom the Tasks board");
	for (const one of [task, { ...task, did: "" }, { ...task, did: "", ask: "" }]) {
		const { markdown } = quoteOfTask(one);
		assert.ok(markdown.trim().split("\n").length > 3, "Pi writes three lines into the text itself");
	}
	assert.match(quoteOfTask({ ...task, did: " " }).markdown, /You asked: sort my photos/);
});
