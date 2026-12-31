// Tasks and goals on the server: their rows, every change of them, and what each bot was last seen to use. No caller is
// checked here: the board (below) lets in the owners alone, and the profile (`profile.ts`) a bot to what is its own.

import {
	type Context,
	type EpochMs,
	EpochMs as EpochMsSchema,
	epochNow,
	evolveTable,
	type FacetHost,
	invalid,
	json,
	map,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	type Reference,
	str,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, newToken } from "@earendil-works/pi-roam/v1/server";
import { TaskV1, TaskV2, taskNow, taskV2 } from "../model-before.ts";
import { Store } from "../own.server.ts";
import { blocklingsPlugin } from "../plugin.ts";
import { sayAsPerson } from "../say.ts";
import { TaskBoard } from "./contract.ts";
import {
	Boards,
	Goal,
	type GoalChange,
	type GoalLog,
	isOpen,
	LOG_KEPT,
	noted,
	placed,
	Scene,
	stepped,
	Task,
	takenBack,
	without,
} from "./model.ts";

const ALL = 5000;
/** What ended stays to be looked up for so long. */
const KEEP_ENDED = 90 * 24 * 3_600_000;
const UNDO_LASTS = 60_000;

const TaskRowsV1 = blocklingsPlugin.table("tasks", {
	version: 1,
	columns: { id: str(), createdAt: EpochMsSchema, data: json(TaskV1, { version: 1 }) },
	key: ["id"],
	indexes: { by_created: ["createdAt"] },
});
/** Version 2: a task may wait for another, and says how often it was looked at. */
const TaskRowsV2 = evolveTable(TaskRowsV1, (t) => t.json("data", json(TaskV2, { version: 2, migrate: taskV2 })));
/** Version 3: routines may belong to a task. */
export const TaskRows = evolveTable(TaskRowsV2, (t) => t.json("data", json(Task, { version: 3, migrate: taskNow })));
export const GoalRows = blocklingsPlugin.table("goals", {
	version: 1,
	columns: { id: str(), createdAt: EpochMsSchema, data: json(Goal, { version: 1 }) },
	key: ["id"],
	indexes: { by_created: ["createdAt"] },
});

const Undo = obj({ undo: str() });

export const TaskBook = blocklingsPlugin.local("task-book", {
	version: 1,
	params: {},
	members: {
		tasks: queries(Task, { all: obj({}) }),
		goals: queries(Goal, { all: obj({}) }),
		doing: map(Scene),
		read: method(obj({}), Boards),
		/** Writes one task as it is to be, with those that make room for it (`placed`). */
		putTask: method(obj({ task: Task }), Undo),
		/** As `putTask`, but nothing comes up for one that steps down. */
		restTask: method(obj({ task: Task }), Undo),
		putGoal: method(obj({ goal: Goal }), Undo),
		dropGoal: method(obj({ id: str() })),
		undo: method(Undo),
		/** What a bot uses now. */
		does: method(obj({ bot: str(), scene: Scene })),
		/** A bot is gone: its tasks go, its goals are nobody's. */
		dropBot: method(obj({ bot: str() })),
		/** Forgets what ended long ago. */
		sweep: method(obj({})),
	},
});
export type TaskBookRef = Reference<typeof TaskBook>;

export function serveTasks(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(TaskBook, (_params, self) => {
		const tasks = self.table(TaskRows);
		const goals = self.table(GoalRows);
		const doing = self.writable<Readonly<Record<string, Scene>>>({});
		/** What rows were before a change, by its token. */
		type Was = {
			readonly tasks: readonly Task[];
			readonly goals: readonly Goal[];
			/** A goal the change made. */
			readonly made: readonly string[];
		};
		const before = new Map<string, Was & { readonly until: number }>();

		const keep = (was: Partial<Was>) => {
			const now = Date.now();
			for (const [old, { until }] of before) if (until < now) before.delete(old);
			const undo = newToken();
			before.set(undo, { until: now + UNDO_LASTS, tasks: [], goals: [], made: [], ...was });
			return { undo };
		};
		const read = (ctx: Context) =>
			self.tx(async (tx) => {
				const rows = await tx.page(tasks, query(TaskRows), ALL);
				const goalRows = await tx.page(goals, query(GoalRows), ALL);
				return { tasks: rows.items.map(({ data }) => data), goals: goalRows.items.map(({ data }) => data) };
			}, ctx);
		const put = (task: Task, alone: boolean, ctx: Context) =>
			self.tx(async (tx) => {
				const all = (await tx.page(tasks, query(TaskRows), ALL)).items.map(({ data }) => data);
				const changed = placed(all, task, epochNow(), alone);
				for (const row of changed) tx.put(tasks, { id: row.id, createdAt: row.createdAt, data: row });
				return keep({ tasks: all.filter(({ id }) => changed.some((row) => row.id === id)) });
			}, ctx);

		return {
			tasks: self.queries(
				tasks,
				{ map: ({ data }) => data, reads: ["data"] },
				{ all: (_args) => query(TaskRows).orderBy((r) => r.createdAt, "desc") },
			),
			goals: self.queries(
				goals,
				{ map: ({ data }) => data, reads: ["data"] },
				{ all: (_args) => query(GoalRows).orderBy((r) => r.createdAt, "asc") },
			),
			doing: self.derive([doing], ([now]) => ({ ...now })),
			read: (_args, ctx) => read(ctx),
			putTask: ({ task }, ctx) => put(task, false, ctx),
			restTask: ({ task }, ctx) => put(task, true, ctx),
			putGoal: ({ goal }, ctx) =>
				self.tx(async (tx) => {
					const was = await tx.get(goals, { id: goal.id });
					tx.put(goals, { id: goal.id, createdAt: goal.createdAt, data: goal });
					return keep(was === undefined ? { made: [goal.id] } : { goals: [was.data] });
				}, ctx),
			dropGoal: ({ id }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(goals, { id });
					return null;
				}, ctx),
			undo: async ({ undo }, ctx) => {
				const was = before.get(undo);
				before.delete(undo);
				if (was === undefined || was.until < Date.now()) throw invalid("args", "It is too late to undo this.");
				await self.tx(async (tx) => {
					for (const data of was.tasks) {
						const now = (await tx.get(tasks, { id: data.id }))?.data ?? data;
						tx.put(tasks, { id: data.id, createdAt: data.createdAt, data: takenBack(now, data) });
					}
					for (const data of was.goals) tx.put(goals, { id: data.id, createdAt: data.createdAt, data });
					for (const id of was.made) tx.delete(goals, { id });
				}, ctx);
				return null;
			},
			does: async ({ bot, scene }) => {
				if (doing.value[bot] !== scene) doing.set({ ...doing.value, [bot]: scene });
				return null;
			},
			dropBot: ({ bot }, ctx) =>
				self.tx(async (tx) => {
					for (const { data } of (await tx.page(tasks, query(TaskRows), ALL)).items)
						if (data.bot === bot) tx.delete(tasks, { id: data.id });
					for (const { data } of (await tx.page(goals, query(GoalRows), ALL)).items)
						if (data.bot === bot)
							tx.put(goals, { id: data.id, createdAt: data.createdAt, data: { ...data, bot: "" } });
					return null;
				}, ctx),
			sweep: async (_args, ctx) => {
				const since = Date.now() - KEEP_ENDED;
				const old = (await read(ctx)).tasks.filter(({ endedAt }) => endedAt !== null && endedAt < since);
				if (old.length > 0)
					await self.tx(async (tx) => {
						for (const { id } of old) tx.delete(tasks, { id });
					}, ctx);
				return null;
			},
		};
	});

	host.serve(
		TaskBoard,
		(_params, _principal, _admitted, self) => {
			const book = self.get(TaskBook, {});
			const store = self.get(Store, {});
			const taskOf = async (id: string, ctx: Context) => {
				const task = (await book.read({}, ctx)).tasks.find((other) => other.id === id);
				if (task === undefined) throw invalid("args", "This task is gone.");
				return task;
			};
			const isBot = async (bot: string, ctx: Context) => {
				if (!(await store.read({}, ctx)).bots.some(({ id }) => id === bot))
					throw invalid("args", "This bot is gone.");
			};
			return {
				tasks: self.list("tasks", [[book.tasks.all, {}]], { first: 500 }).value,
				goals: self.list("goals", [[book.goals.all, {}]], { first: 200 }).value,
				doing: book.doing,
				endTask: async ({ id, done }, ctx) => {
					const task = await taskOf(id, ctx);
					return book.putTask({ task: ended(task, done, epochNow(), true) }, ctx);
				},
				moveTask: async ({ id, active }, ctx) => {
					const was = await taskOf(id, ctx);
					// Put down it keeps what it waits for. Taken up it goes on now, whatever that was.
					if (!active)
						return book.restTask({ task: { ...without(was, "look", "upAt"), active, held: true } }, ctx);
					const task = { ...without(was, "after", "held", "look"), active, state: "open" as const, nextAt: null };
					return book.putTask({ task: { ...task, upAt: epochNow() } }, ctx);
				},
				answerTask: async ({ id, text }, ctx) => {
					const task = await taskOf(id, ctx);
					const bot = (await store.read({}, ctx)).bots.find((one) => one.id === task.bot);
					if (bot === undefined) throw invalid("args", "This bot is gone.");
					await sayAsPerson(bot.session, `About your task “${task.title}”: ${text}`, ctx);
					const next = noted(without(task, "after", "held", "look", "upAt"), text, epochNow());
					return book.putTask({ task: { ...next, state: "open", active: true, nextAt: null } }, ctx);
				},
				editTask: async ({ id, ...set }, ctx) => {
					const was = await taskOf(id, ctx);
					if (set.bot !== undefined) await isBot(set.bot, ctx);
					return book.putTask({ task: { ...was, ...set } }, ctx);
				},
				reopenTask: async ({ id }, ctx) => {
					const task = noted(await taskOf(id, ctx), "Opened again", epochNow());
					return book.putTask({ task: { ...task, state: "open", active: false, endedAt: null } }, ctx);
				},
				setGoal: async (change, ctx) => {
					if (change.bot) await isBot(change.bot, ctx);
					return book.putGoal({ goal: goalSet((await book.read({}, ctx)).goals, change, epochNow()) }, ctx);
				},
				logGoal: async (entry, ctx) =>
					book.putGoal({ goal: goalLogged((await book.read({}, ctx)).goals, entry, "", epochNow()) }, ctx),
				dropGoal: ({ id }, ctx) => book.dropGoal({ id }, ctx),
				undo: (args, ctx) => book.undo(args, ctx),
			};
		},
		{ admit: admitOwner },
	);
}

/** `task` over: done, or put away. */
export function ended(task: Task, done: boolean, at: EpochMs, you = false, did = done ? "Done" : "Put away"): Task {
	if (!isOpen(task)) return task;
	// What the bot said last says more than that a press ended it.
	const last = you ? noted(task, did, at) : stepped(task, did, at);
	return { ...last, state: done ? "done" : "archived", active: false, nextAt: null, endedAt: at };
}

function goalOf(all: readonly Goal[], id: string): Goal {
	const goal = all.find((other) => other.id === id);
	if (goal === undefined) throw invalid("args", "There is no such goal.");
	return goal;
}

/** The goal of `change.id` with the change, or a new one. */
export function goalSet(all: readonly Goal[], { id, ...set }: GoalChange, now: EpochMs): Goal {
	const fresh: Goal = {
		id: uuidv7(),
		title: set.title ?? "",
		why: "",
		icon: "star",
		kind: "open",
		target: 0,
		unit: "",
		bot: "",
		by: "",
		now: 0,
		state: "open",
		log: [],
		createdAt: now,
	};
	const goal: Goal = { ...(id === undefined ? fresh : goalOf(all, id)), ...set };
	if (goal.title.trim() === "") throw invalid("args", "A goal needs a title.");
	if (goal.kind !== "open" && goal.target <= 0)
		throw invalid("args", "Say the target: a number to reach, or how many times a week.");
	return goal;
}

/** The goal with progress more: an amount grows by it, a habit counts it, once unless said. */
export function goalLogged(all: readonly Goal[], { id, amount, text = "" }: GoalLog, bot: string, now: EpochMs): Goal {
	const goal = goalOf(all, id);
	const added = amount ?? (goal.kind === "habit" ? 1 : 0);
	if (goal.kind === "amount" && added === 0) throw invalid("args", "Say how much came to it.");
	if (goal.kind === "open" && text === "") throw invalid("args", "Say what happened.");
	const log = [...goal.log, { at: now, amount: added, text, bot }].slice(-LOG_KEPT);
	return { ...goal, log, now: goal.kind === "amount" ? goal.now + added : goal.now };
}
