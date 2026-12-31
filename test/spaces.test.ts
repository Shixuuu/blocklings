// Spaces on a real server: a bot makes one with its tool, its script keeps it up to date, the page frames it, and a
// phone's widgets are told what they may be told and nothing else.
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { afterEach, it } from "node:test";
import { type EpochMs, until } from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { callAnswer, within } from "@earendil-works/pi-roam/v1/testing";
import { Hub, SpacePage } from "../contract.ts";
import type { Space } from "../model.ts";
import { Spaces } from "../own.server.ts";
import { framed } from "../space-frame.ts";
import { isDue, printed } from "../spaces.ts";
import { WIDGET_KEY, WIDGET_PATH, Widgets } from "../widgets/contract.ts";
import { WidgetNews } from "../widgets/news.ts";
import { context, type World, world } from "./world.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

const tool = (name: string, args: unknown) =>
	callAnswer("codemode", { code: `return await tools.shixu__blocklings__profile__${name}(${JSON.stringify(args)})` });

const PAGE = "<h1>Water</h1><p id=n></p><script>space.watch((data) => { n.textContent = data.glasses })</script>";
const WATER = {
	name: "Water",
	emoji: "💧",
	line: "Glasses today",
	html: PAGE,
	data: '{"glasses":0}',
	source: { kind: "script", script: 'echo x >> runs; echo "{\\"glasses\\":$(wc -l < runs)}"', every: 60 },
};

const spacesOf = (world: World) =>
	world.as(async (ctx) => (await until((await ctx.get(Hub, {})).spaces, () => true, ctx)).rows);
const spaceIs = (world: World, is: (space: Space | undefined) => boolean) =>
	world.as(async (ctx) => {
		const { spaces } = await ctx.get(Hub, {});
		return (await until(spaces, ({ rows }) => is(rows[0]), within("the space", ctx))).rows[0];
	});
const pageOf = (world: World, space: string) =>
	world.as(async (ctx) => {
		const page = await ctx.get(SpacePage, { space });
		const [data, saved] = [await until(page.data, () => true, ctx), await until(page.saved, () => true, ctx)];
		return { data: JSON.parse(data), saved: JSON.parse(saved), path: (await page.open({}, ctx)).path };
	});

it("lets a bot make a space, runs its script, and brings it up to date when asked", async () => {
	w = await world([tool("make_space", WATER), "There it is."]);
	const bot = await w.bot("Tess");
	await w.say(bot.session, "A water tracker, please");
	await w.hears(bot.session, "There it is.");
	const [space] = await spacesOf(w);
	assert.ok(space);
	assert.deepEqual([space.name, space.bot, space.problem], ["Water", bot.id, ""]);
	assert.deepEqual((await pageOf(w, space.id)).data, { glasses: 1 });

	await w.as(async (ctx) => (await ctx.get(Hub, {})).refreshSpace({ id: space.id }, ctx));
	assert.deepEqual((await pageOf(w, space.id)).data, { glasses: 2 });

	// What the person does in it is kept beside the data, one key at a time.
	await w.as(async (ctx) => {
		const page = await ctx.get(SpacePage, { space: space.id });
		await page.save({ change: '{"goal":8,"__proto__":{"x":1}}' }, ctx);
		await page.save({ change: '{"note":"tea"}' }, ctx);
		await page.save({ change: '{"goal":null}' }, ctx);
	});
	const { saved, data } = await pageOf(w, space.id);
	assert.equal(saved.note, "tea");
	assert.ok(!("goal" in saved));
	assert.deepEqual(data, { glasses: 2 });
	assert.equal(({} as { x?: number }).x, undefined);
});

it("keeps the data it had when a script fails, and says why", async () => {
	const broken = { ...WATER, source: { kind: "script", script: "echo no such tap >&2; exit 3", every: 60 } };
	w = await world([tool("make_space", broken), "Hm."]);
	const bot = await w.bot("Tess");
	await w.say(bot.session, "Go");
	await w.hears(bot.session, "Hm.");
	const [space] = await spacesOf(w);
	assert.equal(space?.problem, "no such tap");
	assert.deepEqual((await pageOf(w, space!.id)).data, { glasses: 0 });
});

it("gives a page's address once, and frames it with nothing of Pi's in reach", async () => {
	w = await world([tool("make_space", WATER), "Done."]);
	const bot = await w.bot("Tess");
	await w.say(bot.session, "Go");
	await w.hears(bot.session, "Done.");
	const [space] = await spacesOf(w);
	const { path } = await pageOf(w, space!.id);
	const at = `http://127.0.0.1:${w.server.port}`;
	const answer = await fetch(`${at}${path}?theme=dark`);
	assert.equal(answer.status, 200);
	const policy = answer.headers.get("content-security-policy") ?? "";
	assert.match(policy, /sandbox allow-scripts/);
	assert.doesNotMatch(policy, /allow-same-origin/);
	assert.match(policy, /frame-ancestors 'self'/);
	const html = await answer.text();
	assert.ok(html.includes('"glasses":1') && html.includes("<h1>Water</h1>") && html.includes('"theme":"dark"'));
	assert.equal((await fetch(`${at}${path}`)).status, 404, "used");
	assert.equal((await fetch(`${at}/x/shixu.blocklings/space/${space!.id}`)).status, 404, "no ticket");
});

it("ends no script with the data in it, and keeps the page's doctype first", () => {
	const data = JSON.stringify({ text: "</script><script>alert(1)</script>" });
	const page = framed({ html: "<!-- hi --><!DOCTYPE html><p>x", data, saved: "{}" }, { theme: "light" });
	assert.ok(page.startsWith("<!doctype html>"));
	assert.equal(page.match(/<!doctype/gi)?.length, 1);
	assert.ok(!page.includes("alert(1)</script>"));
});

it("tells a phone's widgets by its own key, until the phone is signed out", async () => {
	w = await world([tool("make_space", WATER), "Done."]);
	const bot = await w.bot("Tess");
	await w.say(bot.session, "Go");
	await w.hears(bot.session, "Done.");
	const [space] = await spacesOf(w);
	const at = `http://127.0.0.1:${w.server.port}${WIDGET_PATH}`;
	// The owner of a test has no sign-in of their own: a phone's is made for them.
	const { person } = w.me;
	const phone = { person, name: "", provider: "test", subject: "phone", label: "Phone", kind: "device" as const };
	const { host } = w.server;
	const { signIn } = await host.root(async (ctx) => (await ctx.get(SignIns, {})).issue(phone, ctx), context);
	const principal = { kind: "person", person, name: "", signIn } as const;
	const paired = (was: string) =>
		host.root(async (ctx) => (await ctx.get(Widgets, {})).pair({ device: "", was }, ctx), context, { principal });
	const { key } = await paired("");
	const ask = (path: string, own = key, method = "GET") =>
		fetch(`${at}${path}`, { method, headers: { [WIDGET_KEY]: own } });

	for (const path of ["/inbox", "/usage", "/spaces", `/space/${space!.id}`, `/space/${space!.id}/page`]) {
		assert.equal((await ask(path, "wrong")).status, 401, path);
		assert.equal((await fetch(`${at}${path}`)).status, 401, path);
	}
	const inbox = await (await ask("/inbox")).json();
	assert.deepEqual([inbox.count, inbox.rows], [0, []]);
	const { spaces } = await (await ask("/spaces")).json();
	assert.deepEqual(
		spaces.map(({ id }: { id: string }) => id),
		["tasks", "goals", space!.id],
		"the boards are widgets as spaces are",
	);
	assert.deepEqual(spaces.at(-1), { id: space!.id, name: "Water", emoji: "💧", line: "Glasses today" });
	assert.equal((await (await ask("/space/tasks")).json()).path, "/-/tasks?app=shixu.blocklings.bots");
	const tasks = await (await ask("/space/tasks/page?width=300&height=180&theme=dark")).text();
	assert.match(tasks, /Nothing under way/);
	assert.equal((await ask("/space/goals/refresh", key, "POST")).status, 200);
	const { providers } = await (await ask("/usage")).json();
	assert.deepEqual(
		providers.map(({ state }: { state: string }) => state),
		["silent"],
	);

	assert.equal((await ask(`/space/${space!.id}/refresh`, key, "POST")).status, 200);
	const page = await ask(`/space/${space!.id}/page?width=300&height=180&theme=dark`);
	assert.match(page.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
	const html = await page.text();
	assert.ok(html.includes('"glasses":2') && html.includes('"widget":{"width":300,"height":180}'));
	assert.equal((await ask("/space/none")).status, 404);

	// A new key ends the one before.
	const next = await paired(key);
	assert.equal((await ask("/inbox")).status, 401);
	assert.equal((await ask("/inbox", next.key)).status, 200);
	await host.root(async (ctx) => (await ctx.get(SignIns, {})).revoke({ person, signIn }, ctx), context);
	assert.equal((await ask("/inbox", next.key)).status, 401, "signed out");
});

it("ends a script with all it started, once it takes too long or prints too much", async () => {
	const began = Date.now();
	await assert.rejects(printed("sleep 30 & sleep 30", tmpdir(), 300), /took longer/);
	await assert.rejects(printed("yes", tmpdir()), /printed more/);
	assert.ok(Date.now() - began < 10_000);
	assert.equal(await printed("echo hi", tmpdir()), "hi\n");
});

it("runs a script when its time comes, and tells widgets only of what is new to them", () => {
	const source = { kind: "script", script: "x", every: 10 } as const;
	assert.ok(!isDue({ source, triedAt: 0 as EpochMs }, 9 * 60_000));
	assert.ok(isDue({ source, triedAt: 0 as EpochMs }, 10 * 60_000));
	assert.ok(!isDue({ source: { kind: "none" }, triedAt: 0 as EpochMs }, 10 ** 9));

	const news = new WidgetNews();
	const minute = 60_000;
	const now = 10 ** 12;
	const asked = { inbox: now, spaces: now };
	assert.deepEqual(news.look({ inbox: "a", spaces: "1" }, asked, now), [], "as it was");
	assert.deepEqual(news.look({ inbox: "b", spaces: "2" }, asked, now + 1), ["inbox", "spaces"]);
	assert.deepEqual(news.look({ inbox: "b", spaces: "3" }, asked, now + minute), [], "too soon");
	assert.deepEqual(news.look({ inbox: "b", spaces: "3" }, asked, now + 6 * minute), ["spaces"]);
	assert.deepEqual(news.look({ inbox: "c", spaces: "3" }, {}, now + 7 * minute), [], "no such widget");
});

it("asks a bot for a space in the person's own words", async () => {
	w = await world(["On it."]);
	const bot = await w.bot("Tess");
	await w.as(async (ctx) => (await ctx.get(Hub, {})).askForSpace({ bot: bot.id, wish: "my trains" }, ctx));
	const view = await w.hears(bot.session, "On it.");
	assert.ok(JSON.stringify(view.entries).includes("Make me a space: my trains"));
	await spaceIs(w, (space) => space === undefined);
	await w.server.host.root(async (ctx) => (await ctx.get(Spaces, {})).due({}, ctx), context);
});
