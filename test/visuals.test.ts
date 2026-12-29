// What a bot shows in its chat, on a real server: a file is copied and read back in pieces, a page is framed with nothing
// of Pi's in reach, and what it told where it was open comes back to the bot.
import assert from "node:assert/strict";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { until } from "@earendil-works/pi-roam/v1";
import { callAnswer, within } from "@earendil-works/pi-roam/v1/testing";
import { Hub, VisualView } from "../contract.ts";
import { Visuals } from "../own.server.ts";
import { context, told, type World, world } from "./world.ts";

let w: World | undefined;
let folder = "";
afterEach(async () => {
	await w?.close();
	w = undefined;
	if (folder !== "") await rm(folder, { recursive: true, force: true });
	folder = "";
});

const show = (args: unknown) => callAnswer("show_in_chat", args as never);
/** The one thing shown, by its id in the chat. */
const idIn = (texts: readonly string[]) => /"id":"([^"]+)","kind"/.exec(texts.join("\n"))?.[1] ?? "";
const viewOf = (world: World, visual: string) =>
	world.as(async (ctx) => {
		const view = await ctx.get(VisualView, { visual });
		return { row: await until(view.visual, () => true, ctx), path: (await view.open({}, ctx)).path };
	});

it("copies a file, and gives it back whole, in pieces and to save", async () => {
	folder = await mkdtemp(join(tmpdir(), "blocklings-shown-"));
	const file = join(folder, "clip one.mp4");
	await writeFile(file, "0123456789");
	w = await world([show({ title: "The clip", path: file }), "There."]);
	const bot = await w.bot("Tess");
	await w.say(bot.session, "Show me");
	const id = idIn(told(await w.hears(bot.session, "There.")));
	await rm(file);

	const { row, path } = await viewOf(w, id);
	assert.deepEqual([row?.kind, row?.title, row?.name, row?.bot], ["video", "The clip", "clip one.mp4", bot.id]);
	const at = `http://127.0.0.1:${w.server.port}${path}`;
	const whole = await fetch(at);
	assert.equal(whole.headers.get("content-type"), "video/mp4");
	assert.match(whole.headers.get("content-security-policy") ?? "", /sandbox/, "a drawing's script runs nowhere");
	assert.equal(await whole.text(), "0123456789");
	const piece = await fetch(at, { headers: { Range: "bytes=2-4" } });
	assert.deepEqual([piece.status, await piece.text()], [206, "234"]);
	const saved = await fetch(`${at}/file?save`);
	assert.match(saved.headers.get("content-disposition") ?? "", /attachment.*clip/);
	assert.equal((await fetch(`http://127.0.0.1:${w.server.port}/x/shixu.blocklings/visual/${id}`)).status, 404);

	const foreign = { Origin: "null", "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "cors" };
	assert.equal((await fetch(`${at}/file`, { headers: foreign })).status, 403, "no other page's to read");

	// It goes with its bot.
	const kept = join(process.env.BLOCKLINGS_DATA!, "visuals", id);
	await access(kept);
	await w.as(async (ctx) => (await ctx.get(Hub, {})).removeBot({ id: bot.id }, ctx));
	await assert.rejects(access(kept));
	assert.equal((await fetch(at)).status, 404);
});

it("frames a page with nothing of Pi's in reach, and tells the bot what became of it", async () => {
	const html = "<!doctype html><p>Hi</p>";
	w = await world([show({ title: "A page", html }), "There.", callAnswer("check_shown", { id: "x" }), "No."]);
	const bot = await w.bot("Tess");
	await w.say(bot.session, "Show me");
	const id = idIn(told(await w.hears(bot.session, "There.")));
	const { path } = await viewOf(w, id);
	const answer = await fetch(`http://127.0.0.1:${w.server.port}${path}?theme=dark`);
	const policy = answer.headers.get("content-security-policy") ?? "";
	assert.match(policy, /sandbox allow-scripts/);
	assert.doesNotMatch(policy, /allow-same-origin|connect-src[^;]*'self'/);
	assert.match(policy, /frame-ancestors 'self'/);
	const page = await answer.text();
	assert.ok(page.startsWith("<!doctype html>") && page.includes("<p>Hi</p>") && page.includes('dataset.theme="dark"'));

	await w.as(async (ctx) => {
		const view = await ctx.get(VisualView, { visual: id });
		await view.tell({ trouble: "Error: no" }, ctx);
		const row = await until(view.visual, (now) => now?.seen === true, within("told", ctx));
		assert.deepEqual([row?.trouble, row?.height], ["Error: no", 0]);
	});
	// Not one it showed.
	await w.say(bot.session, "And that?");
	assert.ok(
		told(await w.hears(bot.session, "No."))
			.join("\n")
			.includes("This is gone."),
	);
});

it("shows nothing it can't, and says why", async () => {
	folder = await mkdtemp(join(tmpdir(), "blocklings-shown-"));
	const file = join(folder, "a.zip");
	await writeFile(file, "x");
	w = await world(["Hm."]);
	const { host } = w.server;
	const make = (given: { path?: string; html?: string }) =>
		host.root(
			async (ctx) => (await ctx.get(Visuals, {})).make({ bot: "b", title: "t", height: 0, ...given }, ctx),
			context,
		);
	await assert.rejects(make({ path: file }), /shows no \.zip/);
	await assert.rejects(make({ path: "a.png" }), /whole path/);
	await assert.rejects(make({ path: join(folder, "a.png") }), /no file/);
	await assert.rejects(make({ path: folder }), /shows no/);
	await assert.rejects(make({}), /one of them/);
	await assert.rejects(make({ path: file, html: "<p>" }), /one of them/);
});
