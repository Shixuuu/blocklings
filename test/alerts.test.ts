// Notifications from end to end: a real Pi, its bots, and a phone that reads what a push service brings it.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { Request, type SessionId } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { Alerts } from "../alerts/contract.ts";
import { ActionApproval, Hub } from "../contract.ts";
import { type AlertWorld, alertWorld, settle } from "./alert-world.ts";
import { context } from "./world.ts";

let w: AlertWorld;
afterEach(() => w?.close());

it("tells a phone what a bot answered, and where to read it", async () => {
	w = await alertWorld(["Your **flight** is at nine."]);
	const phone = w.phone("one");
	const id = await w.subscribe(phone);
	await w.as(async (ctx) => (await ctx.get(Alerts, {})).test({ id }, ctx));
	assert.equal((await phone.next(0)).title, "Pi");
	const key = await w.as(async (ctx) => (await (await ctx.get(Alerts, {})).key.watch(ctx)).value);
	assert.equal(phone.by(), key, "signed with the key the phone subscribed with");

	const bot = await w.bot("Ann");
	await settle();
	await w.say(bot.session, "When?");
	const told = await phone.next(1);
	assert.deepEqual(
		[told.title, told.body, told.path],
		["Ann", "Your flight is at nine.", `/-/bot/${bot.id}?app=shixu.blocklings.bots`],
	);
});

it("tells of a side chat by its name, and opens it", async () => {
	w = await alertWorld(["Kyoto."]);
	const phone = w.phone("one");
	await w.subscribe(phone);
	const bot = await w.bot("Ann");
	const side = await w.as(async (ctx) => (await ctx.get(Hub, {})).makeSide({ bot: bot.id }, ctx));
	await settle();
	await w.say(side.session, "Where to?");
	const told = await phone.next(0);
	assert.match(told.title, /^Ann: ./);
	assert.deepEqual([told.body, told.path], ["Kyoto.", `/-/side/${side.id}?app=shixu.blocklings.bots`]);
});

it("tells of what waits for an answer, until it has one", async () => {
	w = await alertWorld(["Hello"]);
	const phone = w.phone("one");
	await w.subscribe(phone, { kind: "android" });
	const ann = await w.bot("Ann");
	await settle();
	const before = phone.got.length;
	const input = { bot: "Ann", app: "Gmail", tool: "send", action: "send message", details: "", always: true };
	const request = await w.server.host.root(async (ctx) => {
		const session = ann.session as SessionId;
		const things = await ctx.get(Things, {});
		const by = { kind: "agent", session } as const;
		const raised = await things.raise(
			{ type: ActionApproval.name, input, why: "To answer Ada.", workspace: session, by },
			ctx,
		);
		return raised.request;
	}, context);
	const told = await phone.next(before);
	assert.deepEqual([told.title, told.body], ["Ann", "Ann wants to use Gmail: send message"]);
	assert.match(told.path, new RegExp(ann.id));
	await w.as(async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow: "no" } }, ctx));
	assert.equal((await phone.next(before + 1)).seen, told.tag, "answered elsewhere, so it goes from the phone");
});
