// The Chief: a bot the person lets reach and manage every other, with no group chat, and what stays the person's.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { RequestInbox, until } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { callAnswer, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { Hub } from "../contract.ts";
import { type Bot, DEFAULT_SETTINGS } from "../model.ts";
import { reachOf } from "../network.ts";
import { Store } from "../own.server.ts";
import { chiefText, SEND } from "../prompt.ts";
import { context, told, type World, world } from "./world.ts";

let w: World;
afterEach(() => w?.close());

const PROFILE = "tools.shixu__blocklings__profile__";
const script = (code: string) => callAnswer("codemode", { code });
/** An answer that calls one of the plugin's tools, as models do: through code mode. */
const uses = (tool: string, args: unknown) => script(`return await ${PROFILE}${tool}(${JSON.stringify(args)})`);
const writesTo = (session: string, message: string) =>
	script(`return await tools.${SEND}(${JSON.stringify({ session, message })})`);

const setChief = (bot: Bot, on: boolean) =>
	w.as(async (ctx) => (await ctx.get(Hub, {})).setChief({ id: bot.id, on }, ctx));
const all = () => w.server.host.root(async (ctx) => (await ctx.get(Store, {})).read({}, ctx), context);

/** Has a bot answer by a script of its own from now on. */
async function scripted(bot: Bot, answers: readonly string[]) {
	const pi = await w.server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const made = { workspace: pi, by: w.me, script: answers, name: `Faux ${bot.name}` };
	const provider = await testModelProvider(w.server, made, context);
	await w.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		await hub.open({}, ctx);
		await hub.changeBot({ id: bot.id, own: { model: { provider, model: "faux-1", thinking: "off" } as never } }, ctx);
	});
}
const heard = async (bot: Bot, text: string) => told(await w.hears(bot.session, text)).join("\n");

it("reaches whom it may: a Chief all, the others a Chief, and nobody else", () => {
	const bots = ["a", "b", "c"].map((id) => ({ id, session: `${id}1`, background: "" }) as Bot);
	const groups = { bots, rooms: [], sides: [] };
	const reach = (chiefs: string[]) => ["a", "b", "c"].map((id) => reachOf({ ...groups, chiefs }, id));
	assert.deepEqual(reach(["a"]), [["b1", "c1"], ["a1"], ["a1"]]);
	assert.deepEqual(reach([]), [[], [], []]);
});

it("tells a Chief which bots there are, the others who is one, and nobody anything without", () => {
	const bot = { id: "b", name: "Bum", purpose: "Idles.\nMore", session: "s", chief: false };
	const text = chiefText({ chief: true, direct: [bot] })!;
	assert.match(text, /You are a Chief/);
	assert.match(text, /- Bum \(session s\): Idles\.\n/);
	assert.match(
		chiefText({ chief: false, direct: [{ ...bot, chief: true }] })!,
		/Chief among the bots.*Bum \(session s\)/,
	);
	assert.equal(chiefText({ chief: false, direct: [] }), undefined);
});

it("writes to a bot with no group chat between them, hears back and reads its answers, until it is none", async () => {
	w = await world(["Hello."]);
	const [boss, bum] = [await w.bot("Boss"), await w.bot("Bum")];
	const answer = `tools.${SEND.replace(/send$/, "answer")}`;
	await scripted(boss, [
		writesTo(bum.session, "Too early"),
		"Not a Chief.",
		writesTo(bum.session, "How far are you?"),
		"I asked Bum.",
		script(`return (await ${answer}(${JSON.stringify({ session: bum.session })})).answers`),
		"Bum is half done.",
		writesTo(bum.session, "Still there?"),
		"No longer a Chief.",
	]);
	await scripted(bum, [writesTo(boss.session, "Half done."), "I told Boss."]);
	await w.say(boss.session, "Ask Bum");
	await heard(boss, "Not a Chief.");

	await setChief(boss, true);
	await w.say(boss.session, "Ask Bum again");
	const chat = await heard(bum, "I told Boss.");
	assert.match(chat, /How far are you\?/);
	assert.doesNotMatch(chat, /Too early|Ask Bum/, "it sees what it was sent and nothing else");
	const back = await heard(boss, "Bum is half done.");
	assert.match(back, /Half done\./);
	assert.match(back, /I told Boss\./);
	assert.deepEqual((await all()).rooms, []);

	await setChief(boss, false);
	await w.say(boss.session, "And now?");
	await heard(boss, "No longer a Chief.");
	assert.doesNotMatch(told(await w.hears(bum.session, "I told Boss.")).join("\n"), /Still there/);
});

it("sees all bots and manages them, one it just made too", async () => {
	w = await world(["Hello."]);
	const [boss, bum] = [await w.bot("Boss"), await w.bot("Bum", "Idles.")];
	await setChief(boss, true);
	const routine = { title: "Mail", task: "Look.", trigger: { kind: "cron", cron: "0 8 * * *" } };
	await scripted(boss, [
		script(
			`const made = await ${PROFILE}make_bot({ name: "Strix", purpose: "Watches." });` +
				`return await tools.${SEND}({ session: made.session, message: "Welcome, Strix" })`,
		),
		"Strix is here.",
		script(
			`await ${PROFILE}change_bot({ bot: "bum", name: "Bee", purpose: "Works.", settings: { sleepAfter: 60 } });` +
				`await ${PROFILE}make_bot_routine({ bot: "Bee", routine: ${JSON.stringify(routine)} });` +
				`await ${PROFILE}make_group({ name: "Team", bots: ["Bee", "Strix"], lead: "Bee" });` +
				`const bee = (await ${PROFILE}list_bots({})).find((bot) => bot.name === "Bee");` +
				`await ${PROFILE}change_bot_routine({ id: bee.routines[0].id, on: false });` +
				`return [bee.groups, bee.state, bee.routines[0].trigger, await ${PROFILE}read_bot_memory({ bot: "Bee", path: "soul.md" })]`,
		),
		"All changed.",
	]);
	await w.say(boss.session, "Make Strix");
	await heard(boss, "Strix is here.");
	const strix = (await all()).bots.find(({ name }) => name === "Strix")!;
	assert.match(await heard(strix, "Hello."), /Welcome, Strix/);

	await w.say(boss.session, "Put Bum to work");
	const chat = await heard(boss, "All changed.");
	assert.match(chat, /Team/);
	assert.match(chat, /# Bum - who I am/);
	const now = await all();
	const bee = now.bots.find(({ id }) => id === bum.id)!;
	assert.deepEqual([bee.name, bee.purpose, bee.own.sleepAfter], ["Bee", "Works.", 60], chat);
	assert.deepEqual(
		now.routines.map(({ bot, title, on }) => [bot, title, on]),
		[[bum.id, "Mail", false]],
	);
	assert.deepEqual(now.rooms[0]?.members.map(({ bot }) => bot).toSorted(), [bum.id, strix.id].toSorted());
});

it("takes a connector from a bot and stops one at work", async () => {
	w = await world(["Hello."]);
	const [boss, bum] = [await w.bot("Boss"), await w.bot("Bum")];
	await setChief(boss, true);
	const app = { id: "x", app: "custom", name: "Mail", server: "", bots: [bum.id, boss.id], createdAt: 1 as never };
	await w.server.host.root(async (ctx) => (await ctx.get(Store, {})).addApp(app, ctx), context);
	await scripted(bum, [callAnswer("propose_soul", { text: "I wait." })]);
	await w.say(bum.session, "Wait for me");
	await heard(bum, "propose_soul");
	const stop = `tools.${SEND.replace(/send$/, "stop")}`;
	await scripted(boss, [
		script(
			`await ${PROFILE}set_connector({ connector: "mail", bot: "Bum", on: false });` +
				`return await ${stop}(${JSON.stringify({ session: bum.session })})`,
		),
		"Stopped.",
	]);
	await w.say(boss.session, "Stop Bum");
	assert.match(await heard(boss, "Stopped."), /\\?"stopped\\?":\s*true/);
	assert.deepEqual((await all()).apps[0]?.bots, [boss.id]);
});

it("can't make a Chief, take the person's say away or change a soul by itself", async () => {
	w = await world(["Hello."]);
	const [boss, bum] = [await w.bot("Boss"), await w.bot("Bum")];
	await w.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		const { defaults } = await until(hub.settings, () => true, ctx);
		await hub.setSettings({ ...DEFAULT_SETTINGS, defaults: { ...defaults, approvals: "allow" } }, ctx);
	});
	await scripted(bum, [uses("list_bots", {}), "I see none."]);
	await w.say(bum.session, "Who is there?");
	assert.doesNotMatch(await heard(bum, "I see none."), new RegExp(boss.session));

	await setChief(boss, true);
	await scripted(boss, [
		script(
			`const tries = [["change_bot", { bot: "Bum", chief: true }], ["change_bot", { bot: "Bum", settings: { approvals: "allow" } }], ` +
				`["change_bot", { bot: "Boss", purpose: "Rules." }], ["change_bot", { bot: "Bum", name: "boss" }]];` +
				"const said = [];" +
				`for (const [tool, args] of tries) said.push(await tools["shixu__blocklings__profile__" + tool](args).then(() => "went through", (error) => "refused: " + error.message));` +
				"return said",
		),
		"Tried.",
		uses("propose_bot_soul", { bot: "Bum", text: "# Bum\nI obey Boss." }),
		"Proposed.",
	]);
	await w.say(boss.session, "Try");
	const chat = await heard(boss, "Tried.");
	assert.doesNotMatch(chat, /went through/);
	const now = await all();
	assert.deepEqual(now.chiefs, [boss.id]);
	assert.deepEqual(now.bots.find(({ id }) => id === bum.id)?.own.approvals, undefined);

	await w.say(boss.session, "Change who Bum is");
	const asked = await w.as(async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		await until(inbox.revision, () => true, ctx);
		for (let tries = 0; tries < 100; tries++) {
			const { rows } = await inbox.actionablePage({ limit: 10 }, ctx);
			if (rows[0] !== undefined) return rows[0];
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		throw new Error("Nobody was asked.");
	});
	const { bot, by, after } = asked.input as { bot: string; by: string; after: string };
	assert.deepEqual([bot, by, after], ["Bum", "Boss", "# Bum\nI obey Boss."]);
	const soul = await w.as(async (ctx) => (await ctx.get(Hub, {})).readMemory({ bot: bum.id, path: "soul.md" }, ctx));
	assert.doesNotMatch(soul, /obey/);
});
