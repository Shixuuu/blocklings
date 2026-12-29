// Group chats: who the person's words go to, and bots writing to each other over Pi Roam's agent to agent, shown there.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { RolePlaces, type SessionId, until, Workspace, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { setSessionInbox } from "@earendil-works/pi-roam/v1/server/agent-to-agent";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { Hub, RoomChat } from "../contract.ts";
import { type Bot, DEFAULT_SETTINGS, type Room, type RoomMessage } from "../model.ts";
import { messageNow, messageV2, roomNow, roomV2, settingsNow } from "../model-before.ts";
import { Store } from "../own.server.ts";
import { isThere, makeBotSession } from "../places.ts";
import { SEND } from "../prompt.ts";
import { earlier, mentioned, saysNothing, settleRoom } from "../rooms.ts";
import { placeOf } from "../turns.ts";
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
			...{ from, name, to, own: false, text },
		});
		const said = [
			line("", "You", ["o"], "Where to?"),
			line("o", "Otto", [], "Kyoto."),
			line("o", "Otto", ["a"], "Trains?"),
		];
		assert.match(
			earlier(said, "a", members, "Trip"),
			/\nThe person to Otto: Where to\?\n\nOtto: Kyoto\.\n\n\[Now, to you\]\n$/,
		);
		assert.equal(earlier(said.slice(1), "o", members, "Trip"), "");
	});
	it("takes a dash for nothing to say", () => {
		for (const text of ["-", " — ", "`-`", ""]) assert.ok(saysNothing(text), text);
		assert.ok(!saysNothing("- Kyoto"));
	});
});

describe("where a turn belongs", () => {
	const bot = (id: string) => ({ id, session: `${id}-chat`, background: `${id}-background` }) as Bot;
	const room = (id: string, at: number, ...ids: string[]) =>
		({ id, last: { at, text: "" }, members: ids.map((one) => ({ bot: one })) }) as unknown as Room;
	const all = { bots: ["a", "o", "t"].map(bot), rooms: [room("r", 1, "a", "o"), room("q", 2, "a", "t")], sides: [] };
	const sent = (at: number, from: string, to: string, own = false, where = "r") =>
		({ id: `${at}`, room: where, seq: at, at, from, name: from, to: [to], own, text: "" }) as unknown as RoomMessage;
	const byBot = (id: string) => ({ kind: "bot", session: `${id}-chat` }) as const;
	const inRoom = (id: string) => ({ kind: "room", room: id }) as const;
	it("is the bot's own chat when nothing came from elsewhere, or from a room it is not in", () => {
		assert.equal(placeOf(all, "a", [], []), "");
		assert.equal(placeOf(all, "o", [inRoom("q")], []), "");
	});
	it("is the room the person spoke in, also when they add a word in the bot's own chat", () => {
		assert.equal(placeOf(all, "a", [inRoom("r")], []), "r");
	});
	it("is the room another bot wrote in", () => {
		assert.equal(placeOf(all, "o", [byBot("a")], [sent(1, "a", "o")]), "r");
		assert.equal(placeOf(all, "a", [byBot("t")], [sent(1, "o", "a"), sent(2, "t", "a", false, "q")]), "q");
	});
	it("is the bot's own chat for a reply to what it asked from there, and the room again after that", () => {
		const asked = [sent(1, "a", "o", true), sent(2, "o", "a")];
		assert.equal(placeOf(all, "a", [byBot("o")], asked), "");
		assert.equal(placeOf(all, "o", [byBot("a")], asked), "r");
		assert.equal(placeOf(all, "a", [byBot("o")], [...asked, sent(3, "o", "a")]), "r");
		assert.equal(placeOf(all, "a", [inRoom("r"), byBot("o")], asked), "r");
	});
});

it("reads what an earlier version stored", () => {
	const last = { at: 5, text: "Hi" };
	const room = { id: "r", name: "Trip", members: [], lead: "a", createdAt: 1, seq: 4, last };
	const members = [
		{ bot: "a", session: "s", seen: 3 },
		{ bot: "o", session: "", seen: 0 },
	];
	const old = { ...room, members, round: 2, state: "paused", turns: ["a"], next: [], asked: null };
	const now = [
		{ bot: "a", turn: false, seen: 3 },
		{ bot: "o", turn: false, seen: 0 },
	];
	assert.deepEqual(roomNow(roomV2(old)), { ...room, members: now, told: 4, seats: ["s"] });
	const message = { id: "m", room: "r", seq: 1, from: "a", name: "Ann", text: "Hi", at: 5 };
	assert.deepEqual(messageNow(messageV2(message)), { ...message, to: [], own: false });
	assert.deepEqual(settingsNow({ ...DEFAULT_SETTINGS, roomRounds: 3 } as never), DEFAULT_SETTINGS);
});

const makeRoom = (name: string, bots: readonly Bot[]) =>
	w.as(async (ctx) =>
		(await ctx.get(Hub, {})).makeRoom({ name, bots: bots.map((bot) => bot.id), lead: bots[0]!.id }, ctx),
	);
const say = (room: Room, text: string) =>
	w.as(async (ctx) => (await ctx.get(Hub, {})).say({ room: room.id, text }, ctx));

/** Waits until `text` is shown in a room; all of it then, as "from > to: text". */
const shows = (room: Room, bots: readonly Bot[], text: string) =>
	w.as(async (ctx) => {
		const { messages } = await ctx.get(RoomChat, { room: room.id });
		const has = ({ rows }: { rows: readonly RoomMessage[] }) => rows.some((row) => row.text.includes(text));
		const { rows } = await until(messages, has, within(`"${text}"`, ctx));
		const nameOf = (id: string) => bots.find((bot) => bot.id === id)?.name;
		return rows.toReversed().map(({ name, to, text: said }) => `${[name, ...to.map(nameOf)].join(" > ")}: ${said}`);
	});

const attention = (bot: Bot, is: string) =>
	w.as(async (ctx) => {
		const { activity } = await ctx.get(Workspace, { workspace: bot.session as WorkspaceId });
		await until(activity!, (now) => now.attention === is, within(`${bot.name} ${is}`, ctx));
	});
const atWork = (bot: Bot) => attention(bot, "working");
const idle = (bot: Bot) => attention(bot, "none");
/** Waits until a room has exactly the chats of `ids` at work for it. */
const turns = (room: Room, ids: readonly string[]) =>
	w.as(async (ctx) => {
		const { rooms } = await ctx.get(Hub, {});
		const has = ({ rows }: { rows: readonly Room[] }) => {
			const { members } = rows.find(({ id }) => id === room.id)!;
			return (
				members
					.filter(({ turn }) => turn)
					.map(({ bot }) => bot)
					.join() === ids.join()
			);
		};
		await until(rooms, has, within("whose turn it is", ctx));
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
	const heard = await w.hears(bots[1]!.session, "how?");
	assert.match(told(heard).join("\n"), /The person to Ann: Where to\?\n\nAnn: Kyoto\./);
});

it("works in the bot's own chat, the one place it has, and keeps what is said there alone out of the room", async () => {
	w = await world(["Kyoto."]);
	const bots = [await w.bot("Ann"), await w.bot("Otto")];
	const [ann] = bots as [Bot, Bot];
	const sessions = () =>
		w.as(async (ctx) => {
			const places = await ctx.get(RolePlaces, {
				...{ under: ann.place as WorkspaceId, kind: SessionWorkspace.name },
				...{ containers: false, makes: "", activity: false },
			});
			return (await until(places.list, () => true, ctx)).rows.length;
		});
	const before = await sessions();
	const room = await makeRoom("Trip", bots);
	assert.equal(await sessions(), before);
	await w.say(ann.session, "Between us: where to?");
	await w.hears(ann.session, "Kyoto.");
	await say(room, "And for the group?");
	assert.deepEqual(await shows(room, bots, "Kyoto."), ["You > Ann: And for the group?", "Ann: Kyoto."]);
	const chat = told(await w.hears(ann.session, "And for the group?")).join("\n");
	assert.match(chat, /Between us[\s\S]*\[The person, in the group chat Trip\]\nAnd for the group\?/);
	await w.say(ann.session, "Just us again");
	await w.hears(ann.session, "Just us again");
	await idle(ann);
	assert.equal((await shows(room, bots, "Kyoto.")).length, 2);
});

it("tells a bot what the person said in the group with the next message from another bot", async () => {
	w = await world(["Hello."]);
	const bots = [await w.bot("Ann"), await w.bot("Otto")];
	const [ann, otto] = bots as [Bot, Bot];
	const room = await makeRoom("Trip", bots);
	await scripted(ann, [writesTo(otto.session, "Find a train."), "Asked Otto."]);
	await scripted(otto, ["The 9:15."]);
	await say(room, "Nothing before nine");
	const said = await shows(room, bots, "The 9:15.");
	assert.ok(said.includes("Ann > Otto: Find a train."), said.join("\n"));
	const heard = told(await w.hears(otto.session, "The 9:15.")).join("\n");
	assert.match(heard, /The person to Ann: Nothing before nine\n\n\[Now, to you\]\nFind a train\./);
});

it("stops what a bot does for the room, and leaves what it does for the person alone", async () => {
	w = await world(["Hello."]);
	const bots = [await w.bot("Ann"), await w.bot("Otto")];
	const [ann, otto] = bots as [Bot, Bot];
	const room = await makeRoom("Trip", bots);
	await scripted(ann, [callAnswer("bash", { command: "sleep 5" }), "Slept."]);
	await scripted(otto, [callAnswer("bash", { command: "sleep 60" }), "Never said."]);
	await w.say(ann.session, "Sleep a while");
	await say(room, "@Otto sleep");
	await atWork(ann);
	await atWork(otto);
	await turns(room, [otto.id]);
	// Said while it is at something else, it has an answer of its own, after.
	await say(room, "@Ann and then?");
	await w.as(async (ctx) => (await ctx.get(Hub, {})).stopRoom({ id: room.id }, ctx));
	await idle(otto);
	await w.hears(ann.session, "Slept.");
	const said = await shows(room, bots, "Slept.");
	assert.deepEqual(said, ["You > Otto: @Otto sleep", "You > Ann: @Ann and then?", "Ann: Slept."]);
});

it("takes back what it showed of a message that went nowhere", async () => {
	w = await world(["Hello."]);
	const bots = [await w.bot("Ann"), await w.bot("Otto")];
	const [ann, otto] = bots as [Bot, Bot];
	const room = await makeRoom("Trip", bots);
	await scripted(ann, [writesTo(otto.session, "Psst"), "Couldn't."]);
	await w.server.host.root(async (ctx) => setSessionInbox(otto.session as SessionId, "replies", ctx), context);
	await say(room, "Ask Otto");
	assert.deepEqual(await shows(room, bots, "Couldn't."), ["You > Ann: Ask Otto", "Ann: Couldn't."]);
});

it("archives the sessions an earlier version gave a room's bots, once", async () => {
	w = await world(["Hello."]);
	const bots = [await w.bot("Ann"), await w.bot("Otto")];
	const [ann] = bots as [Bot, Bot];
	const room = await makeRoom("Trip", bots);
	const seat = await w.server.host.root(async (ctx) => {
		const made = await makeBotSession({ place: ann.place, name: "Ann in Trip", model: null, bot: ann.id }, ctx);
		const store = await ctx.get(Store, {});
		await store.patchRoom({ id: room.id, set: { seats: [made] } }, ctx);
		assert.ok(await isThere(made, ctx));
		await settleRoom(store, room.id, ctx);
		assert.deepEqual((await store.read({}, ctx)).rooms[0]!.seats, []);
		assert.ok(!(await isThere(made, ctx)));
		return made;
	}, context);
	await w.as(async (ctx) => {
		const above = withTicks(await ctx.get(Workspace, { workspace: ann.place as WorkspaceId }), "move")!;
		await above.archiveWorkspace({ workspace: seat as unknown as WorkspaceId, archived: false }, ctx);
		assert.ok(
			(await until((await ctx.get(Workspace, { workspace: seat as unknown as WorkspaceId })).info, () => true, ctx))
				.present,
		);
	});
});

it("lets bots of one group chat write to each other, all of it shown, for as long as they go on", async () => {
	w = await world(["Hello."]);
	const bots = [await w.bot("Ann"), await w.bot("Otto")];
	const [ann, otto] = bots as [Bot, Bot];
	const room = await makeRoom("Trip", bots);
	const turns = [1, 2, 3, 4, 5, 6];
	await scripted(
		ann,
		turns.flatMap((n) => [writesTo(otto.session, `Question ${n}`), n === 6 ? "All settled." : "-"]),
	);
	await scripted(
		otto,
		turns.flatMap((n) => [writesTo(ann.session, `Reply ${n}`), "-"]),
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
	await scripted(ann, [writesTo(otto.session, "Which train?"), "I asked Otto.", "Otto says the 9:15."]);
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
	await scripted(ann, [writesTo(tess.session, "Psst"), "Couldn't."]);
	await say(trip, "Write to Tess");
	await shows(trip, [ann, otto, tess], "Couldn't.");
	const heard = told(await w.hears(ann.session, "Couldn't.")).join("\n");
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
		JSON.stringify(told(await w.hears(ann.session, "Maps is here."))),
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
