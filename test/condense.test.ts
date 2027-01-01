// A chat that reaches its limit files itself and goes on from the bot's own note; the person keeps the whole chat.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import {
	type Ctx,
	idOf,
	type PiRoamPrincipal,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { AgentKind, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, within } from "@earendil-works/pi-roam/v1/testing";
import { limits } from "../condense.ts";
import { Hub } from "../contract.ts";
import { CONDENSE_ASK } from "../prompt.ts";
import { told, type World, world } from "./world.ts";

let w: World;
afterEach(() => w?.close());

it("never asks for more than the model can hold and keeps filing and reply room", () => {
	const swift200 = limits(200_000, 262_144, 32_768);
	assert.deepEqual(swift200, { ask: 197_376, reserve: 32_768 });
	assert.equal(262_144 - swift200.reserve - swift200.ask, 32_000);

	const swift256 = limits(256_000, 262_144, 32_768);
	assert.deepEqual(swift256, { ask: 197_376, reserve: 32_768 });
	assert.equal(262_144 - swift256.reserve - swift256.ask, 32_000);

	const haiku = limits(256_000, 200_000, 64_000);
	assert.deepEqual(haiku, { ask: 128_000, reserve: 40_000 });
	assert.equal(200_000 - haiku.reserve - haiku.ask, 32_000);

	const big = limits(256_000, 1_000_000);
	assert.deepEqual(big, { ask: 256_000, reserve: 705_600 });
	assert.equal(1_000_000 - big.reserve - big.ask, 38_400);

	const small = limits(256_000, 32_000);
	assert.deepEqual(small, { ask: 19_200, reserve: 6_400 });
	assert.equal(32_000 - small.reserve - small.ask, 6_400);
});

it("disables background compaction and sets reserve on the main conversation", async () => {
	w = await world(["Hello."]);
	const bot = await w.bot("Tess");
	await w.say(bot.session, "Hi");
	await w.hears(bot.session, "Hello.");
	const compaction = await w.as(async (ctx: Ctx<PiRoamPrincipal>) => {
		const workspace = bot.session as WorkspaceId;
		const agents = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "here" });
		const found = await until(agents.list, ({ rows }) => rows.length > 0, within("its agent", ctx));
		const agent = await ctx.get(AgentKind.contract, { workspace, thing: idOf(AgentKind, found.rows[0]!)! });
		const settings = await until(withTicks(agent, "read")!.settings, ({ rows }) => rows.length > 0, ctx);
		return settings.rows.find((s) => s.conversation === ROOT_MAIN)?.compaction;
	});
	assert.equal(compaction?.backgroundTokens, 0);
	const overrides = Object.values(compaction?.modelOverrides ?? {});
	assert.equal(overrides.length, 1, "under the one name Pi Roam looks it up by");
	assert.equal(overrides[0]?.backgroundTokens, 0);
	assert.equal(overrides[0]?.reserveTokens, 16_384, "the room the model itself needs for an answer");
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
