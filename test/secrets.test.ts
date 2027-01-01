// Secrets: a page and a bot see a name and its sites, never the value, and only the bots chosen get it.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { Request, RequestInbox, until, withTicks } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { Hub } from "../contract.ts";
import { sitesOf } from "../secret-names.ts";
import { told, type World, world } from "./world.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

it("takes sites as people type them and refuses what is none", () => {
	assert.deepEqual(sitesOf(["https://API.Example.com/v1/users", " api.example.com ", "example.org:8443"]), [
		"api.example.com",
		"example.org",
	]);
	for (const wrong of ["localhost", "example", "*.example.com", "10.0.0.1", ""])
		assert.throws(() => sitesOf([wrong]), wrong);
});

it("keeps a value out of all a page can read", async () => {
	w = await world(["Hello."]);
	const bot = await w.bot("Tess");
	const seen = await w.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		const saved = await hub.saveSecret({ name: "SHOP_KEY", sites: ["api.shop.com"], value: "s3cret-value" }, ctx);
		await hub.setSecretBots({ id: saved.id, bots: [bot.id] }, ctx);
		return until(hub.secrets, (list) => list.some((secret) => secret.bots.length === 1), ctx);
	});
	assert.deepEqual(
		seen.map(({ name, sites, bots }) => ({ name, sites, bots })),
		[{ name: "SHOP_KEY", sites: ["api.shop.com"], bots: [bot.id] }],
	);
	assert.ok(!JSON.stringify(seen).includes("s3cret-value"));
	await assert.rejects(
		w.as(async (ctx) =>
			(await ctx.get(Hub, {})).saveSecret({ name: "PATH", sites: ["api.shop.com"], value: "x" }, ctx),
		),
	);
});

const asks = (sites: string[]) => callAnswer("ask_secret", { name: "SHOP_KEY", sites, reason: "To look up orders." });
/** The one request that waits for the person. */
const asked = () =>
	w!.as(async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		await until(inbox.revision, () => true, ctx);
		for (let tries = 0; tries < 100; tries++) {
			const { rows } = await inbox.actionablePage({ limit: 10 }, ctx);
			if (rows[0] !== undefined) return rows[0];
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		throw new Error("Nobody was asked.");
	});
const responds = (request: string, answer: { saved: boolean } | undefined) =>
	w!.as(async (ctx) => {
		const respond = withTicks(await ctx.get(Request, { request } as never), "respond")!;
		await (answer === undefined ? respond.decline({}, ctx) : respond.answer({ answer }, ctx));
	});

it("asks for one on a card, and keeps its value out of the request and the chat", async () => {
	w = await world([asks(["https://api.shop.com/v1"]), "It is there."]);
	const bot = await w.bot("Tess");
	await w.say(bot.session, "Look up my orders");
	const card = await asked();
	assert.deepEqual(card.input, {
		...{ botId: bot.id, bot: "Tess", name: "SHOP_KEY", sites: ["api.shop.com"], reason: "To look up orders." },
	});
	// As the form does it.
	await w.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		const { id } = await hub.saveSecret({ name: "SHOP_KEY", sites: ["api.shop.com"], value: "s3cret-value" }, ctx);
		await hub.setSecretBots({ id, bots: [bot.id] }, ctx);
	});
	await responds(card.request, { saved: true });
	const chat = await w.hears(bot.session, "It is there.");
	assert.match(told(chat).join("\n"), /Saved and kept private\./);
	assert.ok(!JSON.stringify(chat).includes("s3cret-value"));
	const after = await w.as(async (ctx) =>
		withTicks(await ctx.get(Request, { request: card.request } as never), "view")!.read({}, ctx),
	);
	assert.ok(!JSON.stringify(after).includes("s3cret-value"));
});

it("says so when the person saves none, declines, or couldn't have saved it", async () => {
	w = await world([
		asks(["api.shop.com"]),
		"No key.",
		asks(["api.shop.com"]),
		"Still none.",
		asks(["localhost"]),
		"Not a site.",
	]);
	const bot = await w.bot("Tess");
	for (const [answer, words] of [
		[{ saved: false }, "No key."],
		[undefined, "Still none."],
	] as const) {
		await w.say(bot.session, "Look up my orders");
		await responds((await asked()).request, answer);
		const chat = told(await w.hears(bot.session, words)).join("\n");
		assert.match(chat, /Not saved\./);
		assert.doesNotMatch(chat, /Saved and kept/);
	}
	await w.say(bot.session, "Look on this machine");
	assert.match(told(await w.hears(bot.session, "Not a site.")).join("\n"), /“localhost” isn't a site's name/);
});
