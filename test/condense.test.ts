// A chat that reaches its limit files itself and goes on from the bot's own note; the person keeps the whole chat.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { limits } from "../condense.ts";
import { Hub } from "../contract.ts";
import { CONDENSE_ASK } from "../prompt.ts";
import { told, type World, world } from "./world.ts";

let w: World;
afterEach(() => w?.close());

it("never asks for more than the model can hold", () => {
	assert.deepEqual(limits(256_000, 1_000_000), { ask: 256_000, reserve: 705_600 });
	assert.deepEqual(limits(256_000, 200_000), { ask: 176_000, reserve: 16_000 });
	assert.equal(limits(256_000, 32_000).ask, 19_200);
});

it("files what matters, then starts afresh from its note", async () => {
	w = await world([
		"Read it.",
		callAnswer("remember", { claim: "The lease ends in May", source: "you" }),
		callAnswer("condense", { note: "NOTE: we were reading the lease." }),
	]);
	const bot = await w.bot("Tess");
	await w.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		await hub.changeBot({ id: bot.id, own: { condenseAt: 32_000 } }, ctx);
	});
	await w.say(bot.session, "lease ".repeat(30_000));
	await w.hears(bot.session, "NOTE: we were reading");
	await w.say(bot.session, "And now?");
	const view = await w.hears(bot.session, "And now?");
	const lines = told(view);
	assert.ok(
		lines.some((line) => line.includes(CONDENSE_ASK)),
		"it was asked to file",
	);
	const reset = lines.indexOf("pi.reset: NOTE: we were reading the lease.");
	const next = lines.findIndex((line) => line.includes("And now?"));
	assert.equal(next, reset + 1, "it ends there, and waits for the person");
	assert.ok(lines[0]!.includes("lease lease"), "the person still sees all of it");
});

it("starts fresh when asked, also when the bot only answers at first", async () => {
	w = await world([
		"Hello.",
		"Sure, will do!",
		callAnswer("condense", { note: "NOTE: nothing under way." }),
		"Hi again.",
	]);
	const bot = await w.bot("Tess");
	await w.say(bot.session, "Hi");
	await w.hears(bot.session, "Hello.");
	await w.as(async (ctx) => (await ctx.get(Hub, {})).startFresh({ id: bot.id }, ctx));
	await w.hears(bot.session, "NOTE: nothing under way.");
	await w.say(bot.session, "Still there?");
	const lines = told(await w.hears(bot.session, "Still there?"));
	assert.equal(lines.filter((line) => line.includes("haven't started fresh yet")).length, 1);
	assert.ok(lines.includes("pi.reset: NOTE: nothing under way."));
});

it("starts fresh after an answer to what the person wrote meanwhile", async () => {
	w = await world([
		callAnswer("codemode", { code: "for (let n = 0; n < 1e7; n++);" }),
		"You drink plum tea.",
		callAnswer("condense", { note: "NOTE: plum tea." }),
	]);
	const bot = await w.bot("Tess");
	await w.as(async (ctx) => (await ctx.get(Hub, {})).startFresh({ id: bot.id }, ctx));
	await w.hears(bot.session, "n < 1e7");
	await w.say(bot.session, "What do I drink?", "steer");
	const lines = told(await w.hears(bot.session, "NOTE: plum tea."));
	const at = (part: string) => lines.findIndex((line) => line.includes(part));
	assert.ok(at("What do I drink?") < at("You drink plum tea."), "the person is answered first");
	assert.ok(at("You drink plum tea.") < at("haven't started fresh yet"));
});
