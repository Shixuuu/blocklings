// Connecting a plan as its owner does on the page, and bots that think with it.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { type SessionId, until, Workspace, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { ModelInfo, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { modelProviderCases, person, within } from "@earendil-works/pi-roam/v1/testing";
import { Hub, PLAN_KINDS, RoomChat } from "../contract.ts";
import { dayOf } from "../memory.ts";
import { type Bot, DEFAULT_SETTINGS, PLANS, type PlanId, type PlanState } from "../model.ts";
import { infoOf } from "../plan-models.ts";
import { type StandIns, standIns } from "./stand-ins.ts";
import { context, type World, world } from "./world.ts";

let w: World | undefined;
let programs: StandIns | undefined;
afterEach(async () => {
	await w?.close();
	await programs?.remove();
	w = undefined;
	programs = undefined;
});

const MODELS = { claude: "claude-opus-9", antigravity: "gemini-9-test" } as const;

const state = (plan: PlanId, name: string, is: (now: PlanState) => boolean) =>
	w!.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		const all = await until(hub.plans, (now) => now[plan] !== undefined && is(now[plan]), within(name, ctx));
		return all[plan]!;
	});
const connect = (plan: PlanId, again = false) =>
	w!.as(async (ctx) => (await ctx.get(Hub, {})).connectPlan({ plan, way: "plan", again }, ctx));
const code = (plan: PlanId, words: string) =>
	w!.as(async (ctx) => (await ctx.get(Hub, {})).finishPlan({ plan, code: words }, ctx));
const isOn = (now: PlanState) => now.on && now.doing === "nothing";

/** The providers a session's agents may use, with their models, as its own worker reads them. */
const offered = (session: string) =>
	w!.server.host.root(
		async (ctx) => {
			const list = await ctx.get(SessionModels, { workspace: session as WorkspaceId, agents: "own" });
			await until(list.complete, (complete) => complete, within("the models", ctx));
			return withTicks(list, "worker")!.list({}, ctx);
		},
		context,
		{ principal: { kind: "worker", session: session as SessionId } },
	);
/** Has every bot think with a plan's one model. */
async function thinkWith(plan: PlanId, session: string): Promise<void> {
	const { provider } = (await offered(session)).find(({ models }) => models[0]?.model === MODELS[plan])!;
	const model = { provider, model: MODELS[plan], thinking: "low" } as never;
	await w!.as(async (ctx) => {
		const defaults = { ...DEFAULT_SETTINGS.defaults, model };
		await (await ctx.get(Hub, {})).setSettings({ ...DEFAULT_SETTINGS, defaults }, ctx);
	});
}

it("describes a model with the fields this Pi knows, which refuses its whole list over another", () => {
	const info = infoOf({ id: "m", name: "M", efforts: ["low"], window: 1, most: 1 });
	assert.deepEqual(Object.keys(info).sort(), Object.keys(ModelInfo.properties as object).sort());
});

for (const plan of PLANS)
	describe(plan, () => {
		it("connects in one step when its program is signed in already", async () => {
			programs = await standIns();
			w = await world(["Hello."]);
			const bot = await w.bot("Tess");
			await connect(plan);
			const now = await state(plan, "connected", isOn);
			assert.equal(now.problem, "");
			const mine = (await offered(bot.session)).filter(({ models }) => models[0]?.model === MODELS[plan]);
			assert.equal(mine.length, 1);
			assert.equal(mine[0]!.models.length, 1);
		});

		it("signs in with the code its maker shows, asking again after a wrong one", async () => {
			programs = await standIns([]);
			w = await world(["Hello."]);
			await connect(plan);
			const { link } = await state(plan, "the link", (now) => now.link !== "");
			assert.match(link, /^https:\/\/sign-in\.test\//);
			await code(plan, "nonsense");
			await state(plan, "a refusal", (now) => /Try again/.test(now.problem));
			await code(plan, " good#code ");
			const now = await state(plan, "connected", isOn);
			assert.deepEqual([now.problem, now.link, now.program], ["", "", "ready"]);
		});

		it("lets a sign-in go", async () => {
			programs = await standIns([]);
			w = await world(["Hello."]);
			await connect(plan);
			await state(plan, "the link", (now) => now.link !== "");
			await code(plan, "nonsense");
			await state(plan, "a refusal", (now) => now.problem !== "");
			await w.as(async (ctx) => (await ctx.get(Hub, {})).cancelPlan({ plan }, ctx));
			const now = await state(plan, "an end", ({ doing }) => doing === "nothing");
			assert.deepEqual([now.on, now.problem], [false, ""]);
		});

		it("gives a bot its own tools, run as the bot's own", async () => {
			programs = await standIns();
			w = await world(["Hello."]);
			const bot = await w.bot("Tess", "Keeps notes.");
			await connect(plan);
			await state(plan, "connected", isOn);
			await thinkWith(plan, bot.session);
			await w.say(bot.session, `use remember {"claim":"Likes tea","source":"you"}`);
			await w.hears(bot.session, "told: ");
			const log = await readFile(join(w.folder, "bots/tess/01_capture", `${dayOf(new Date())}.md`), "utf8");
			assert.match(log, /Likes tea \(you\)/);
			await w.say(bot.session, "still there?");
			await w.hears(bot.session, "still there? (2 heard)");
		});

		it("takes its models from the bots when it is disconnected, and gives them back", async () => {
			programs = await standIns();
			w = await world(["Hello."]);
			const bot = await w.bot("Tess");
			await connect(plan);
			await state(plan, "connected", isOn);
			await thinkWith(plan, bot.session);
			await w.as(async (ctx) => (await ctx.get(Hub, {})).disconnectPlan({ plan }, ctx));
			await state(plan, "gone", ({ on }) => !on);
			const left = (await offered(bot.session)).flatMap(({ models }) => models.map(({ model }) => model as string));
			assert.ok(!left.includes(MODELS[plan]));
			await connect(plan);
			await state(plan, "connected again", isOn);
			await w.say(bot.session, "back?");
			await w.hears(bot.session, "back? (1 heard)");
		});
	});

it("finishes an answer the plugin was updated in the middle of", async () => {
	programs = await standIns();
	w = await world(["Hello."]);
	const bot = await w.bot("Tess");
	await connect("claude");
	await state("claude", "connected", isOn);
	await thinkWith("claude", bot.session);
	await w.say(bot.session, "count");
	await w.as(async (ctx) => {
		const { activity } = await ctx.get(Workspace, { workspace: bot.session as WorkspaceId });
		await until(activity!, ({ attention }) => attention === "working", within("it at work", ctx));
	});
	// Some of its words are out by then.
	await new Promise((resolve) => setTimeout(resolve, 2000));
	const file = join(w.folder, "../shixu-blocklings/worker.ts");
	await writeFile(file, `${await readFile(file, "utf8")}\nexport const updated = true;\n`);
	await until(w.server.plugins, ({ dirty }) => dirty.length > 0, within("the change seen", context));
	await w.server.apply(context);
	// Asked again by itself, it has the whole answer.
	await w.hears(bot.session, "heard)");
});

it("puts bots on different plans in one group chat", async () => {
	programs = await standIns();
	w = await world(["Hello."]);
	const [ann, bob] = [await w.bot("Ann"), await w.bot("Bob")];
	for (const plan of PLANS) {
		await connect(plan);
		await state(plan, "connected", isOn);
	}
	const rows = await offered(ann.session);
	const use = (bot: Bot, plan: PlanId) =>
		w!.as(async (ctx) => {
			const { provider } = rows.find(({ models }) => models[0]?.model === MODELS[plan])!;
			const model = { provider, model: MODELS[plan], thinking: "low" } as never;
			await (await ctx.get(Hub, {})).changeBot({ id: bot.id, own: { model } }, ctx);
		});
	await use(ann, "claude");
	await use(bob, "antigravity");
	const room = await w.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		const made = await hub.makeRoom({ name: "Team", bots: [ann.id, bob.id], lead: ann.id }, ctx);
		await hub.say({ room: made.id, text: "@Ann @Bob hello" }, ctx);
		return made;
	});
	const said = await w.as(async (ctx) => {
		const chat = await ctx.get(RoomChat, { room: room.id });
		const both = (rows: readonly { from: string }[]) =>
			[ann.id, bob.id].every((id) => rows.some(({ from }) => from === id));
		return until(chat.messages, (list) => both(list.rows), within("both bots", ctx));
	});
	for (const { from, text } of said.rows) if (from !== "you" && from !== "") assert.match(text, /new \d+/);
});

for (const plan of PLANS)
	modelProviderCases(`the ${plan} plan`, async (t) => {
		const stand = await standIns();
		const here = await world(["Hello."]);
		w = here;
		t.after(async () => {
			await here.close();
			await stand.remove();
			w = undefined;
		});
		const bot = await here.bot("Tess");
		await connect(plan);
		await state(plan, "connected", isOn);
		const provider = (await offered(bot.session)).find(({ models }) => models[0]?.model === MODELS[plan])!.provider;
		// Where a bot's own agent holds it: it comes down there from the Blocklings place.
		const workspace = bot.session as WorkspaceId;
		return {
			host: here.server.host,
			Kind: PLAN_KINDS[plan],
			workspace,
			provider,
			maker: here.me,
			reader: await person(here.server, { name: "Rea", in: [workspace], role: "viewer" }, context),
			outsider: await person(here.server, { name: "Otto" }, context),
			agent: { kind: "worker", session: bot.session as SessionId },
		};
	});
