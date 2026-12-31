// What the bots think with by themselves: which model a run begins with, who goes on when a provider fails, and that
// the chats keep theirs.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { until } from "@earendil-works/pi-roam/v1";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { callAnswer, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { chainAmong, firstTry, isSpent, modelAt, nextTry, REST } from "../auto/chain.ts";
import { AutomationSettings } from "../auto/contract.ts";
import { Hub } from "../contract.ts";
import type { Bot } from "../model.ts";
import { chatModel } from "../places.ts";
import { context, told, type World, world } from "./world.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

const row = (
	provider: string,
	name: string,
	providerName: string,
	models: readonly string[],
	levels = ["off", "medium"],
) =>
	({
		...{ provider, name, providerName },
		models: models.map((model) => ({ model, thinkingLevels: levels })),
	}) as unknown as ProviderRows;
const OPEN_CODE = row("oc", "OpenCode Go", "OpenCode Go", ["hy4", "deepseek-v4.1-flash"]);
const OPEN_DESIGN = row("od", "opendesign", "Compatible endpoint", ["deepseek-v4.1-flash", "deepseek-v4.1-flash-1214"]);

it("takes DeepSeek of 14 December on medium, OpenDesign's before OpenCode's, and nothing that costs by the token", () => {
	const radius = row("ra", "Radius", "Radius", ["deepseek-v4.1-flash-1214"]);
	const names = (rows: readonly ProviderRows[]) =>
		chainAmong(rows).map(({ provider, model, thinking }) => `${provider} ${model} ${thinking}`);
	const wanted = ["od deepseek-v4.1-flash-1214 medium", "oc deepseek-v4.1-flash medium"];
	assert.deepEqual(names([OPEN_CODE, radius, OPEN_DESIGN]), wanted);
	assert.deepEqual(names([OPEN_CODE, radius]), wanted.slice(1));
	assert.deepEqual(names([radius, row("oc", "OpenCode Go", "OpenCode Go", ["deepseek-v4.1-flash"], ["off"])]), []);
});

it("goes from one provider to the next, rests, and tries all once more but those with an empty limit", () => {
	const chain = chainAmong([OPEN_CODE, OPEN_DESIGN]);
	const steps = (why: readonly string[]) => {
		const seen: string[] = [];
		let now = firstTry(chain, {}, 0);
		for (const words of [...why, ...why]) {
			if (now === undefined) break;
			seen.push(modelAt(now).provider as string);
			const next = nextTry(now, words);
			if (next !== undefined && next.rest > 0) seen.push(`rest ${next.rest / REST}`);
			now = next?.try;
		}
		return seen;
	};
	assert.deepEqual(steps(["503 overloaded", "timeout"]), ["od", "oc", "rest 1", "od", "oc"]);
	assert.deepEqual(steps(["Monthly usage limit reached", "timeout"]), ["od", "oc", "rest 1", "oc"]);
	assert.deepEqual(steps(["insufficient_quota", "401 Unauthorized"]), ["od", "oc"]);
	assert.equal(
		modelAt(firstTry(chain, { od: 5000 }, 1000)!).provider,
		"oc",
		"one that failed just now is passed over",
	);
	assert.equal(modelAt(firstTry(chain, { od: 5000, oc: 5000 }, 1000)!).provider, "od");
	assert.ok(!isSpent("429 too many requests") && !isSpent("request 40123 timed out"));
});

/** A provider that answers `script`; one it can't read fails as a provider does. */
const FAILS = `${callAnswer("x", {}).replace(/ .*$/s, "")} {`;
async function provider(name: string, script: readonly string[]) {
	const { server, me } = w!;
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const made = await testModelProvider(server, { workspace: pi, by: me, name, script }, context);
	await w!.as(async (ctx) => (await ctx.get(Hub, {})).open({}, ctx));
	return { provider: made, model: "faux-1", thinking: "off" } as never;
}
const setModels = (models: never[] | null) =>
	w!.as(async (ctx) => (await ctx.get(AutomationSettings, {})).set({ models, checkIns: true }, ctx));
const runs = async (bot: Bot, state: string) =>
	w!.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		const routine = await hub.makeRoutine(
			{ bot: bot.id, title: "Check mail", task: "Look.", trigger: { kind: "cron", cron: "0 8 * * *" } },
			ctx,
		);
		await hub.runRoutine({ id: routine.id }, ctx);
		const is = ({ rows }: { rows: readonly { routine: string; state: string }[] }) =>
			rows.some((run) => run.routine === routine.id && run.state === state);
		const list = await until(hub.runs, is, within(state, ctx));
		const bots = await until(hub.bots, () => true, ctx);
		return {
			run: list.rows.find((run) => run.routine === routine.id)!,
			bot: bots.rows.find(({ id }) => id === bot.id)!,
		};
	});

it("has the next provider go on when the first fails, in the same session, and leaves the chat's model alone", async () => {
	w = await world(["Hello."]);
	const bot = await w.bot("Tess");
	const before = await w.server.host.root((ctx) => chatModel(bot.session, ctx), context);
	const [bad, good] = [
		await provider("Bad", [FAILS]),
		await provider("Good", [callAnswer("finish", { outcome: "Done by Good.", tell: null })]),
	];
	await setModels([bad, good]);
	const { run, bot: now } = await runs(bot, "quiet");
	assert.equal(run.outcome, "Done by Good.");
	const chat = told(await w.sees(now.background, () => true)).join("\n");
	assert.match(chat, /Look\.[\s\S]*cut off by its provider/);
	assert.deepEqual(await w.server.host.root((ctx) => chatModel(bot.session, ctx), context), before);
	// The one that failed is passed over: this run doesn't wait for it.
	const again = await runs(bot, "quiet");
	assert.ok(again.run.endedAt! - again.run.startedAt! < 15_000);
});

it("uses what the bot talks with when no model is chosen for it", async () => {
	w = await world([callAnswer("finish", { outcome: "Mine.", tell: null })]);
	const bot = await w.bot("Tess");
	await setModels([]);
	assert.equal((await runs(bot, "quiet")).run.outcome, "Mine.");
});
