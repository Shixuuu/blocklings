import assert from "node:assert/strict";
import { it } from "node:test";
import { GOALS, WAKE } from "../model.ts";
import { addRun, type RunItem, runKind, STREAK_KEPT } from "../run-lines.ts";

const now = new Date(2026, 11, 31, 16, 50).getTime();
const cron = (cron: string) => ({ kind: "cron", cron }) as const;
const kind = (title: string, trigger: Parameters<typeof runKind>[2], id = "r") => runKind(id, title, trigger, now);

it("tells an automation, a heartbeat and a hook apart", () => {
	assert.equal(kind("Morning brief", cron("0 8 * * *")), "cron");
	assert.equal(kind("Weekly review", cron("0 18 * * 0")), "cron");
	assert.equal(kind("Heartbeat", cron("0 8 * * *")), "heartbeat");
	assert.equal(kind("Look at the disk", cron("*/15 * * * *")), "heartbeat");
	assert.equal(kind("Office watch", cron("*/30 9-17 * * *")), "heartbeat");
	assert.equal(kind("Health check", { kind: "webhook", token: "t" }), "hook");
	assert.equal(kind("Mail", { kind: "app", app: "a", watch: "mail", every: 5 }), "hook");
	assert.equal(kind("After Tess", { kind: "bot", bot: "b" }), "hook");
	assert.equal(kind("Notifications", undefined, WAKE), "hook");
	assert.equal(kind("Goals", undefined, GOALS), "heartbeat");
	assert.equal(kind("Gone", undefined), undefined);
});

it("counts a streak and keeps its newest runs", () => {
	const run = (id: number): RunItem => ({ id: `${id}`, kind: "cron", title: "t", at: id, failed: false, said: "" });
	let streak = addRun(undefined, run(1));
	assert.equal(streak.count, 1);
	for (let id = 2; id <= STREAK_KEPT + 2; id++) streak = addRun(streak, run(id));
	assert.equal(streak.count, STREAK_KEPT + 2);
	assert.equal(streak.runs.length, STREAK_KEPT);
	assert.equal(streak.runs[0]!.id, "3");
});
