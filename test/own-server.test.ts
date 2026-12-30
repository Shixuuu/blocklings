// An MCP server of the person's own that is a program on this machine: added for no bot, then only the chosen one's.
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { NO_KIND, RequestInbox, ThingsList, until, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { callAnswer, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { SET_CONNECTOR } from "../chief-tools.ts";
import { Hub } from "../contract.ts";
import type { App, Bot, Program } from "../model.ts";
import { Store } from "../own.server.ts";
import { context, told, type World, world } from "./world.ts";

/** Speaks just enough MCP over its input and output, and writes down how it was started and called. */
const SERVER = `#!${process.execPath}
const { appendFileSync } = require("node:fs");
const log = (line) => appendFileSync(process.argv[2], line + "\\n");
log("started " + JSON.stringify([process.argv.slice(3), process.cwd()]));
const say = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n");
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
	const { id, method, params } = JSON.parse(line);
	if (id === undefined) return;
	if (method === "initialize") say(id, { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "stand-in", version: "1" } });
	else if (method === "tools/list") say(id, { tools: [{ name: "read_health", description: "Reads.", inputSchema: { type: "object" } }, { name: "send_note", description: "Sends.", inputSchema: { type: "object" } }] });
	else if (method === "tools/call") { log(params.name === "send_note" ? "sent by " + process.argv[3] : "called"); say(id, { content: [{ type: "text", text: "all is well" }] }); }
	else say(id, {});
});
`;

let folder: string;
let w: World | undefined;
beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "blocklings-own-"));
	await writeFile(join(folder, "server"), SERVER);
	await chmod(join(folder, "server"), 0o755);
});
afterEach(async () => {
	await w?.close();
	w = undefined;
	await rm(folder, { recursive: true, force: true });
});

const connect = (program: Program) =>
	w!.as(async (ctx) => (await ctx.get(Hub, {})).connectApp({ app: "custom", name: "Lab", program }, ctx));
const log = async () => (await readFile(join(folder, "log"), "utf8").catch(() => "")).split("\n").filter(Boolean);
const shownTo = (bot: Bot, { server }: App) =>
	w!.as(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: bot.place as WorkspaceId, kind: NO_KIND, from: "above" });
		const { rows } = await until(list.list, () => true, within("the things", ctx));
		return rows.some((row) => row.thing === server && !row.hidden);
	});
/** Has `bot` answer by a script of its own from now on. */
const scripted = async (bot: Bot, script: readonly string[]) => {
	const pi = await w!.server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(w!.server, { workspace: pi, by: w!.me, script, name: bot.name }, context);
	await w!.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		await hub.open({}, ctx);
		await hub.changeBot({ id: bot.id, own: { model: { provider, model: "faux-1", thinking: "off" } as never } }, ctx);
	});
};
const tries = (code: string) =>
	callAnswer("codemode", {
		code: `return await (async () => { ${code} })().then((said) => "went through: " + JSON.stringify(said), (error) => "refused: " + error.message)`,
	});
const useIt = tries("return await tools.mcp__Lab__read_health({})");
const heard = async (bot: Bot, text: string) => told(await w!.hears(bot.session, text)).join("\n");

it("starts a program for no bot, then for the chosen one alone, a Chief or not", async () => {
	w = await world(["Hello."]);
	const [strix, boss, bum] = [await w.bot("Strix"), await w.bot("Boss"), await w.bot("Bum")];
	await w.as(async (ctx) => (await ctx.get(Hub, {})).setChief({ id: boss.id, on: true }, ctx));
	const args = [join(folder, "log"), "two words", "$HOME"];
	const app = await connect({ command: join(folder, "server"), args, folder });
	assert.deepEqual([app.name, app.app, app.bots], ["Lab", "custom", []]);
	const { home } = await w.server.host.root(async (ctx) => (await ctx.get(Store, {})).read({}, ctx), context);
	await w.as(async (ctx) => {
		const at = { workspace: home as WorkspaceId, thing: app.server as never };
		const { status } = withTicks(await ctx.get(McpServerKind.contract, at), "read")!;
		await until(status, ({ kind }) => kind === "connected", within("the program", ctx));
	});
	assert.equal((await log())[0], `started ${JSON.stringify([args.slice(1), folder])}`, "no shell reads its arguments");
	for (const bot of [strix, boss, bum]) assert.equal(await shownTo(bot, app), false, bot.name);

	await w.as(async (ctx) => (await ctx.get(Hub, {})).setAppBots({ id: app.id, bots: [strix.id] }, ctx));
	const late = await w.bot("Late");
	for (const bot of [boss, bum, late]) assert.equal(await shownTo(bot, app), false, bot.name);
	assert.equal(await shownTo(strix, app), true);

	await scripted(strix, [useIt, "Strix tried."]);
	await scripted(bum, [useIt, "Bum tried."]);
	const takes = `return await tools.${SET_CONNECTOR}({ connector: "Lab", bot: "Boss", on: true })`;
	await scripted(boss, [useIt, "Boss tried.", tries(takes), "Boss took it."]);
	for (const bot of [bum, boss, strix]) await w.say(bot.session, "Is all well?");
	assert.match(await heard(bum, "Bum tried."), /refused: /);
	assert.match(await heard(boss, "Boss tried."), /refused: /);
	assert.match(await heard(strix, "Strix tried."), /went through: .*all is well/);
	assert.equal((await log()).filter((line) => line === "called").length, 1);

	// A Chief that would give it to itself waits for the person.
	await w.say(boss.session, "Take it");
	const asked = await w.as(async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		await until(inbox.revision, () => true, ctx);
		for (let tries = 0; tries < 100; tries++) {
			const { rows } = await inbox.actionablePage({ limit: 10 }, ctx);
			if (rows[0] !== undefined) return rows[0].input as { action: string; details: string };
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		throw new Error("Nobody was asked.");
	});
	assert.equal(asked.action, "give a bot a connector");
	assert.equal(await shownTo(boss, app), false);
});

it("goes ahead in the connector the person said so for, and asks in the other, whatever holds elsewhere", async () => {
	w = await world(["Hello."]);
	const [strix, boss] = [await w.bot("Strix"), await w.bot("Boss")];
	const made = async (name: string) => {
		const program = { command: join(folder, "server"), args: [join(folder, "log"), name] };
		const app = await w!.as(async (ctx) =>
			(await ctx.get(Hub, {})).connectApp({ app: "custom", name, program }, ctx),
		);
		await w!.as(async (ctx) => (await ctx.get(Hub, {})).setAppBots({ id: app.id, bots: [strix.id] }, ctx));
		return app;
	};
	const [post, artex] = [await made("Post box"), await made("Artex")];
	const set = (app: App, approvals: "ask" | "allow" | null) =>
		w!.as(async (ctx) =>
			(await ctx.get(Hub, {})).setConnectorApproval({ bot: strix.id, app: app.id, approvals }, ctx),
		);
	const all = () => w!.server.host.root(async (ctx) => (await ctx.get(Store, {})).read({}, ctx), context);
	await set(post, "allow");
	await set(artex, "ask");
	const first = tries("return await tools.mcp__Post_box__send_note({})");
	const second = tries("return await tools.mcp__Artex__send_note({})");
	await scripted(strix, [first, "Posted.", second, "Asked."]);

	// No Chief changes it, not through the bot's settings either, which it writes whole.
	await w.as(async (ctx) => (await ctx.get(Hub, {})).setChief({ id: boss.id, on: true }, ctx));
	const change = "tools.shixu__blocklings__profile__change_bot";
	await scripted(boss, [
		tries(`return await ${change}({ bot: "Strix", settings: { sleepAfter: 60 } })`),
		"Changed.",
		tries(`return await ${change}({ bot: "Strix", settings: { connectorApprovals: [] } })`),
		"Tried.",
	]);
	await w.say(boss.session, "Change it");
	assert.match(await heard(boss, "Changed."), /went through/);
	await w.say(boss.session, "Let it go ahead");
	assert.match(await heard(boss, "Tried."), /refused: |[Ii]nvalid|[Uu]nknown|not allowed/);
	const setNow = async () => (await all()).connectorApprovals.map(({ app, approvals }) => [app, approvals]).toSorted();
	const both = [
		[post.id, "allow"],
		[artex.id, "ask"],
	].toSorted();
	assert.deepEqual(await setNow(), both);

	await w.say(strix.session, "Post it");
	assert.match(await heard(strix, "Posted."), /went through: /);
	assert.deepEqual(
		(await log()).filter((line) => line.startsWith("sent")),
		["sent by Post box"],
	);
	// All else may go ahead: this one still asks.
	const { own } = (await all()).bots.find(({ id }) => id === strix.id)!;
	await w.as(async (ctx) =>
		(await ctx.get(Hub, {})).changeBot({ id: strix.id, own: { ...own, approvals: "allow" } }, ctx),
	);
	await w.say(strix.session, "Scan it");
	const asked = await w.as(async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		await until(inbox.revision, () => true, ctx);
		for (let tries = 0; tries < 100; tries++) {
			const { rows } = await inbox.actionablePage({ limit: 10 }, ctx);
			if (rows[0] !== undefined) return rows[0].input as { app: string; action: string };
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		throw new Error("Nobody was asked.");
	});
	assert.deepEqual([asked.app, asked.action], ["Artex", "send note"]);
	assert.deepEqual(
		(await log()).filter((line) => line.startsWith("sent")),
		["sent by Post box"],
	);

	// Taken back, and gone with its connector.
	await set(post, null);
	assert.deepEqual(await setNow(), [[artex.id, "ask"]]);
	await w.as(async (ctx) => (await ctx.get(Hub, {})).removeApp({ id: artex.id }, ctx));
	assert.deepEqual(await setNow(), []);
});

it("takes a program by its name or full path, and nothing without either", async () => {
	w = await world(["Hello."]);
	await assert.rejects(connect({ command: "bin/server", args: [] }), /full path/);
	await assert.rejects(
		w.as(async (ctx) => (await ctx.get(Hub, {})).connectApp({ app: "custom", name: "Lab" }, ctx)),
		/full address/,
	);
	const apps = await w.as(async (ctx) => until((await ctx.get(Hub, {})).apps, () => true, ctx));
	assert.deepEqual(apps.rows, []);
});
