// Routines run in the background: a quiet one leaves the chat alone, one with news reaches it, a webhook sets one off.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { until } from "@earendil-works/pi-roam/v1";
import { callAnswer, within } from "@earendil-works/pi-roam/v1/testing";
import { Hub } from "../contract.ts";
import { type Bot, DEFAULT_SETTINGS, type Routine, type Run } from "../model.ts";
import { told, type World, world } from "./world.ts";

let w: World;
afterEach(() => w?.close());

const make = (bot: Bot, trigger: Routine["trigger"]) =>
	w.as(async (ctx) =>
		(await ctx.get(Hub, {})).makeRoutine({ bot: bot.id, title: "Check mail", task: "Look.", trigger }, ctx),
	);
const run = (routine: Routine) => w.as(async (ctx) => (await ctx.get(Hub, {})).runRoutine({ id: routine.id }, ctx));
const ends = (state: Run["state"]) =>
	w.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		const list = await until(hub.runs, ({ rows }) => rows.some((row) => row.state === state), within(state, ctx));
		return list.rows.find((row) => row.state === state)!;
	});

it("logs a run with nothing to tell and leaves the chat alone", async () => {
	w = await world([callAnswer("finish", { outcome: "No new mail.", tell: null })]);
	const bot = await w.bot("Tess");
	await run(await make(bot, { kind: "cron", cron: "0 8 * * *" }));
	const ended = await ends("quiet");
	assert.equal(ended.outcome, "No new mail.");
	const now = await w.as(async (ctx) => {
		const list = await until((await ctx.get(Hub, {})).bots, () => true, ctx);
		return list.rows[0]!;
	});
	assert.notEqual(now.background, "");
	assert.notEqual(now.background, bot.session);
});

it("leaves quiet runs as one line in the chat, and wakes no one", async () => {
	w = await world([callAnswer("finish", { outcome: "All well.", tell: null })]);
	const bot = await w.bot("Tess");
	const routine = await make(bot, { kind: "cron", cron: "*/15 * * * *" });
	const lines = (view: Awaited<ReturnType<World["sees"]>>) =>
		view.entries.filter((entry) => entry.kind === "shixu.blocklings.run");
	const counts = (count: number) =>
		w.sees(bot.session, (view) => (lines(view).at(-1)?.data as { count?: number } | undefined)?.count === count);
	await run(routine);
	const before = (await counts(1)).entries.length;
	await run(routine);
	const view = await counts(2);
	const streak = lines(view).at(-1)!;
	assert.equal(streak.model, undefined);
	assert.equal(view.entries.length, before + 1);
	const { runs } = streak.data as { runs: { kind: string; said: string }[] };
	assert.deepEqual(
		runs.map(({ kind, said }) => [kind, said]),
		[
			["heartbeat", "All well."],
			["heartbeat", "All well."],
		],
	);
});

it("has the bot say news in its own words", async () => {
	w = await world([
		callAnswer("finish", { outcome: "One mail.", tell: "The landlord wrote." }),
		"Your landlord wrote.",
	]);
	const bot = await w.bot("Tess");
	await run(await make(bot, { kind: "cron", cron: "0 8 * * *" }));
	const view = await w.hears(bot.session, "Your landlord wrote.");
	// The run's line stands above what the bot says of it.
	const [line, news] = told(view);
	assert.equal(line, "shixu.blocklings.run: ");
	assert.match(news!, /^shixu\.blocklings\.news: .*The landlord wrote\./s);
	await ends("told");
});

it("runs when another service calls its address, and for nobody else", async () => {
	w = await world([callAnswer("finish", { outcome: "Seen.", tell: null })]);
	const routine = await make(await w.bot("Tess"), { kind: "webhook", token: "" });
	assert.ok(routine.trigger.kind === "webhook" && routine.trigger.token.length >= 32);
	const call = (token: string) =>
		fetch(`http://127.0.0.1:${w.server.port}/x/shixu.blocklings/hook/${token}`, {
			method: "POST",
			body: '{"order":7}',
		});
	assert.equal((await call("guess")).status, 404);
	assert.equal((await call(routine.trigger.token)).status, 200);
	assert.equal((await ends("quiet")).cause, '{"order":7}');
});

it("holds news for the end of quiet hours, unless a person asked for the run", async () => {
	const news = callAnswer("finish", { outcome: "One mail.", tell: "The landlord wrote." });
	w = await world([news, news, "Your landlord wrote."]);
	const bot = await w.bot("Tess");
	// Quiet around the clock but for the minute before now, so the test means the same at any hour.
	const minute = new Date().getHours() * 60 + new Date().getMinutes();
	await w.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		const { defaults } = (await until(hub.settings, () => true, ctx)) as typeof DEFAULT_SETTINGS;
		const quiet = { ...defaults, quietFrom: minute, quietTo: (minute + 1439) % 1440 };
		await hub.setSettings({ ...DEFAULT_SETTINGS, defaults: quiet }, ctx);
	});
	const routine = await make(bot, { kind: "webhook", token: "" });
	assert.ok(routine.trigger.kind === "webhook");
	await fetch(`http://127.0.0.1:${w.server.port}/x/shixu.blocklings/hook/${routine.trigger.token}`, {
		method: "POST",
	});
	const held = await ends("telling");
	await run(routine);
	assert.notEqual((await ends("told")).id, held.id);
	assert.equal((await ends("telling")).id, held.id);
});
