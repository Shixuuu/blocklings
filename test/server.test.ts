// Bots on a real server with a scripted model, driven through the hub as the owner's page does.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { NO_KIND, ThingsList, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { callAnswer, within } from "@earendil-works/pi-roam/v1/testing";
import { Hub } from "../contract.ts";
import { dayOf } from "../memory.ts";
import { type World, world } from "./world.ts";

let w: World;
afterEach(() => w?.close());

it("gives a bot what it needs from Pi and nothing of the machine", async () => {
	w = await world(["Hello."]);
	const bot = await w.bot("Tess");
	const kinds = await w.as(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: bot.session as WorkspaceId, kind: NO_KIND, from: "" });
		const { rows } = await until(list.list, () => true, within("the things", ctx));
		return rows.map((row) => row.kind).sort();
	});
	assert.deepEqual(kinds, [
		"pi.context.tools",
		"pi.harness.codemode",
		"pi.sessions.agent",
		"pi.subagents.tools",
		"pi.test-model-provider.faux",
		"pi.tools.coding",
		"shixu.blocklings.profile",
	]);
});

it("answers in its chat and notes what it learned in its own folder", async () => {
	w = await world([callAnswer("remember", { claim: "Likes tea", source: "you" }), "Noted that."]);
	const bot = await w.bot("Tess", "Keeps notes.");
	await w.say(bot.session, "I like tea");
	const _view = await w.hears(bot.session, "Noted that.");
	const log = await readFile(join(w.folder, "bots/tess/01_capture", `${dayOf(new Date())}.md`), "utf8");
	assert.match(log, /Likes tea \(you\)/);
});

it("greets first, with a mark in place of the plugin's own words", async () => {
	w = await world(["Hi, I'm Tess. What should I take care of?"]);
	const bot = await w.bot("Tess");
	await w.as(async (ctx) => (await ctx.get(Hub, {})).greet({ id: bot.id }, ctx));
	const view = await w.hears(bot.session, "What should I take care of?");
	assert.ok(view);
});
