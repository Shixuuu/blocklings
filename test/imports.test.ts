// Connectors that come by themselves, from a stand-in for a signed-in machine: never from the real one.
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import {
	type Ctx,
	type JsonValue,
	NO_KIND,
	type PiRoamPrincipal,
	type ThingId,
	ThingsList,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { Hub } from "../contract.ts";
import { lookHere } from "../machine.ts";
import type { App } from "../model.ts";
import { Imports, OwnApps } from "../own.server.ts";
import { givenText } from "../prompt.ts";
import { context, type World, world } from "./world.ts";

const GH = "stand-in-github-token-1";
const HF = "hf_standInToken1";

let machine: string;
let w: World | undefined;
beforeEach(async () => {
	machine = await mkdtemp(join(tmpdir(), "blocklings-machine-"));
	await mkdir(join(machine, ".local", "bin"), { recursive: true });
	process.env.BLOCKLINGS_MACHINE = machine;
});
afterEach(async () => {
	await w?.close();
	w = undefined;
	delete process.env.BLOCKLINGS_MACHINE;
	await rm(machine, { recursive: true, force: true });
});

const program = async (name: string, script: string) => {
	const path = join(machine, ".local", "bin", name);
	await writeFile(path, `#!/bin/sh\n${script}\n`);
	await chmod(path, 0o755);
};
const ghSays = (token: string) => program("gh", `echo ${token}`);
const ghSignedOut = () => program("gh", "echo 'no oauth token found for github.com' >&2; exit 1");
const hfToken = async (token: string) => {
	const folder = join(machine, ".cache", "huggingface");
	await mkdir(folder, { recursive: true });
	await writeFile(join(folder, "token"), `${token}\n`);
};
const agentReach = async () => {
	await program("agent-reach", "exit 0");
	await mkdir(join(machine, ".agent-reach"));
};

const asServer = <T>(work: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => w!.server.host.root(work, context);
/** Whether any file of the server's holds `text` as it is. */
const holds = async (text: string) => {
	const folder = w!.server.dataDir;
	for (const entry of await readdir(folder, { recursive: true, withFileTypes: true }))
		if (entry.isFile() && (await readFile(join(entry.parentPath, entry.name))).includes(text)) return true;
	return false;
};
/** Looks again, as the page does when it opens, and waits for it. */
const look = () => asServer(async (ctx) => (await ctx.get(Imports, {})).look({}, ctx));
const tokenOf = (app: string) =>
	asServer(async (ctx) => (await (await ctx.get(OwnApps, {})).token({ app }, ctx)).access);
const hubValue = (name: "imported" | "machine" | "signedIn" | "onMachine") =>
	w!.as(async (ctx) => {
		const { imported, machine, signedIn, onMachine } = await ctx.get(Hub, {});
		switch (name) {
			case "imported":
				return until(imported, () => true, ctx) as Promise<JsonValue>;
			case "machine":
				return until(machine, () => true, ctx) as Promise<JsonValue>;
			case "signedIn":
				return until(signedIn, () => true, ctx) as Promise<JsonValue>;
			case "onMachine":
				return until(onMachine, () => true, ctx) as Promise<JsonValue>;
		}
	});
const appsNow = () =>
	w!.as(async (ctx) => {
		const { rows } = await until((await ctx.get(Hub, {})).apps, () => true, ctx);
		return (rows as readonly App[]).toSorted((a, b) => a.app.localeCompare(b.app));
	});
const remove = (id: string) => w!.as(async (ctx) => (await ctx.get(Hub, {})).removeApp({ id }, ctx));

it("tells how each app stands, and throws no token when a program fails", async () => {
	for (const app of ["github", "hugging-face", "agent-reach"] as const)
		assert.deepEqual(await lookHere(app), { state: "missing", token: "" });
	await ghSignedOut();
	await program("hf", "echo 'Not logged in' >&2; exit 1");
	assert.equal((await lookHere("github")).state, "signedOut");
	assert.equal((await lookHere("hugging-face")).state, "signedOut");
	await program("gh", `echo ${GH}; echo ${GH} >&2; exit 4`);
	await assert.rejects(lookHere("github"), (error: Error) => !error.message.includes(GH));
	await hfToken(HF);
	assert.equal((await lookHere("hugging-face")).token, HF, "the token file, when hf says nothing");
	await program("hf", "echo hf_standInRenewed");
	assert.equal((await lookHere("hugging-face")).token, "hf_standInRenewed", "hf renews one that ran out");
	process.env.HF_TOKEN = "hf_standInOfTheEnvironment";
	try {
		assert.equal((await lookHere("hugging-face")).token, "hf_standInOfTheEnvironment");
	} finally {
		delete process.env.HF_TOKEN;
	}
});

it("adds what this machine is signed in to once, for no bot, and shows no page a token", async () => {
	await ghSays(GH);
	await hfToken(HF);
	await agentReach();
	w = await world(["Hello."]);
	await look();
	await look();
	const apps = await appsNow();
	assert.deepEqual(
		apps.map(({ app, bots }) => ({ app, bots })),
		[
			{ app: "agent-reach", bots: [] },
			{ app: "github", bots: [] },
			{ app: "hugging-face", bots: [] },
		],
	);
	assert.equal(await tokenOf("github"), GH);
	assert.equal(await tokenOf("hugging-face"), HF);
	assert.equal(await holds(GH), false, "sealed in the store");
	assert.equal(await holds(HF), false, "sealed in the store");
	const imported = (await hubValue("imported")) as Record<string, string>;
	assert.deepEqual(new Set(Object.values(imported)), new Set(["machine"]));
	assert.equal(Object.keys(imported).length, 3);
	const seen = JSON.stringify([apps, imported, await hubValue("machine"), await hubValue("signedIn")]);
	assert.ok(!seen.includes(GH) && !seen.includes(HF));
});

it("adds nothing for what isn't there, and says so", async () => {
	await ghSignedOut();
	w = await world(["Hello."]);
	await look();
	assert.deepEqual(await appsNow(), []);
	assert.deepEqual(await hubValue("machine"), {
		github: "signedOut",
		"hugging-face": "missing",
		"agent-reach": "missing",
		composio: "missing",
	});
	await ghSays(GH);
	await look();
	assert.deepEqual(
		(await appsNow()).map(({ app }) => app),
		["github"],
		"signed in later, it comes by itself",
	);
});

it("never brings back what a person removed", async () => {
	await ghSays(GH);
	await agentReach();
	w = await world(["Hello."]);
	await look();
	for (const { id } of await appsNow()) await remove(id);
	await look();
	assert.deepEqual(await appsNow(), []);
	assert.deepEqual(await hubValue("imported"), {});
	assert.deepEqual(await hubValue("signedIn"), []);

	// Connected by hand after that, it is theirs to sign in, until they press for this machine's.
	const made = await w.as(async (ctx) => (await ctx.get(Hub, {})).connectApp({ app: "github" }, ctx));
	await look();
	assert.deepEqual(await hubValue("signedIn"), []);
	await w.as(async (ctx) => (await ctx.get(Hub, {})).signInAsMachine({ id: made.id }, ctx));
	assert.equal(await tokenOf("github"), GH);
});

it("follows the machine to another sign-in, and out of it", async () => {
	await ghSays(GH);
	w = await world(["Hello."]);
	await look();
	await ghSays("stand-in-github-token-2");
	await look();
	assert.equal(await tokenOf("github"), "stand-in-github-token-2");
	await program("gh", "exit 7");
	await look();
	assert.equal(await tokenOf("github"), "stand-in-github-token-2", "kept while gh can't say");
	await ghSignedOut();
	await look();
	assert.equal(await tokenOf("github"), "");
	assert.equal((await appsNow()).length, 1);
	await ghSays(GH);
	await look();
	assert.equal(await tokenOf("github"), GH);
});

it("tells a bot where the Agent Reach it was given is", async () => {
	await agentReach();
	w = await world(["Hello."]);
	await look();
	assert.equal(((await hubValue("onMachine")) as string[]).length, 1);
	const use = { name: "Agent Reach", use: "run it", here: true };
	assert.match(givenText({ apps: [use], secrets: [] }), /^In your terminal, on the person's machine \(bash\)/);
	assert.match(givenText({ apps: [{ ...use, here: false }], secrets: [] }), /^On your own computer \(computer_run\)/);
});

it("lists an MCP server this Pi has, shows it to a chosen bot, and leaves it in Pi when removed", async () => {
	w = await world(["Hello."]);
	const thing = await w.server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const workspace = await things.pi({}, ctx);
		const by = { kind: "person", person: await things.owner({}, ctx) } as const;
		const input = { transport: { kind: "http" as const, url: "http://127.0.0.1:9/mcp" } };
		return (await makeThing(things, McpServerKind, { workspace, name: "Lab notes", input, by }, ctx)).thing;
	}, context);
	await look();
	await look();
	const [app, ...others] = await appsNow();
	assert.deepEqual(others, []);
	assert.deepEqual([app!.name, app!.app, app!.server, app!.bots], ["Lab notes", "custom", thing, []]);

	const bot = await w.bot("Tess");
	const shown = () =>
		w!.as(async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: bot.place as WorkspaceId, kind: NO_KIND, from: "above" });
			const { rows } = await until(list.list, () => true, within("the things", ctx));
			return rows.some((row) => row.thing === thing && !row.hidden);
		});
	assert.equal(await shown(), false);
	await w.as(async (ctx) => (await ctx.get(Hub, {})).setAppBots({ id: app!.id, bots: [bot.id] }, ctx));
	assert.equal(await shown(), true);

	await remove(app!.id);
	await look();
	assert.deepEqual(await appsNow(), []);
	assert.equal(await shown(), false);
	const there = await asServer(async (ctx) => {
		const workspace = await (await ctx.get(Things, {})).pi({}, ctx);
		const list = await ctx.get(ThingsList, { workspace, kind: McpServerKind.name, from: "here" });
		return (await until(list.list, () => true, ctx)).rows.map((row) => row.thing as ThingId);
	});
	assert.ok(there.includes(thing as ThingId), "it is still the person's in Pi");
});
