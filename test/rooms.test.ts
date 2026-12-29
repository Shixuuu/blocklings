// Group chats: who the person's words go to, and bots writing to each other over Pi Roam's agent to agent, shown there.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { until } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { callAnswer, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { Hub, RoomChat } from "../contract.ts";
import { type Bot, DEFAULT_SETTINGS, type Room, type RoomMessage } from "../model.ts";
import { messageNow, roomNow, settingsNow } from "../model-before.ts";
import { SEND } from "../prompt.ts";
import { earlier, mentioned, saysNothing } from "../rooms.ts";
import { context, told, type World, world } from "./world.ts";

let w: World;
afterEach(() => w?.close());

describe("who is named", () => {
	const members = [
		{ id: "a", name: "Ann" },
		{ id: "l", name: "Ann Lee" },
		{ id: "o", name: "Otto" },
	];
	it("goes by order and by the longest name", () => {
		assert.deepEqual(mentioned("@otto then @Ann Lee, please", members), ["o", "l"]);
		assert.deepEqual(mentioned("mail ann@ottoman.com", members), []);
	});
	it("tells a bot what it neither wrote nor was sent", () => {
		const line = (from: string, name: string, to: string[], text: string): RoomMessage => ({
			...{ id: text, room: "r", seq: 1, at: 0 as never },
			...{ from, name, to, text },
		});
		const said = [
			line("", "You", ["o"], "Where to?"),
			line("o", "Otto", [], "Kyoto."),
			line("o", "Otto", ["a"], "Trains?"),
		];
		assert.match(
			earlier(said, "a", members),
			/\nThe person to Otto: Where to\?\n\nOtto: Kyoto\.\n\n\[Now, to you\]\n$/,
		);
		assert.equal(earlier(said.slice(1), "o", members), "");
	});
	it("takes a dash for nothing to say", () => {
		for (const text of ["-", " — ", "`-`", ""]) assert.ok(saysNothing(text), text);
		assert.ok(!saysNothing("- Kyoto"));
	});
});

it("reads what an earlier version stored", () => {
	const last = { at: 5, text: "Hi" };
	const room = { id: "r", name: "Trip", members: [], lead: "a", createdAt: 1, seq: 4, last };
	const old = { ...room, round: 2, state: "paused", turns: ["a"], next: [], asked: null };
	assert.deepEqual(roomNow(old), { ...room, told: 4 });
	const message = { id: "m", room: "r", seq: 1, from: "a", name: "Ann", text: "Hi", at: 5 };
	assert.deepEqual(messageNow(message), { ...message, to: [] });
	assert.deepEqual(settingsNow({ ...DEFAULT_SETTINGS, roomRounds: 3 } as never), DEFAULT_SETTINGS);
});

const makeRoom = (name: string, bots: readonly Bot[]) =>
	w.as(async (ctx) =>
		(await ctx.get(Hub, {})).makeRoom({ name, bots: bots.map((bot) => bot.id), lead: bots[0]!.id }, ctx),
	);
const say = (room: Room, text: string) =>
	w.as(async (ctx) => (await ctx.get(Hub, {})).say({ room: room.id, text }, ctx));
const seat = (room: Room, bot: Bot) => room.members.find((member) => member.bot === bot.id)!.session;

/** Waits until `text` is shown in a room; all of it then, as "from > to: text". */
const shows = (room: Room, bots: readonly Bot[], text: string) =>
	w.as(async (ctx) => {
		const { messages } = await ctx.get(RoomChat, { room: room.id });
		const has = ({ rows }: { rows: readonly RoomMessage[] }) => rows.some((row) => row.text.includes(text));
		const { rows } = await until(messages, has, within(`"${text}"`, ctx));
		const nameOf = (id: string) => bots.find((bot) => bot.id === id)?.name;
		return rows.toReversed().map(({ name, to, text: said }) => `${[name, ...to.map(nameOf)].join(" > ")}: ${said}`);
	});

/** Has a bot answer by a script of its own from now on. */
async function scripted(bot: Bot, script: readonly string[]) {
	const pi = await w.server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const made = { workspace: pi, by: w.me, script, name: `Faux ${bot.name}` };
	const provider = await testModelProvider(w.server, made, context);
	const own = { model: { provider, model: "faux-1", thinking: "off" } as never };
	await w.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		// Opening the page shows the bots a model provider added since.
		await hub.open({}, ctx);
		await hub.changeBot({ id: bot.id, own }, ctx);
	});
}

/** An answer that writes to a session, as models do: through code mode. */
const writesTo = (session: string, message: string) =>
	callAnswer("codemode", { code: `return await tools.${SEND}(${JSON.stringify({ session, message })})` });

it("gives the person's words to the lead, or to whoever they name", async () => {
	w = await world(["Kyoto."]);
	const bots = [await w.bot("Ann"), await w.bot("Otto")];
	const room = await makeRoom("Trip", bots);
	await say(room, "Where to?");
	assert.deepEqual(await shows(room, bots, "Kyoto."), ["You > Ann: Where to?", "Ann: Kyoto."]);
	await scripted(bots[1]!, ["By train."]);
	await say(room, "@Otto how?");
	assert.deepEqual((await shows(room, bots, "By train.")).slice(2), ["You > Otto: @Otto how?", "Otto: By train."]);
	const heard = await w.hears(seat(room, bots[1]!), "how?");
	assert.match(told(heard).join("\n"), /The person to Ann: Where to\?\n\nAnn: Kyoto\./);
});

it("lets bots of one group chat write to each other, all of it shown, for as long as they go on", async () => {
	w = await world(["Hello."]);
	const bots = [await w.bot("Ann"), await w.bot("Otto")];
	const [ann, otto] = bots as [Bot, Bot];
	const room = await makeRoom("Trip", bots);
	const turns = [1, 2, 3, 4, 5, 6];
	await scripted(
		ann,
		turns.flatMap((n) => [writesTo(seat(room, otto), `Question ${n}`), n === 6 ? "All settled." : "-"]),
	);
	await scripted(
		otto,
		turns.flatMap((n) => [writesTo(seat(room, ann), `Reply ${n}`), "-"]),
	);
	await say(room, "Plan it with Otto");
	const said = await shows(room, bots, "All settled.");
	for (const n of turns) assert.ok(said.includes(`Ann > Otto: Question ${n}`), `Question ${n}: ${said.join("\n")}`);
	for (const n of turns.slice(0, 5)) assert.ok(said.includes(`Otto > Ann: Reply ${n}`), `Reply ${n}`);
	assert.ok(!said.some((line) => line.endsWith(": -")));
	await w.as(async (ctx) => (await ctx.get(Hub, {})).stopRoom({ id: room.id }, ctx));
});

it("lets a bot ask one from its own chat, and brings the reply back there", async () => {
	w = await world(["Hello."]);
	const bots = [await w.bot("Ann"), await w.bot("Otto")];
	const [ann, otto] = bots as [Bot, Bot];
	const room = await makeRoom("Trip", bots);
	await scripted(ann, [writesTo(seat(room, otto), "Which train?"), "I asked Otto.", "Otto says the 9:15."]);
	await scripted(otto, [writesTo(ann.session, "The 9:15."), "-"]);
	await w.say(ann.session, "Ask Otto which train");
	await w.hears(ann.session, "Otto says the 9:15.");
	const said = await shows(room, bots, "The 9:15.");
	assert.deepEqual(said, ["Ann > Otto: Which train?", "Otto > Ann: The 9:15."]);
});

it("keeps bots that share no group chat apart, also when one knows the other's session", async () => {
	w = await world(["Hello."]);
	const [ann, otto, tess] = [await w.bot("Ann"), await w.bot("Otto"), await w.bot("Tess")];
	const trip = await makeRoom("Trip", [ann, otto]);
	const home = await makeRoom("Home", [otto, tess]);
	await scripted(ann, [writesTo(seat(home, tess), "Psst"), "Couldn't."]);
	await say(trip, "Write to Tess");
	await shows(trip, [ann, otto, tess], "Couldn't.");
	const heard = told(await w.hears(seat(trip, ann), "Couldn't.")).join("\n");
	assert.match(heard, /You share no group chat with that one/);
	const { messages } = await w.as(async (ctx) => {
		const chat = await ctx.get(RoomChat, { room: home.id });
		return { messages: (await until(chat.messages, () => true, ctx)).rows };
	});
	assert.deepEqual(messages, []);
});

it("makes a bot when told to in a group chat, there from the start, and removes one after asking", async () => {
	w = await world(["Hello."]);
	const [ann, otto] = [await w.bot("Ann"), await w.bot("Otto")];
	const room = await makeRoom("Trip", [ann, otto]);
	await scripted(ann, [
		callAnswer("codemode", {
			code: 'return await tools.shixu__blocklings__profile__make_bot({ name: "Maps", purpose: "Finds the way." })',
		}),
		"Maps is here.",
		callAnswer("codemode", { code: 'return await tools.shixu__blocklings__profile__remove_bot({ name: "Maps" })' }),
		"Maps is gone.",
	]);
	await say(room, "Make a bot for maps");
	await shows(room, [ann, otto], "Maps is here.");
	const now = () =>
		w.as(async (ctx) => {
			const hub = await ctx.get(Hub, {});
			const bots = (await until(hub.bots, () => true, ctx)).rows;
			const { members } = (await until(hub.rooms, () => true, ctx)).rows[0]!;
			return { bots: bots.map((bot) => bot.name).sort(), members: members.length };
		});
	assert.deepEqual(
		await now(),
		{ bots: ["Ann", "Maps", "Otto"], members: 3 },
		JSON.stringify(told(await w.hears(seat(room, ann), "Maps is here."))),
	);
	const allow = { ...DEFAULT_SETTINGS.defaults, approvals: "allow" as const };
	await w.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		const { defaults } = await until(hub.settings, () => true, ctx);
		await hub.setSettings({ ...DEFAULT_SETTINGS, defaults: { ...defaults, approvals: allow.approvals } }, ctx);
	});
	await say(room, "Remove Maps");
	await shows(room, [ann, otto], "Maps is gone.");
	assert.deepEqual(await now(), { bots: ["Ann", "Otto"], members: 2 });
});
