// Secrets: a page and a bot see a name and its sites, never the value, and only the bots chosen get it.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { until } from "@earendil-works/pi-roam/v1";
import { Hub } from "../contract.ts";
import { sitesOf } from "../secrets.ts";
import { type World, world } from "./world.ts";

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
