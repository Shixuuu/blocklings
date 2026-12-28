// Bots on a real server with a scripted model, driven through the hub as the owner's page does.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { idOf, NO_KIND, ThingsList, until, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, within } from "@earendil-works/pi-roam/v1/testing";
import { Hub } from "../contract.ts";
import { dayOf } from "../memory.ts";
import { DEFAULT_SETTINGS } from "../model.ts";
import { context, type World, world } from "./world.ts";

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

/** What a session thinks with. */
const thinksWith = (session: string) =>
	w.as(async (ctx) => {
		const workspace = session as WorkspaceId;
		const agents = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "here" });
		const found = await until(agents.list, ({ rows }) => rows.length > 0, within("its agent", ctx));
		const agent = idOf(AgentKind, found.rows[0]!)!;
		const held = withTicks(await ctx.get(AgentKind.contract, { workspace, thing: agent }), "read")!;
		return (await until(held.model, () => true, ctx))?.thinking;
	});

it("thinks with the model chosen as it was made, and with everyone's once that is taken back", async () => {
	w = await world(["Hello."]);
	const made = { name: "Tess", piece: "T", tint: "violet", purpose: "" } as const;
	const bot = await w.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		const { defaults } = (await until(hub.settings, () => true, ctx)) as typeof DEFAULT_SETTINGS;
		return hub.makeBot({ ...made, own: { model: { ...defaults.model!, thinking: "high" } } }, ctx);
	});
	assert.equal(bot.own.model?.thinking, "high");
	assert.equal(await thinksWith(bot.session), "high");
	await w.as(async (ctx) => (await ctx.get(Hub, {})).changeBot({ id: bot.id, own: {} }, ctx));
	assert.equal(await thinksWith(bot.session), "off");
});

it(
	"opens a link of a page on this machine in its browser, and only one that is on the web",
	{
		skip: process.platform !== "linux",
	},
	async () => {
		w = await world(["Hello."]);
		// In place of the real one: a test opens nothing on anyone's desktop.
		const opener = join(w.folder, "../bin");
		await mkdir(opener);
		await writeFile(join(opener, "xdg-open"), `#!/bin/sh\necho "$1" >> "${opener}/opened"\n`, { mode: 0o755 });
		const { PATH, DISPLAY } = process.env;
		Object.assign(process.env, { PATH: `${opener}:${PATH}`, DISPLAY: ":9" });
		try {
			await w.as(async (ctx) => {
				const hub = await ctx.get(Hub, {});
				assert.deepEqual(await hub.openLink({ url: "https://a.example/" }, ctx), { opened: true });
				await assert.rejects(hub.openLink({ url: "file:///etc/passwd" }, ctx));
			});
			assert.equal(await readFile(join(opener, "opened"), "utf8"), "https://a.example/\n");
		} finally {
			process.env.PATH = PATH;
			if (DISPLAY === undefined) delete process.env.DISPLAY;
			else process.env.DISPLAY = DISPLAY;
		}
	},
);

it("thinks with Pi's own default model, not with the first on offer", async () => {
	w = await world(["Hello."]);
	const pi = await w.server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const thinking = await w.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		const { defaults } = (await until(hub.settings, () => true, ctx)) as typeof DEFAULT_SETTINGS;
		await hub.setSettings({ ...DEFAULT_SETTINGS, defaults: { ...defaults, model: null } }, ctx);
		const offered = defaults.model!;

		const list = await ctx.get(ThingsList, { workspace: pi, kind: SessionDefaultsKind.name, from: "here" });
		const { rows } = await until(list.list, ({ rows }) => rows.length > 0, within("Pi's defaults", ctx));
		const thing = idOf(SessionDefaultsKind, rows[0]!)!;
		const own = withTicks(await ctx.get(SessionDefaultsKind.contract, { workspace: pi, thing }), "edit")!;
		await own.setFields({ model: { ...offered, thinking: "high" } }, ctx);

		const made = { name: "Tess", piece: "T", tint: "violet", purpose: "" } as const;
		const bot = await hub.makeBot({ ...made, model: { ...offered, thinking: "low" } }, ctx);
		const workspace = bot.session as WorkspaceId;
		const agents = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "here" });
		const found = await until(agents.list, ({ rows }) => rows.length > 0, within("its agent", ctx));
		const agent = idOf(AgentKind, found.rows[0]!)!;
		const held = withTicks(await ctx.get(AgentKind.contract, { workspace, thing: agent }), "read")!;
		return (await until(held.model, () => true, ctx))?.thinking;
	});
	assert.equal(thinking, "high");
});
