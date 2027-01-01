// The Tasks and Goals boards: where a task stands, what a bot and the person may do with it, going on when its time
// comes, and the picture of it on a phone.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { type EpochMs, until } from "@earendil-works/pi-roam/v1";
import { callAnswer, within } from "@earendil-works/pi-roam/v1/testing";
import { Hub } from "../contract.ts";
import { GOALS, PIECES, type Routine, TINTS } from "../model.ts";
import { taskNow } from "../model-before.ts";
import { changed } from "../tasks/agents.ts";
import { ended, goalLogged, goalSet, TaskBook } from "../tasks/book.ts";
import { TaskBoard } from "../tasks/contract.ts";
import { driversOf } from "../tasks/drivers.ts";
import {
	barOf,
	GOAL_ICONS,
	type Goal,
	goalDue,
	movedWords,
	placed,
	progressWords,
	SCENES,
	sceneOf,
	standsAt,
	standsStill,
	stepped,
	type Task,
	takenBack,
	timeOf,
	weekOf,
} from "../tasks/model.ts";
import { act, svgOf, thing } from "../tasks/scene.ts";
import { BoardNews, sceneFor } from "../tasks/tools.ts";
import { boardPage, boardStands } from "../tasks/widget.ts";
import { context, type World, world } from "./world.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

const NOW = new Date(2026, 11, 31, 19, 0).getTime() as EpochMs;
const task = (id: string, set: Partial<Task> = {}): Task => ({
	...{ id, bot: "b", title: id, ask: "", active: false, rank: 1, state: "open", did: "", didAt: NOW, note: "" },
	...{ nextAt: null, goal: "", steps: [], createdAt: NOW, endedAt: null },
	...set,
});
const names = (tasks: readonly Task[]) => tasks.map(({ id, active }) => `${id}${active ? "!" : ""}`).sort();

it("keeps one active task for each bot: a new one displaces it, one that ends has the next come up", () => {
	const [a, b, c] = [task("a", { active: true }), task("b", { rank: 2 }), task("c", { rank: 1 })];
	const other = task("x", { bot: "o", active: true });
	const all = [a, b, c, other];
	const [first, was] = placed(all, task("d", { active: true }), NOW);
	assert.deepEqual(names([first!, was!]), ["a", "d!"]);
	assert.ok(was!.rank < c.rank, "what it was on is next");
	assert.deepEqual(names(placed(all, ended(a, true, NOW), NOW)), ["a", "c!"]);
	assert.deepEqual(names(placed(all, { ...a, active: false }, NOW, true)), ["a"], "a person put it down");
	assert.deepEqual(
		names(placed(all, { ...a, state: "waiting" }, NOW)),
		["a!", "c!"],
		"one that needs them stays in sight",
	);
	const clocked = [a, { ...b, nextAt: NOW }];
	assert.deepEqual(names(placed(clocked, ended(a, true, NOW), NOW)), ["a"], "what waits for a time doesn't come up");
	assert.deepEqual(names(placed(all, { ...b, title: "new" }, NOW)), ["b"]);
});

it("ends a wait with the next step, and lets no bot say when something was", () => {
	const waiting = changed(task("a", { active: true }), { id: "a", did: "Which one?", waits: true }, NOW);
	assert.deepEqual([waiting.state, waiting.active, waiting.did, waiting.didAt], ["waiting", true, "Which one?", NOW]);
	assert.equal(changed(waiting, { id: "a", note: "n" }, NOW).state, "waiting");
	const later = changed(waiting, { id: "a", did: "Sent it.", lookAgain: "2026-12-31 21:30" }, NOW);
	assert.deepEqual([later.state, later.active, new Date(later.nextAt!).getHours()], ["open", false, 21]);
	assert.equal(changed(later, { id: "a", did: "Went on." }, NOW).nextAt, null);
	assert.throws(() => changed(later, { id: "a", lookAgain: "2026-12-31 18:00" }, NOW), /is over/);
	assert.throws(() => changed(later, { id: "a", lookAgain: "2026-02-30 18:00" }, NOW), /no time/);
	assert.equal(timeOf(""), null);
	let long = task("a");
	for (let at = 0; at < 30; at++) long = changed(long, { id: "a", did: `Step ${at}` }, NOW);
	assert.deepEqual([long.steps.length, long.steps.at(-1)?.text], [20, "Step 29"]);
});

it("looks at what stands still, less and less often, and never at what waits or was put down", () => {
	const minutes = (count: number) => (NOW + count * 60_000) as EpochMs;
	const mine = task("a", { active: true });
	assert.deepEqual([standsStill(mine, minutes(29)), standsStill(mine, minutes(30))], [false, true]);
	const twice = { ...mine, look: { at: NOW, count: 2 } };
	assert.deepEqual([standsStill(twice, minutes(119)), standsStill(twice, minutes(120))], [false, true]);
	assert.ok(standsStill({ ...mine, look: { at: NOW, count: 40 } }, minutes(24 * 60)), "once a day at least");
	assert.ok(standsStill({ ...mine, upAt: NOW }, minutes(2)), "what came up is begun soon");
	for (const set of [{ active: false }, { state: "waiting" }, { nextAt: minutes(999) }, { after: "x" }] as const)
		assert.ok(!standsStill({ ...mine, ...set }, minutes(9999)));
	const ends = placed([mine, task("b", { held: true }), task("c", { rank: 2 })], ended(mine, true, NOW), NOW);
	assert.deepEqual([names(ends), ends[1]?.upAt], [["a", "c!"], NOW], "what the person put down stays down");
	const after = changed(mine, { id: "a", did: "Asked Bum.", after: "x" }, NOW);
	assert.deepEqual(
		[after.active, after.after, sceneOf(after, { mood: "idle", scene: undefined })],
		[false, "x", "clock"],
	);
	assert.equal(changed(after, { id: "a", did: "Went on." }, NOW).after, undefined);
	assert.throws(() => changed(mine, { id: "a", lookAgain: "2026-12-31 19:02" }, NOW), /five minutes/);
});

it("takes a press back whole: its step goes, what the bot did meanwhile stays", () => {
	const was = changed(task("a", { active: true }), { id: "a", did: "Trained it." }, NOW);
	const later = (NOW + 3000) as EpochMs;
	const over = ended(was, true, later, true);
	assert.deepEqual([over.did, over.didAt, over.endedAt, over.steps.at(-1)?.text], ["Trained it.", NOW, later, "Done"]);
	assert.deepEqual(takenBack(over, was), was);
	const meanwhile = stepped(over, "Saved the model.", (NOW + 4000) as EpochMs);
	const back = takenBack(meanwhile, was);
	assert.deepEqual(
		[back.state, back.did, back.steps.map(({ text }) => text)],
		["open", "Saved the model.", ["Trained it.", "Saved the model."]],
	);
	// A board from before kept the step of a Done that was undone.
	const stale = { ...was, steps: [...was.steps, { at: later, text: "Done", you: true }] };
	assert.deepEqual(taskNow(stale).steps, was.steps);
	assert.deepEqual(taskNow({ ...stale, state: "done" }).steps.length, 2);
});

it("lets a routine that serves a task add to it and end none of its waits", () => {
	const waits = changed(task("a", { active: true }), { id: "a", did: "Which one?", waits: true }, NOW);
	const beside = changed(waits, { id: "a", did: "Chunk 3 is done." }, NOW, true);
	assert.deepEqual(
		[beside.state, beside.did, beside.steps.at(-1)?.text],
		["waiting", "Which one?", "Chunk 3 is done."],
	);
	const timed = changed(task("a", { nextAt: 9e15 as EpochMs }), { id: "a", did: "Still there." }, NOW, true);
	assert.deepEqual([timed.nextAt, timed.did], [9e15, "Still there."]);
	assert.equal(changed(task("a", { after: "x" }), { id: "a", did: "Still there." }, NOW, true).after, "x");
});

it("says under a task what keeps it going, each with the sign of its runs", () => {
	const trigger = (trigger: Routine["trigger"], set: Partial<Routine> = {}) =>
		({ id: trigger.kind, title: trigger.kind, trigger, on: true, nextAt: null, failures: 0, ...set }) as Routine;
	const routines = [
		trigger({ kind: "cron", cron: "*/5 * * * *" }, { nextAt: (NOW + 5 * 60_000) as EpochMs }),
		trigger({ kind: "webhook", token: "" }, { failures: 1 }),
		trigger({ kind: "bot", bot: "b" }, { on: false }),
	];
	const mine = task("a", { active: true, routines: ["cron", "webhook", "bot", "gone"] });
	const all = { tasks: [mine, task("x")], routines, bots: [{ id: "b", name: "Bum" }] as never };
	const said = (one: Task, checkIns = true) =>
		driversOf(one, all, checkIns, NOW).map(
			({ kind, title, when, off }) => `${kind} ${title} ${when}${off ? " (off)" : ""}`,
		);
	assert.deepEqual(said(mine), [
		"heartbeat cron next at 19:05",
		"hook webhook when called, failed last time",
		"hook bot off (off)",
		"heartbeat Checks in if nothing happens at 19:30",
	]);
	assert.deepEqual(said(task("a", { nextAt: (NOW + 3_600_000) as EpochMs })), ["cron Goes on by itself at 20:00"]);
	assert.deepEqual(said(task("a", { after: "x" })), ["hook Goes on once “x” is done "]);
	assert.deepEqual(said(task("a", { active: true }), false), []);
	assert.deepEqual(said({ ...mine, state: "done" }), []);
	assert.equal(
		movedWords({ active: false, nextAt: (NOW + 3_600_000) as EpochMs }, NOW),
		"Active now, not only at 20:00.",
	);
});

it("tells a bot beside its results what the person took away, and once that its work isn't on the board", () => {
	const taken = (id: string) => ({ id, title: id, done: true, at: NOW });
	const news = new BoardNews({ active: false, taken: [taken("old")] });
	for (let call = 0; call < 4; call++) news.calls(1, "bash");
	news.calls(1, "shixu__blocklings__profile__remember");
	assert.deepEqual(news.news({ active: false, taken: [taken("old")] }, true), []);
	news.calls(1, "bash");
	assert.deepEqual(news.news({ active: false, taken: [] }, false), [], "a routine has nobody to answer");
	assert.match(news.news({ active: false, taken: [] }, true).join(), /nothing of it is on/);
	assert.deepEqual(news.news({ active: false, taken: [] }, true), []);
	const fresh = { ...taken("undone"), at: Date.now() as EpochMs };
	assert.deepEqual(news.news({ active: true, taken: [fresh] }, true), [], "it may still be taken back");
	assert.match(news.news({ active: true, taken: [taken("new")] }, true).join(), /took your task "new"/);
	for (let call = 0; call < 9; call++) news.calls(2, call === 0 ? "shixu__blocklings__profile__add-task" : "bash");
	assert.deepEqual(news.news({ active: false, taken: [taken("new")] }, true), []);
});

it("counts a habit by the week from Monday, and an amount as a whole", () => {
	const habit = goalSet([], { title: "Run", kind: "habit", target: 3, icon: "heart" }, NOW);
	const lastWeek = { at: (weekOf(NOW) - 1) as EpochMs, amount: 1, text: "", bot: "" };
	const run = goalLogged([{ ...habit, log: [lastWeek] }], { id: habit.id }, "b", NOW);
	assert.equal(new Date(weekOf(NOW)).getDay(), 1);
	assert.deepEqual([standsAt(run, NOW), progressWords(run, NOW)], [1, "1 of 3 this week"]);
	assert.deepEqual(barOf(run, NOW), { cells: 3, lit: 1 });
	const fund = goalSet([], { title: "Fund", kind: "amount", target: 3000, unit: "S$", now: 900 }, NOW);
	const more = goalLogged([fund], { id: fund.id, amount: 300, text: "From pay" }, "", NOW);
	assert.equal(progressWords(more, NOW), "S$1,200 of S$3,000");
	assert.deepEqual(barOf(more, NOW), { cells: 10, lit: 4 });
	assert.equal(progressWords({ ...more, unit: "km" }, NOW), "1,200 km of 3,000 km");
	assert.throws(() => goalLogged([fund], { id: fund.id }, "", NOW), /how much/);
	assert.throws(() => goalSet([], { title: "Run", kind: "habit" }, NOW), /target/);
	assert.throws(() => goalSet([], { kind: "open" }, NOW), /title/);
});

it("acts out what a bot does, and draws every scene of every bot", () => {
	const seen = (set: Partial<Task>, mood = "idle", scene?: "read") => sceneOf(task("a", set), { mood, scene });
	assert.equal(seen({ active: true }, "working", "read"), "read");
	assert.equal(seen({ active: true }, "working"), "laptop");
	assert.equal(seen({ active: true }), "idle", "nobody works on it now");
	assert.equal(seen({ state: "waiting", active: true }, "working", "read"), "ask");
	assert.equal(seen({ nextAt: NOW }), "clock");
	assert.equal(seen({}, "working"), "sleep");
	const tool = (name: string, args = {}) => sceneFor(name, args);
	assert.deepEqual(
		[tool("bash"), tool("edit", { path: "a.ts" }), tool("write", { path: "a.md" }), tool("read")],
		["laptop", "hammer", "write", "read"],
	);
	assert.equal(tool("shixu__blocklings__profile__write-memory"), "write");
	assert.equal(tool("shixu__blocklings__profile__search-memory"), "read");
	for (const piece of PIECES)
		for (const tint of TINTS)
			for (const scene of SCENES)
				for (let ms = 0; ms < 10_000; ms += 830) {
					const svg = svgOf((pen) => act(pen, { piece, tint }, scene, ms));
					assert.ok(!/NaN|undefined|Infinity/.test(svg), `${piece} ${scene} at ${ms}`);
				}
	for (const icon of GOAL_ICONS)
		for (let ms = 0; ms < 8000; ms += 166)
			assert.ok(!/NaN|undefined|Infinity/.test(svgOf((pen) => thing(pen, icon, ms, { glad: ms }))));
});

it("shows a phone the board with nothing of a bot's words as markup", () => {
	const bot = { id: "b", name: "Tess", piece: "T", tint: "cyan" } as never;
	const evil = task("a", { active: true, title: "<img src=x onerror=alert(1)>", did: "</style><script>1</script>" });
	const { html } = boardPage("tasks", { tasks: [evil, task("n", { nextAt: NOW })], goals: [] }, [bot], NOW);
	assert.ok(!/<img|<script/.test(html));
	assert.match(html, /Looks again at \d\d:\d\d/);
	assert.match(boardPage("tasks", { tasks: [], goals: [] }, [bot], NOW).html, /Nothing under way/);
	const goal = goalSet([], { title: "Run <b>", kind: "habit", target: 3 }, NOW);
	const page = boardPage("goals", { tasks: [], goals: [goal, { ...goal, state: "paused" } as Goal] }, [bot], NOW).html;
	assert.equal(page.match(/Run &lt;b&gt;/g)?.length, 1);
	assert.notEqual(boardStands([evil], []), boardStands([{ ...evil, didAt: (NOW + 1) as EpochMs }], []));
});

const tool = (name: string, args: unknown) =>
	`await tools.shixu__blocklings__profile__${name}(${JSON.stringify(args)})`;
const script = (code: string) => callAnswer("codemode", { code });
const board = (is: (tasks: readonly Task[]) => boolean) =>
	w!.as(async (ctx) => {
		const { tasks } = await ctx.get(TaskBoard, {});
		return (await until(tasks, ({ rows }) => is(rows), within("the board", ctx))).rows;
	});
const book = <T>(work: (ref: Awaited<ReturnType<typeof bookIn>>, ctx: never) => Promise<T>) =>
	w!.server.host.root(async (ctx) => work(await bookIn(ctx as never), ctx as never), context);
const bookIn = (ctx: { get: (ref: typeof TaskBook, params: object) => unknown }) =>
	ctx.get(TaskBook, {}) as Promise<{
		read(args: object, ctx: never): Promise<{ tasks: Task[]; goals: Goal[] }>;
		putTask(args: { task: Task }, ctx: never): Promise<{ undo: string }>;
	}>;

it("lets a bot keep its tasks, the person change and undo, and no bot touch another's", async () => {
	const add = tool("add_task", { title: "Gym plans", ask: "Compare gym plans", note: "Near campus" });
	const more = tool("add_task", { title: "Tidy notes", inactive: true });
	w = await world([
		script(
			`await tools.shixu__blocklings__profile__list_spaces({}); const one = ${add}; ${more}; return await tools.shixu__blocklings__profile__change_task({ id: one.id, did: "Found three." })`,
		),
		"On it.",
	]);
	const bot = await w.bot("Tess");
	await w.say(bot.session, "Compare gym plans");
	await w.hears(bot.session, "On it.");
	const rows = await board((all) => all.some(({ did }) => did === "Found three."));
	assert.deepEqual(names(rows.map((row) => ({ ...row, id: row.title }))), ["Gym plans!", "Tidy notes"]);
	const gym = rows.find(({ title }) => title === "Gym plans")!;
	assert.deepEqual([gym.bot, gym.steps.length, gym.note], [bot.id, 1, "Near campus"]);
	const doing = await w.as(async (ctx) =>
		until((await ctx.get(TaskBoard, {})).doing, (now) => bot.id in now, within("its figure", ctx)),
	);
	assert.equal(doing[bot.id], "read", "its figure shows what it used, not that it wrote on the board");

	// Done by the person: the next one comes up, and undone both are back.
	const { undo } = await w.as(async (ctx) => (await ctx.get(TaskBoard, {})).endTask({ id: gym.id, done: true }, ctx));
	const after = await board((all) => all.some(({ state }) => state === "done"));
	assert.ok(after.find(({ title }) => title === "Tidy notes")?.active);
	await w.as(async (ctx) => (await ctx.get(TaskBoard, {})).undo({ undo }, ctx));
	const back = await board((all) => all.every(({ state }) => state === "open"));
	assert.deepEqual(names(back.map((row) => ({ ...row, id: row.title }))), ["Gym plans!", "Tidy notes"]);
	await assert.rejects(w.as(async (ctx) => (await ctx.get(TaskBoard, {})).undo({ undo }, ctx)));

	// Another bot, which is no Chief, neither sees nor changes them; the model is the same script again.
	const goals = await w.as(async (ctx) => {
		const at = await ctx.get(TaskBoard, {});
		await at.setGoal({ title: "Run", kind: "habit", target: 3 }, ctx);
		const goal = (await until(at.goals, ({ rows: all }) => all.length === 1, ctx)).rows[0]!;
		await at.logGoal({ id: goal.id }, ctx);
		return (await until(at.goals, ({ rows: all }) => all[0]!.log.length === 1, ctx)).rows;
	});
	assert.equal(goals[0]!.log[0]!.bot, "");

	// A bot that goes takes its tasks with it.
	await w.as(async (ctx) => (await ctx.get(Hub, {})).removeBot({ id: bot.id }, ctx));
	assert.deepEqual(await board((all) => all.length === 0), []);
});

it("keeps a bot from another's task, unless it is a Chief", async () => {
	w = await world([
		script(
			`try { ${tool("close_task", { id: "t1", did: "Mine now." })}; return "took it" } catch (error) { return "refused: " + error.message }`,
		),
		"Tried.",
		script(tool("close_task", { id: "t1", did: "Not needed.", dropped: true })),
		"Closed.",
	]);
	const [tess, bum] = [await w.bot("Tess"), await w.bot("Bum")];
	await book((at, ctx) => at.putTask({ task: task("t1", { bot: bum.id, active: true }) }, ctx));
	await w.say(tess.session, "Close Bum's task");
	const chat = await w.hears(tess.session, "Tried.");
	assert.match(JSON.stringify(chat.entries), /refused: .*no such task/);
	await w.as(async (ctx) => (await ctx.get(Hub, {})).setChief({ id: tess.id, on: true }, ctx));
	await w.say(tess.session, "And now");
	await w.hears(tess.session, "Closed.");
	assert.equal((await board((all) => all[0]?.state === "archived"))[0]?.did, "Not needed.");
});

it("goes on with a task by itself when its time comes, in the background and with its note", async () => {
	w = await world([
		script(`${tool("change_task", { id: "t1", did: "Asked again.", waits: true })}; return "ok"`),
		callAnswer("finish", { outcome: "Asked.", tell: null }),
	]);
	const bot = await w.bot("Tess");
	const due = task("t1", { bot: bot.id, title: "Chase the reply", note: "Ask Lim again.", nextAt: 1 as EpochMs });
	await book((at, ctx) => at.putTask({ task: due }, ctx));
	const [row] = await board((all) => all[0]?.state === "waiting");
	assert.deepEqual([row?.did, row?.active, row?.nextAt], ["Asked again.", true, null]);
	const { background, run } = await w.as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		const over = ({ rows }: { rows: readonly { state: string }[] }) => rows[0]?.state === "quiet";
		const runs = (await until(hub.runs, over, within("the run", ctx))).rows;
		const bots = (await until(hub.bots, () => true, ctx)).rows;
		return { background: bots[0]!.background, run: runs[0]! };
	});
	assert.deepEqual([run.title, run.outcome, run.routine], ["Chase the reply", "Asked.", "task:t1"]);
	const chat = await w.sees(background, () => true);
	assert.match(JSON.stringify(chat.entries), /Ask Lim again\./);
});

it("takes up what came up for a free bot, and goes on after another bot's task", async () => {
	w = await world([callAnswer("finish", { outcome: "Looked.", tell: null })]);
	const [tess, bum] = [await w.bot("Tess"), await w.bot("Bum")];
	const old = (Date.now() - 5 * 60_000) as EpochMs;
	await book(async (at, ctx) => {
		await at.putTask({ task: task("t1", { bot: tess.id, active: true, didAt: old, upAt: old }) }, ctx);
		await at.putTask(
			{ task: task("t2", { bot: bum.id, title: "Book a room", active: true, didAt: Date.now() as EpochMs }) },
			ctx,
		);
		await at.putTask({ task: task("t3", { bot: tess.id, title: "Invite them", after: "t2" }) }, ctx);
	});
	const runs = (many: number) =>
		w!.as(async (ctx) => {
			const list = (await ctx.get(Hub, {})).runs;
			const over = (rows: readonly { state: string }[]) =>
				rows.filter(({ state }) => state === "quiet").length === many;
			return (await until(list, ({ rows }) => over(rows), within(`${many} runs`, ctx))).rows;
		});
	const [first] = await runs(1);
	assert.deepEqual([first?.routine, first?.bot], ["task:t1", tess.id]);
	const looked = await board((all) => all.some(({ look }) => look?.count === 1));
	assert.equal(looked.find(({ id }) => id === "t1")?.upAt, undefined, "once");
	await w.as(async (ctx) => (await ctx.get(TaskBoard, {})).endTask({ id: "t2", done: true }, ctx));
	const second = (await runs(2)).find(({ routine }) => routine === "task:t3");
	assert.match(second?.cause ?? "", /"Book a room"/);
});

it("sends the bot the person's answer, and links the routine it makes for a task", async () => {
	w = await world([
		script(
			`${tool("make_routine", { title: "Watch it", task: "Look.", trigger: { kind: "cron", cron: "0 8 * * *" }, forTask: "t1" })}; ` +
				`try { ${tool("make_routine", { title: "Other", task: "Look.", trigger: { kind: "cron", cron: "0 8 * * *" }, forTask: "none" })} } catch (error) { return error.message }`,
		),
		"The second, then.",
	]);
	const bot = await w.bot("Tess");
	await book((at, ctx) =>
		at.putTask({ task: task("t1", { bot: bot.id, active: true, state: "waiting", did: "Which?" }) }, ctx),
	);
	await w.as(async (ctx) => (await ctx.get(TaskBoard, {})).answerTask({ id: "t1", text: "The second." }, ctx));
	const chat = JSON.stringify((await w.hears(bot.session, "The second, then.")).entries);
	assert.match(chat, /About your task “t1”: The second\./);
	assert.match(chat, /no such task/);
	const [row] = await board((all) => all[0]?.routines?.length === 1);
	assert.deepEqual([row?.state, row?.active, row?.steps.at(-1)?.you], ["open", true, true]);
	const routines = await w.as(async (ctx) => (await until((await ctx.get(Hub, {})).routines, () => true, ctx)).rows);
	assert.deepEqual(
		routines.map(({ id }) => id),
		row?.routines,
		"none is left of the one it couldn't link",
	);

	// A new goal taken back is gone.
	const left = await w.as(async (ctx) => {
		const at = await ctx.get(TaskBoard, {});
		const { undo } = await at.setGoal({ title: "Run", kind: "habit", target: 3 }, ctx);
		await until(at.goals, ({ rows }) => rows.length === 1, ctx);
		await at.undo({ undo }, ctx);
		return (await until(at.goals, ({ rows }) => rows.length === 0, within("no goal", ctx))).rows;
	});
	assert.deepEqual(left, []);
});

it("looks at a goal a day after it was made, then once nothing came to it for a week, never twice a day", () => {
	const DAY = 86_400_000;
	const made = goalSet([], { title: "Run", kind: "habit", target: 3 }, NOW);
	assert.equal(goalDue(made, []), NOW + DAY);
	const looked = NOW + DAY;
	assert.equal(goalDue(made, [], looked), looked + 7 * DAY, "a look that changed nothing isn't repeated daily");
	const run = goalLogged([made], { id: made.id }, "", (NOW + 2 * DAY) as EpochMs);
	assert.equal(goalDue(run, [], looked), NOW + 9 * DAY);
	const serving = { goal: made.id, didAt: (NOW + 5 * DAY) as EpochMs };
	assert.equal(goalDue(run, [serving], looked), NOW + 12 * DAY, "a step on its task counts");
	assert.equal(goalDue(run, [{ ...serving, goal: "other" }], looked), NOW + 9 * DAY);
	assert.equal(goalDue(run, [], NOW + 9 * DAY - 1), NOW + 10 * DAY - 1, "one look a day");
});

it("has the bot of a goal look at it without any task, the Chief for one that is nobody's, and only once", async () => {
	w = await world([callAnswer("finish", { outcome: "Looked.", tell: null })]);
	const [tess, boss] = [await w.bot("Tess"), await w.bot("Boss")];
	const old = (Date.now() - 2 * 86_400_000) as EpochMs;
	const goal = (title: string, set: object) => ({ ...goalSet([], { title }, old), ...set }) as Goal;
	await w.server.host.root(async (ctx) => {
		const at = await ctx.get(TaskBook, {});
		await at.putGoal({ goal: goal("Sleep early", { bot: tess.id, why: "To be awake" }) }, ctx);
		await at.putGoal({ goal: goal("Save up", {}) }, ctx);
		await at.putGoal({ goal: goal("Later", { bot: tess.id, state: "paused" }) }, ctx);
	}, context);
	const runs = (many: number) =>
		w!.as(async (ctx) => {
			const over = (rows: readonly { state: string }[]) =>
				rows.filter(({ state }) => state === "quiet").length === many;
			const list = (await ctx.get(Hub, {})).runs;
			return (await until(list, ({ rows }) => over(rows), within(`${many} runs`, ctx))).rows;
		});
	const [first] = await runs(1);
	assert.deepEqual([first?.routine, first?.bot, first?.outcome], [GOALS, tess.id, "Looked."]);
	const background = async (id: string) =>
		w!.as(async (ctx) => {
			const { rows } = await until((await ctx.get(Hub, {})).bots, () => true, ctx);
			return rows.find((bot) => bot.id === id)!.background;
		});
	const text = JSON.stringify((await w.sees(await background(tess.id), () => true)).entries);
	assert.match(text, /Sleep early.*why: To be awake.*nothing logged yet/);
	assert.doesNotMatch(text, /Save up|Later/);
	await w.as(async (ctx) => (await ctx.get(Hub, {})).setChief({ id: boss.id, on: true }, ctx));
	const both = await runs(2);
	assert.deepEqual(both.map(({ bot }) => bot).sort(), [tess.id, boss.id].sort());
	// Several ticks later nobody looked again.
	await new Promise((resolve) => setTimeout(resolve, 8000));
	assert.equal((await runs(2)).length, 2);
});
