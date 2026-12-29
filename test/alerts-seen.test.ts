// Notifications a person needs not: what they look at, and phones that are theirs no more.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { uuidv7 } from "@earendil-works/pi-roam/v1";
import { Alerts, Looking } from "../alerts/contract.ts";
import { Hub } from "../contract.ts";
import { type AlertWorld, alertWorld, settle } from "./alert-world.ts";

let w: AlertWorld;
afterEach(() => w?.close());

it("says nothing about a chat that is before the person's eyes, and tells of a room", async () => {
	w = await alertWorld(["Kyoto."]);
	const phone = w.phone("one");
	await w.subscribe(phone);
	const ann = await w.bot("Ann");
	const otto = await w.bot("Otto");
	const { id } = await w.as(async (ctx) =>
		(await ctx.get(Hub, {})).makeRoom({ name: "Trip", bots: [ann.id, otto.id], lead: ann.id }, ctx),
	);
	await settle();
	const before = phone.got.length;
	await w.as(async (ctx) => {
		await ctx.get(Looking, { at: `/-/bot/${ann.id}` });
		await w.say(ann.session, "Where to?");
		await w.hears(ann.session, "Kyoto.");
		await new Promise((resolve) => setTimeout(resolve, 5000));
	});
	assert.equal(phone.got.length, before);
	await w.as(async (ctx) => (await ctx.get(Hub, {})).say({ room: id, text: "And you?" }, ctx));
	const told = await phone.next(before);
	assert.deepEqual([told.title, told.body], ["Trip", "Ann: Kyoto."]);
	// Once: the bot answered in its own chat, for the room.
	await new Promise((resolve) => setTimeout(resolve, 5000));
	assert.equal(phone.got.length, before + 1);
});

it("forgets a phone that is gone, and one whose sign-in ended", async () => {
	w = await alertWorld(["Hello"]);
	const [gone, moved] = [w.phone("gone"), w.phone("moved")];
	const first = await w.subscribe(gone);
	gone.remove();
	await assert.rejects(
		w.as(async (ctx) => (await ctx.get(Alerts, {})).test({ id: first }, ctx)),
		/no longer takes notifications/,
	);
	assert.deepEqual(await w.devices(), []);

	const again = await w.subscribe(moved);
	const newer = await w.subscribe(w.phone("newer"), { was: again });
	assert.deepEqual(await w.devices(), [newer], "one phone at a new address");
	await w.subscribe(w.phone("lost"), { signIn: uuidv7() });
	await settle();
	assert.deepEqual(await w.devices(), [newer]);
});
