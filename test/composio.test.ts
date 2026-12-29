// Composio, from a stand-in for its program and for its logos: never the real account, nor its key.
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { type ThingId, until, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { composioHere } from "../composio.ts";
import { Hub } from "../contract.ts";
import type { App, ComposioApp } from "../model.ts";
import { Imports } from "../own.server.ts";
import { context, type World, world } from "./world.ts";

const ID = "ca_standInAccount";
const KEY = "uak_standInKey";
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"/>';

let logos: Server;
const asked: string[] = [];
before(async () => {
	logos = createServer((request, response) => {
		const slug = request.url!.slice(1);
		asked.push(slug);
		if (slug === "slack") return void response.writeHead(200, { "content-type": "text/html" }).end("<p>no picture");
		if (slug === "mem0") return void response.writeHead(404).end();
		response.writeHead(200, { "content-type": "image/svg+xml; charset=utf-8" }).end(SVG);
	});
	await new Promise<void>((resolve) => logos.listen(0, "127.0.0.1", resolve));
	process.env.BLOCKLINGS_LOGOS = `http://127.0.0.1:${(logos.address() as AddressInfo).port}`;
});
after(() => {
	delete process.env.BLOCKLINGS_LOGOS;
	logos.close();
});

let machine: string;
let w: World | undefined;
beforeEach(async () => {
	machine = await mkdtemp(join(tmpdir(), "blocklings-machine-"));
	await mkdir(join(machine, ".local", "bin"), { recursive: true });
	await mkdir(join(machine, ".composio"));
	await writeFile(join(machine, ".composio", "user_data.json"), JSON.stringify({ api_key: KEY }));
	await writeFile(
		join(machine, ".composio", "toolkits.json"),
		JSON.stringify([
			{ slug: "gmail", name: "Gmail" },
			{ slug: "github", name: "GitHub" },
			{ slug: "slack", name: "Slack" },
		]),
	);
	process.env.BLOCKLINGS_MACHINE = machine;
});
afterEach(async () => {
	await w?.close();
	w = undefined;
	delete process.env.BLOCKLINGS_MACHINE;
	await rm(machine, { recursive: true, force: true });
});

const program = async (script: string) => {
	const path = join(machine, ".local", "bin", "composio");
	await writeFile(path, `#!/bin/sh\n${script}\n`);
	await chmod(path, 0o755);
};
const says = (statuses: Readonly<Record<string, readonly string[]>>) => {
	const rows = Object.entries(statuses).map(([slug, all]) => [
		slug,
		all.map((status, at) => ({ id: `${ID}${at}`, status, word_id: "stand-in-word", alias: "stand-in-alias" })),
	]);
	return program(`cat <<'END'\n${JSON.stringify(Object.fromEntries(rows))}\nEND`);
};
const signedOut = () => program("echo 'You are not logged in yet. Please run composio login.'; exit 1");
const CONNECTED = {
	slack: ["EXPIRED"],
	github: ["EXPIRED", "ACTIVE"],
	outlook: ["FAILED"],
	mem0: ["ACTIVE"],
	gmail: ["ACTIVE"],
	acme_mail: ["SOMETHING_NEW"],
};

const look = () => w!.server.host.root(async (ctx) => (await ctx.get(Imports, {})).look({}, ctx), context);
const appsNow = () =>
	w!.as(async (ctx) => {
		const { rows } = await until((await ctx.get(Hub, {})).apps, () => true, ctx);
		return rows as readonly App[];
	});
const listNow = () =>
	w!.as(async (ctx) => (await until((await ctx.get(Hub, {})).composio, () => true, ctx)) as readonly ComposioApp[]);
const remove = (id: string) => w!.as(async (ctx) => (await ctx.get(Hub, {})).removeApp({ id }, ctx));

it("names each app with its logo and how its best account stands, and nothing of the accounts", async () => {
	await says(CONNECTED);
	const { state, icons } = await composioHere();
	const apps = await icons();
	assert.equal(state, "found");
	assert.deepEqual(
		apps.map(({ name, status, others }) => [name, status, others]),
		[
			["GitHub", "active", ["expired"]],
			["Gmail", "active", []],
			["Mem0", "active", []],
			["Slack", "expired", []],
			["Outlook", "failed", []],
			["Acme mail", "off", []],
		],
	);
	const icon = `data:image/svg+xml;base64,${Buffer.from(SVG).toString("base64")}`;
	const iconOf = (slug: string) => apps.find((app) => app.slug === slug)!.icon;
	assert.equal(iconOf("gmail"), icon);
	assert.equal(iconOf("slack"), "", "a page instead of a picture");
	assert.equal(iconOf("mem0"), "");
	assert.doesNotMatch(JSON.stringify(apps), /ca_|stand-in/);
	const times = asked.filter((slug) => slug === "gmail").length;
	await (await composioHere()).icons();
	assert.equal(asked.filter((slug) => slug === "gmail").length, times, "asked for once");
});

it("tells signed out from missing, and quotes nothing of a program that fails", async () => {
	assert.equal((await composioHere()).state, "missing");
	await signedOut();
	assert.equal((await composioHere()).state, "signedOut");
	for (const script of [`echo ${KEY}; echo ${KEY} >&2; exit 3`, `echo 'not json ${KEY}'`, `echo '["${KEY}"]'`]) {
		await program(script);
		await assert.rejects(composioHere(), (error: Error) => !error.message.includes(KEY));
	}
});

it("comes by itself once, for no bot, waiting for a sign-in of its own", async () => {
	await says(CONNECTED);
	w = await world(["Hello."]);
	await look();
	await look();
	const [app, ...others] = await appsNow();
	assert.deepEqual(others, []);
	assert.deepEqual([app!.app, app!.name, app!.bots], ["composio", "Composio", []]);
	const server = await w.as(async (ctx) => {
		const workspace = (await until((await ctx.get(Hub, {})).home, (home) => home !== "", ctx)) as WorkspaceId;
		const params = { workspace, thing: app!.server as ThingId as never };
		const edit = withTicks(await ctx.get(McpServerKind.contract, params), "configure")!;
		return { transport: await until(edit.transport, () => true, ctx), signs: typeof edit.startSignIn };
	});
	assert.deepEqual(server.transport, { kind: "http", url: "https://connect.composio.dev/mcp" });
	assert.equal(server.signs, "function");
	assert.equal((await listNow()).length, 6);

	const seen = await w.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		const told = [];
		for (const part of [hub.apps, hub.composio, hub.imported, hub.machine, hub.signedIn, hub.onMachine])
			told.push(await until(part as typeof hub.machine, () => true, ctx));
		return JSON.stringify(told);
	});
	assert.ok(!seen.includes(KEY) && !seen.includes("ca_"));
	for (const entry of await readdir(w.server.dataDir, { recursive: true, withFileTypes: true }))
		if (entry.isFile()) {
			const kept = await readFile(join(entry.parentPath, entry.name));
			assert.ok(!kept.includes(KEY) && !kept.includes(ID), entry.name);
		}
});

it("stays removed, and comes back only by hand", async () => {
	await says(CONNECTED);
	w = await world(["Hello."]);
	await look();
	await remove((await appsNow())[0]!.id);
	await look();
	assert.deepEqual(await appsNow(), []);
	await w.as(async (ctx) => (await ctx.get(Hub, {})).connectApp({ app: "composio" }, ctx));
	await look();
	assert.equal((await appsNow()).length, 1);
});

it("follows what is connected there, and keeps the connector when its program is signed out", async () => {
	await signedOut();
	w = await world(["Hello."]);
	await look();
	assert.deepEqual([await appsNow(), await listNow()], [[], []]);
	await says({ gmail: ["ACTIVE"] });
	await look();
	assert.deepEqual([(await appsNow()).length, (await listNow()).map(({ status }) => status)], [1, ["active"]]);
	await says({ gmail: ["EXPIRED"] });
	await look();
	assert.equal((await listNow())[0]!.status, "expired");
	await program("exit 9");
	await look();
	assert.equal((await listNow()).length, 1, "kept while it can't be told");
	await signedOut();
	await look();
	assert.deepEqual([(await appsNow()).length, (await listNow()).length], [1, 0]);
});
