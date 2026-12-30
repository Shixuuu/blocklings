// Dictation, with the test in the phone's place: who may ask and say, and what reaches which bot.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { Hub } from "../contract.ts";
import { TALK_KEY, TALK_PATH, Talk } from "../talk/contract.ts";
import { WIDGET_KEY, Widgets } from "../widgets/contract.ts";
import { context, told, type World, world } from "./world.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

const ID = "0f0e0d0c-0b0a-4908-8706-050403020100";

async function phoneOf({ server: { host, port }, me: { person } }: World) {
	const device = { person, name: "", provider: "test", subject: "phone", label: "Phone", kind: "device" as const };
	const { signIn } = await host.root(async (ctx) => (await ctx.get(SignIns, {})).issue(device, ctx), context);
	const principal = { kind: "person", person, name: "Ann", signIn } as const;
	const pair = async (was: string) =>
		(await host.root(async (ctx) => (await ctx.get(Talk, {})).pair({ was }, ctx), context, { principal })).key;
	const widget = await host.root(
		async (ctx) => (await ctx.get(Widgets, {})).pair({ device: "", was: "" }, ctx),
		context,
		{ principal },
	);
	const key = await pair("");
	const at = `http://127.0.0.1:${port}${TALK_PATH}`;
	return {
		key,
		pair,
		widgetKey: widget.key,
		bots: (given = key) => fetch(`${at}/bots`, { headers: { [TALK_KEY]: given } }),
		say: (body: unknown, headers: Record<string, string> = { [TALK_KEY]: key }) =>
			fetch(`${at}/say`, {
				method: "POST",
				headers: { "content-type": "application/json", ...headers },
				body: JSON.stringify(body),
			}),
		signOut: () => host.root(async (ctx) => (await ctx.get(SignIns, {})).revoke({ person, signIn }, ctx), context),
	};
}

it("lets a phone in by its own key alone, until it is signed out", async () => {
	w = await world(["Hello."]);
	const bot = await w.bot("Otto");
	const phone = await phoneOf(w);
	const said = { id: ID, bot: bot.id, text: "Psst" };
	assert.equal((await phone.say(said, {})).status, 401, "no key");
	assert.equal((await phone.say(said, { [TALK_KEY]: phone.widgetKey })).status, 401, "a widget's key");
	assert.equal((await phone.say(said, { [WIDGET_KEY]: phone.key })).status, 401);
	assert.equal((await phone.bots("")).status, 401);

	const next = await phone.pair(phone.key);
	assert.equal((await phone.bots()).status, 401, "a new key ends the one before");
	assert.equal((await phone.bots(next)).status, 200);
	await phone.signOut();
	assert.equal((await phone.say(said, { [TALK_KEY]: next })).status, 401, "signed out");
});

it("lists the bots, the Chief first in line", async () => {
	w = await world(["Hello."]);
	const phone = await phoneOf(w);
	assert.deepEqual(await (await phone.bots()).json(), { first: "", bots: [] });
	assert.equal((await phone.say({ id: ID, bot: "x", text: "Anyone?" })).status, 404, "nobody to say it to");
	const otto = await w.bot("Otto");
	const ann = await w.bot("Ann");
	const look = ({ id, name, piece, tint }: typeof otto) => ({ id, name, piece, tint });
	assert.deepEqual(await (await phone.bots()).json(), { first: otto.id, bots: [look(otto), look(ann)] });
	await w.as(async (ctx) => (await ctx.get(Hub, {})).setChief({ id: ann.id, on: true }, ctx));
	assert.equal(((await (await phone.bots()).json()) as { first: string }).first, ann.id);
});

it("says it once in the bot's chat, as the person, with the picture as a file", async () => {
	w = await world(["Noted."]);
	const otto = await w.bot("Otto");
	const ann = await w.bot("Ann");
	const phone = await phoneOf(w);
	const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
	const said = { id: ID, bot: ann.id, text: "Back up the key", picture: jpeg.toString("base64") };
	const answers = [await phone.say(said), await phone.say(said)];
	for (const answer of answers) {
		assert.equal(answer.status, 200);
		assert.deepEqual(await answer.json(), { bot: ann.id, name: "Ann" });
	}
	const path = join(process.env.BLOCKLINGS_DATA!, "dictated", `${ID}.jpg`);
	assert.deepEqual(await readFile(path), jpeg);
	await w.hears(ann.session, "Back up the key");
	const chat = told(await w.hears(ann.session, "Noted."));
	const mine = chat.filter((line) => line.includes("Back up the key"));
	assert.equal(mine.length, 1, "sent twice, said once");
	assert.ok(mine[0]!.includes(path));
	assert.match(mine[0]!, /kind="person"/);

	const other = "1f0e0d0c-0b0a-4908-8706-050403020100";
	const gone = await phone.say({ id: other, bot: "removed", text: "Still there?", picture: "bm90IGEganBlZw==" });
	assert.deepEqual(await gone.json(), { bot: otto.id, name: "Otto" }, "a bot that is gone: the first");
	await w.hears(otto.session, "Still there?");
	assert.ok(!existsSync(join(process.env.BLOCKLINGS_DATA!, "dictated", `${other}.jpg`)), "no JPEG");

	assert.equal((await phone.say({ ...said, id: "../../etc/x" })).status, 400);
	assert.equal((await phone.say({ ...said, text: "" })).status, 400);
});
