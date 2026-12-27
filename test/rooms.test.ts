// A room: who answers, bots bringing each other in, and the pause that keeps them from talking for ever.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { Hub, RoomChat } from "../contract.ts";
import { mentioned } from "../rooms.ts";
import { type World, world } from "./world.ts";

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
});

const room = async () => {
	const ann = await w.bot("Ann");
	const otto = await w.bot("Otto");
	return w.as(async (ctx) =>
		(await ctx.get(Hub, {})).makeRoom({ name: "Trip", bots: [ann.id, otto.id], lead: ann.id }, ctx),
	);
};
const settles = (id: string, state: string) =>
	w.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		await until(
			hub.rooms,
			({ rows }) => rows.some((row) => row.id === id && row.state === state && row.seq > 1),
			within(state, ctx),
		);
		const { messages } = await ctx.get(RoomChat, { room: id });
		return (await until(messages, () => true, ctx)).rows.toReversed().map(({ name, text }) => `${name}: ${text}`);
	});

it("lets the lead answer, and nobody else unasked", async () => {
	w = await world(["Kyoto."]);
	const { id } = await room();
	await w.as(async (ctx) => (await ctx.get(Hub, {})).say({ room: id, text: "Where to?" }, ctx));
	assert.deepEqual(await settles(id, "idle"), ["You: Where to?", "Ann: Kyoto."]);
});

it("pauses bots that keep bringing each other in, until a person continues", async () => {
	w = await world(["@Otto and @Ann, what do you think?"]);
	const { id } = await room();
	await w.as(async (ctx) => (await ctx.get(Hub, {})).say({ room: id, text: "@Otto start" }, ctx));
	const said = await settles(id, "paused");
	assert.equal(said.length, 4, "one answer a round, three rounds");
	await w.as(async (ctx) => (await ctx.get(Hub, {})).continueRoom({ id }, ctx));
	await w.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		await until(hub.rooms, ({ rows }) => rows[0]!.seq >= 5, within("one more", ctx));
	});
});
