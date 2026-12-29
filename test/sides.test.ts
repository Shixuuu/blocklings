// Side chats: a bot's further chats, and settling one: summed up by a model of its own, filed by the bot, put away.
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { until, uuidv7, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { callAnswer, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { Hub } from "../contract.ts";
import { dayOf } from "../memory.ts";
import type { Bot, Side } from "../model.ts";
import { Store } from "../own.server.ts";
import { chatModel, chooseModel } from "../places.ts";
import { roleOf } from "../profile.ts";
import { type ChatEntry, chatText, isSpoken } from "../side-words.ts";
import { scribeAmong } from "../sides.ts";
import { sessionsOf } from "../turns.ts";
import { context, told, type World, world } from "./world.ts";

let w: World | undefined;
afterEach(async () => {
	delete process.env.BLOCKLINGS_SCRIBE;
	await w?.close();
	w = undefined;
});

const hub = <T>(work: (hub: Awaited<ReturnType<typeof hubOf>>, ctx: Parameters<Parameters<World["as"]>[0]>[0]) => T) =>
	w!.as(async (ctx) => work(await hubOf(ctx), ctx));
const hubOf = (ctx: Parameters<Parameters<World["as"]>[0]>[0]) => ctx.get(Hub, {});
const open = (bot: Bot) => hub((all, ctx) => all.makeSide({ bot: bot.id }, ctx));
const settle = (side: Side) => hub((all, ctx) => all.settleSide({ id: side.id }, ctx));
/** Waits until a side chat is as `is` says; it then. */
const stands = (side: Side, is: (side: Side) => boolean, why: string) =>
	hub(async (all, ctx) => {
		const at = (rows: readonly Side[]) => rows.find(({ id }) => id === side.id);
		const list = await until(
			all.sides,
			({ rows }) => {
				const now = at(rows);
				return now !== undefined && is(now);
			},
			within(why, ctx),
		);
		return at(list.rows)!;
	});
const onServer = <T>(work: Parameters<World["server"]["host"]["root"]>[0]) =>
	w!.server.host.root(work, context) as Promise<T>;
/** The sessions in a bot's place, those put away left out. */
const sessionsIn = async (bot: Bot, ctx: Parameters<typeof chatModel>[1]) => {
	const { children } = await ctx.get(Workspace, { workspace: bot.place as WorkspaceId });
	const { rows } = await until(children!, () => true, ctx);
	return rows.map(({ workspace }) => String(workspace));
};
type Choice = NonNullable<Awaited<ReturnType<typeof chatModel>>>;
/** A model of its own that answers `script`: a scripted one goes by the answers in its chat, and each step has a new one. */
const modelSaying = async (name: string, script: readonly string[]): Promise<Choice> => {
	const { server, me } = w!;
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(server, { workspace: pi, by: me, name, script }, context);
	// Bots are shown a new provider as the page opens.
	await hub((all, ctx) => all.open({}, ctx));
	return { provider, model: "faux-1", thinking: "off" } as never;
};
/** Has models of a test's own sum up in Hy4's place, and stand in the bot's main chat. */
const settling = async (bot: Bot, summary: readonly string[], filing: readonly string[]) => {
	process.env.BLOCKLINGS_SCRIBE = JSON.stringify(await modelSaying("Scribe", summary));
	const main = await modelSaying("Main", filing);
	await onServer((ctx) => chooseModel(bot.session, main, ctx));
};

describe("the model that sums up", () => {
	const levels = ["off", "low", "high"];
	const row = (provider: string, providerName: string, model: string, thinkingLevels: readonly string[]) =>
		({ provider, name: providerName, providerName, models: [{ model, thinkingLevels }] }) as unknown as ProviderRows;
	const go = row("go", "OpenCode Go", "hy4", levels);
	it("is OpenCode Go's Hy4 on high, not another provider's of that name", () => {
		const found = { provider: "go", model: "hy4", thinking: "high" };
		assert.deepEqual(scribeAmong([go, row("od", "Compatible endpoint", "hy4", ["off"])]), found);
	});
	it("says why there is none, and takes no other in its place", () => {
		assert.match(String(scribeAmong([row("od", "Compatible endpoint", "hy4", levels)])), /isn't connected/);
		assert.match(String(scribeAmong([row("go", "OpenCode Go", "hy4-flash", levels)])), /no Hy4/);
		assert.match(String(scribeAmong([row("go", "OpenCode Go", "hy4", ["off"])])), /can't think/);
	});
});

describe("a chat written out", () => {
	const person = { kind: "person", person: "p", name: "Ada" };
	const input = (id: number, author: unknown, text: string): ChatEntry => ({
		...{ id, kind: INPUT_ENTRY, data: { author } },
		model: [
			{
				role: "user",
				content: [
					{ type: "text", text: "<sender/>" },
					{ type: "text", text },
				] as never,
			},
		],
	});
	it("has who said what, and calls and results in short, but nothing the plugin said", () => {
		const entries: ChatEntry[] = [
			input(1, person, "Where to?"),
			{
				...{ id: 2, kind: "pi.assistant" },
				model: [
					{
						role: "assistant",
						content: [
							{ type: "thinking", thinking: "Hm" },
							{ type: "toolCall", name: "look", arguments: { q: "Kyoto" } },
						] as never,
					},
				],
			},
			{
				...{ id: 3, kind: "pi.tool" },
				model: [{ role: "toolResult", content: [{ type: "text", text: "y".repeat(5000) }] as never }],
			},
			input(4, { kind: "plugin", plugin: "x", name: "Blocklings" }, "Condense now"),
			{ id: 5, kind: "pi.compaction", model: [{ role: "user", content: "An earlier summary" }] },
			{ id: 6, kind: "pi.assistant", model: [{ role: "assistant", content: "Kyoto." }] },
		];
		const text = chatText(entries, "Tess");
		assert.match(
			text,
			/^The person: Where to\?\n\n\[Tess used look: \{"q":"Kyoto"\}\]\n\n\[It answered: y+ \[cut\]\]/,
		);
		assert.match(text, /\n\nTess: Kyoto\.$/);
		assert.doesNotMatch(text, /sender|Hm|Condense|earlier/);
		assert.ok(text.length < 2000);
		assert.ok(isSpoken(entries) && !isSpoken(entries.slice(1)));
	});
	it("loses its middle when it is too long", () => {
		const text = chatText([input(1, person, `start ${"x".repeat(700_000)} end`)], "Tess");
		assert.ok(text.length < 610_000 && text.startsWith("The person: start") && text.endsWith("end"));
	});
});

it("knows what each session is to its bot", () => {
	const bot = { id: "b", session: "main", background: "back" } as Bot;
	const side = { bot: "b", session: "side", helper: "help", state: "summing" } as Side;
	const roles = (one: Side) => ["main", "back", "side", "help", "", "x"].map((session) => roleOf(bot, [one], session));
	assert.deepEqual(roles(side), ["main", "background", "side", "scribe", "none", "none"]);
	assert.equal(roles({ ...side, state: "filing" })[3], "filer");
	assert.deepEqual(roles({ ...side, bot: "other" }).slice(2, 4), ["none", "none"]);
	assert.deepEqual(sessionsOf(bot, [side, { ...side, bot: "other" }]), ["main", "back", "side"]);
});

it("sums a side chat up, files what matters and puts it away", async () => {
	w = await world(["Kyoto then."]);
	const bot = await w.bot("Tess");
	const side = await open(bot);
	const note = callAnswer("remember", { claim: "The trip in May goes to Kyoto.", source: "side chat" });
	await settling(bot, ["The person chose Kyoto for May."], [note, "I noted that the May trip goes to Kyoto."]);
	assert.notEqual(side.session, bot.session);
	await w.say(side.session, "Kyoto or Osaka in May?");
	await w.hears(side.session, "Kyoto then.");
	await settle(side);
	// Pressed twice: once is enough.
	await settle(side);
	const done = await stands(side, ({ state }) => state === "settled", "settled");
	assert.deepEqual([done.outcome, done.trouble], ["I noted that the May trip goes to Kyoto.", ""]);
	assert.deepEqual([done.helper, done.summary], ["", ""]);
	const log = await readFile(join(w.folder, "bots", bot.slug, "01_capture", `${dayOf(new Date())}.md`), "utf8");
	assert.match(log, /goes to Kyoto/);
	// It is no open one any more, and the sessions of its steps are gone.
	await onServer(async (ctx) => {
		assert.deepEqual((await (await ctx.get(Store, {})).read({}, ctx)).sides, []);
		assert.deepEqual(await sessionsIn(bot, ctx), [bot.session]);
	});
});

it("keeps both steps to what they are for", async () => {
	const claim = callAnswer("remember", { claim: "Slipped in.", source: "web" });
	w = await world(["Hi."]);
	const bot = await w.bot("Tess");
	const side = await open(bot);
	const file = join(w.folder, "slipped");
	const shell = callAnswer("bash", { command: `touch ${file}` });
	await settling(bot, [claim, shell, "A summary."], [shell, "Nothing worth keeping."]);
	await w.say(side.session, "Hello");
	await w.hears(side.session, "Hi.");
	await settle(side);
	const done = await stands(side, ({ state }) => state === "settled", "settled");
	assert.equal(done.outcome, "Nothing worth keeping.");
	await assert.rejects(access(join(w.folder, "bots", bot.slug, "01_capture", `${dayOf(new Date())}.md`)));
	await assert.rejects(access(file));
});

it("stays open with the reason when it can't be summed up, and settles when tried again", async () => {
	w = await world(["Hi."]);
	const bot = await w.bot("Tess");
	const side = await open(bot);
	await w.say(side.session, "Hello");
	await w.hears(side.session, "Hi.");
	await settle(side);
	const failed = await stands(side, ({ trouble }) => trouble !== "", "trouble");
	assert.equal(failed.state, "open");
	assert.match(failed.trouble, /wasn't summed up: OpenCode Go isn't connected/);
	await settling(bot, ["A summary."], ["Nothing worth keeping."]);
	await settle(side);
	assert.equal((await stands(side, ({ state }) => state === "settled", "settled")).trouble, "");
});

it("drops one nobody wrote in, and puts one away without saving when told to", async () => {
	w = await world(["Hi."]);
	const bot = await w.bot("Tess");
	const empty = await open(bot);
	await settle(empty);
	const side = await open(bot);
	await w.say(side.session, "Hello");
	await w.hears(side.session, "Hi.");
	await hub((all, ctx) => all.leaveSide({ id: side.id }, ctx));
	const done = await stands(side, ({ state }) => state === "settled", "settled");
	assert.match(done.outcome, /without saving/);
	const rows = await hub(async (all, ctx) => (await until(all.sides, () => true, ctx)).rows);
	assert.deepEqual(
		rows.map(({ id }) => id),
		[side.id],
	);
	await assert.rejects(settle(side), /settled already/);
	await assert.rejects(hub((all, ctx) => all.settleSide({ id: uuidv7() }, ctx)));
});

it("isn't settled while the bot waits for an answer in it", async () => {
	w = await world([callAnswer("propose_soul", { text: "I am Tess." })]);
	const bot = await w.bot("Tess");
	const side = await open(bot);
	await w.say(side.session, "Be Tess");
	await w.hears(side.session, "propose_soul");
	await assert.rejects(settle(side), /still at work/);
	assert.equal((await stands(side, () => true, "there")).state, "open");
});

it("starts with what the main chat thinks with, and goes with its bot", async () => {
	w = await world(["Hi."]);
	const bot = await w.bot("Tess");
	const main = await onServer<Choice>(async (ctx) => {
		const now = (await chatModel(bot.session, ctx))!;
		await chooseModel(bot.session, { ...now, thinking: "low" } as never, ctx);
		return (await chatModel(bot.session, ctx))!;
	});
	const side = await open(bot);
	assert.deepEqual(await onServer((ctx) => chatModel(side.session, ctx)), main);
	await w.say(side.session, "Who are you?");
	const view = await w.hears(side.session, "Hi.");
	assert.ok(told(view).some((line) => line.includes("Who are you?")));
	await hub((all, ctx) => all.removeBot({ id: bot.id }, ctx));
	const rows = await hub(async (all, ctx) => (await until(all.sides, () => true, ctx)).rows);
	assert.deepEqual(rows, []);
});
