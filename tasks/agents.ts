// What a bot may do with the boards: its own tasks, a Chief those of all, and the person's goals. A bot says what it did;
// when that was is the server's to say.

import { type Context, type EpochMs, epochNow, invalid, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { Bot } from "../model.ts";
import type { Snapshot } from "../own.server.ts";
import { ended, goalLogged, goalSet, type TaskBookRef } from "./book.ts";
import { isFree } from "./follow.ts";
import {
	type Boards,
	type GoalChange,
	type GoalLog,
	isOpen,
	type Scene,
	stepped,
	type Task,
	type TaskChange,
	type TaskEnd,
	type TaskInput,
	timeOf,
} from "./model.ts";

type Asking = { readonly all: Snapshot; readonly bot: Bot; readonly chief: boolean };

/** More open tasks than a bot has: it is adding steps, not tasks. */
const MOST_OPEN = 30;

export function agentTasks(book: TaskBookRef, asking: (ctx: Context) => Promise<Asking>) {
	const read = async (ctx: Context) => ({ ...(await asking(ctx)), ...(await book.read({}, ctx)) });

	const taskOf = ({ tasks, bot, chief }: Asking & Boards, id: string): Task => {
		const task = tasks.find((other) => other.id === id);
		if (task === undefined || (task.bot !== bot.id && !chief)) throw invalid("args", "You have no such task.");
		if (!isOpen(task)) throw invalid("args", "This task is closed. Add a new one if there is more to do.");
		return task;
	};
	/** The bot a Chief hands a task to, by id or name. */
	const handed = ({ all, bot, chief }: Asking, named: string): string => {
		const same = (one: Bot) => one.id === named || one.name.toLowerCase() === named.toLowerCase();
		const found = all.bots.filter(same);
		if (found.length !== 1) throw invalid("args", "There is no such bot.");
		if (found[0]!.id !== bot.id && !chief) throw invalid("args", "Only a Chief gives another bot a task.");
		return found[0]!.id;
	};
	const servesOne = ({ goals }: Boards, goal: string) => {
		if (goal !== "" && !goals.some(({ id }) => id === goal)) throw invalid("args", "There is no such goal.");
	};

	return {
		boards: async (_args: object, ctx: Context): Promise<Boards> => {
			const { tasks, goals, bot, chief } = await read(ctx);
			return {
				tasks: tasks.filter((task) => isOpen(task) && (chief || task.bot === bot.id)),
				goals: goals.filter(({ state }) => state !== "archived"),
			};
		},
		addTask: async (input: TaskInput, ctx: Context): Promise<Task> => {
			const now = await read(ctx);
			const owner = input.bot === undefined ? now.bot.id : handed(now, input.bot);
			const mine = now.tasks.filter((task) => task.bot === owner && isOpen(task));
			const same = mine.find(({ title }) => title.toLowerCase() === input.title.toLowerCase());
			if (same !== undefined) throw invalid("args", `There is this task already: ${same.id}. Change that one.`);
			if (mine.length >= MOST_OPEN) throw invalid("args", "Too many open tasks. Close what is over first.");
			servesOne(now, input.goal ?? "");
			const at = epochNow();
			const last = Math.max(0, ...mine.map(({ rank }) => rank)) + 1;
			const blank: Task = {
				id: uuidv7(),
				bot: owner,
				title: input.title,
				ask: input.ask ?? "",
				active: input.inactive !== true,
				rank: last,
				state: "open",
				did: "",
				didAt: at,
				note: input.note ?? "",
				nextAt: null,
				goal: input.goal ?? "",
				steps: [],
				createdAt: at,
				endedAt: null,
			};
			const task = input.did === undefined ? blank : stepped(blank, input.did, at);
			await book.putTask({ task }, ctx);
			return task;
		},
		changeTask: async (change: TaskChange, ctx: Context): Promise<Task> => {
			const now = await read(ctx);
			const task = changed(taskOf(now, change.id), change, epochNow());
			if (change.goal !== undefined) servesOne(now, change.goal);
			const bot = change.bot === undefined ? task.bot : handed(now, change.bot);
			// What it works on while nothing else is active is.
			const works = change.did !== undefined && change.active === undefined && task.nextAt === null;
			const next = { ...task, bot, active: task.active || (works && isFree(now.tasks, { ...task, bot })) };
			await book.putTask({ task: next }, ctx);
			return next;
		},
		closeTask: async ({ id, did, dropped = false }: TaskEnd, ctx: Context): Promise<Task> => {
			const task = ended(taskOf(await read(ctx), id), !dropped, epochNow(), false, did);
			await book.putTask({ task }, ctx);
			return task;
		},
		setGoal: async (change: GoalChange, ctx: Context) => {
			const now = await read(ctx);
			const goal = goalSet(now.goals, change, epochNow());
			if (goal.bot !== "" && !now.all.bots.some(({ id }) => id === goal.bot))
				throw invalid("args", "bot is the id of a bot, or empty.");
			await book.putGoal({ goal }, ctx);
			return goal;
		},
		logGoal: async (entry: GoalLog, ctx: Context) => {
			const { goals, bot } = await read(ctx);
			const goal = goalLogged(goals, entry, bot.id, epochNow());
			await book.putGoal({ goal }, ctx);
			return goal;
		},
		does: async ({ scene }: { readonly scene: Scene }, ctx: Context) => {
			const { bot } = await asking(ctx);
			return book.does({ bot: bot.id, scene }, ctx);
		},
	};
}

/**
 * `task` as a bot changed it. A step says it goes on, so it ends a wait unless the wait is said anew; a task that waits
 * for a time makes room for another.
 */
export function changed(task: Task, change: TaskChange, now: EpochMs): Task {
	const { title, did, note, active, waits, lookAgain, goal } = change;
	const at = lookAgain === undefined ? undefined : timeOf(lookAgain);
	if (lookAgain !== undefined && at === undefined) throw invalid("args", `There is no time ${lookAgain}.`);
	if (typeof at === "number" && at <= now) throw invalid("args", `${lookAgain} is over. It is ${new Date(now)}.`);
	const next = did === undefined ? task : stepped(task, did, now);
	const waiting = waits ?? (did === undefined && task.state === "waiting");
	const nextAt = waiting ? null : at === undefined ? (did === undefined ? task.nextAt : null) : (at as EpochMs | null);
	return {
		...next,
		...(title === undefined ? {} : { title }),
		...(note === undefined ? {} : { note }),
		...(goal === undefined ? {} : { goal }),
		state: waiting ? "waiting" : "open",
		nextAt,
		active: waiting || (nextAt === null ? (active ?? task.active) : active === true),
	};
}
