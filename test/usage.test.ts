// What each maker says of its limits, read into one shape. The answers are cut from real ones.
import assert from "node:assert/strict";
import { it } from "node:test";
import { antigravityUsage, chatgptUsage, claudeUsage, grokUsage, openCodeUsage } from "../usage.ts";

it("reads Claude Code's windows, leaving out those the plan hasn't", () => {
	const told = claudeUsage({
		subscription_type: "pro",
		rate_limits: {
			five_hour: { utilization: 58, resets_at: "2026-12-29T10:40:00+00:00" },
			seven_day: { utilization: 7, resets_at: "2027-01-04T20:00:00+00:00" },
			seven_day_opus: null,
		},
	});
	assert.deepEqual(told, {
		plan: "Pro plan",
		limits: [
			{ whose: "", name: "5 hours", left: 42, resetsAt: Date.parse("2026-12-29T10:40:00Z") },
			{ whose: "", name: "Week", left: 93, resetsAt: Date.parse("2027-01-04T20:00:00Z") },
		],
	});
	assert.deepEqual(claudeUsage({ rate_limits: null }), { plan: "", limits: [] });
});

it("reads Antigravity's groups, the shorter window first and named after whose it is", () => {
	const bucket = (window: string, remaining_fraction: number, more = {}) => ({ window, remaining_fraction, ...more });
	const groups = [
		{
			name: "Gemini Models",
			buckets: [bucket("weekly", 0.963, { reset_time: "2027-01-04T06:13:48Z" }), bucket("5h", 1)],
		},
		{ name: "Claude and GPT models", buckets: [bucket("weekly", 0.2), bucket("5h", 0, { disabled: true })] },
	];
	const { limits } = antigravityUsage({ command: { data: { groups } } });
	assert.deepEqual(
		limits.map(({ whose, name, left }) => [whose, name, left]),
		[
			["Gemini", "5 hours", 100],
			["Gemini", "Week", 96],
			["Claude and GPT", "Week", 20],
		],
	);
	assert.equal(limits[0]!.resetsAt, null);
});

it("reads ChatGPT's, Grok's and OpenCode's", () => {
	const window = (used_percent: number, limit_window_seconds: number) => ({
		used_percent,
		limit_window_seconds,
		reset_at: 1_800_000_000,
	});
	const chatgpt = chatgptUsage({
		plan_type: "plus",
		rate_limit: { primary_window: window(12, 18_000), secondary_window: window(140, 604_800) },
	});
	assert.deepEqual(chatgpt.limits, [
		{ whose: "", name: "5 hours", left: 88, resetsAt: 1_800_000_000_000 },
		{ whose: "", name: "Week", left: 0, resetsAt: 1_800_000_000_000 },
	]);
	const currentPeriod = { start: "2026-12-28T00:00:00Z", end: "2027-01-04T00:00:00Z" };
	assert.deepEqual(grokUsage({ config: { creditUsagePercent: 30.4, currentPeriod }, subscriptionTier: "SuperGrok" }), {
		plan: "SuperGrok",
		limits: [{ whose: "", name: "Week", left: 70, resetsAt: Date.parse(currentPeriod.end) }],
	});
	// Begun, and nothing used yet.
	assert.equal(grokUsage({ config: { currentPeriod } }).limits[0]!.left, 100);
	assert.deepEqual(grokUsage({ config: {} }).limits, []);
	const opencode = openCodeUsage({ usage: { rolling: { percent: 1, resetInSec: 60 }, weekly: { percent: 0.5 } } });
	assert.deepEqual(
		opencode.limits.map(({ name, left }) => [name, left]),
		[
			["5 hours", 99],
			["Week", 100],
		],
	);
});

it("makes nothing up from an answer of another shape", () => {
	for (const read of [claudeUsage, antigravityUsage, chatgptUsage, grokUsage, openCodeUsage])
		for (const odd of [null, "no", [], { usage: "x", config: 3, rate_limit: [], command: null }])
			assert.deepEqual(read(odd).limits, []);
});
