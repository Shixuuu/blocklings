// What a bot may do with the boards: its own tasks, a Chief those of all, and the person's goals. A bot says what it did;
// when that was is the server's to say.

import { type Context, type EpochMs, epochNow, invalid, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { Bot } from "../model.ts";
import type { Snapshot } from "../own.server.ts";
import { ended, goalLogged, goalSet, type TaskBookRef } from "./book.ts";
import {
	type Boards,
	type GoalChange,
	type GoalLog,
	isFree,
	isOpen,
	type Scene,
	stepped,
	type Task,
	type TaskChange,
	type TaskEnd,
	type TaskInput,
	timeOf,
	without,
} from "./model.ts";

type Asking = {
	readonly all: Snapshot;
	readonly bot: Bot;
	readonly chief: boolean;
	/** The routine whose run asks; `""`: none does. */
	readonly routine: string;
};

/** A bot that names one time after another would never rest. */
const SOONEST = 5 * 60_000;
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
			const was = taskOf(now, change.id);
			const task = changed(was, change, epochNow(), was.routines?.includes(now.routine) === true);
			if (change.goal !== undefined) servesOne(now, change.goal);
			for (const id of change.routines ?? []) {
				const routine = now.all.routines.find((one) => one.id === id);
				if (routine === undefined || (routine.bot !== now.bot.id && !now.chief))
					throw invalid("args", `You have no routine ${id}: give its id as list-routines has it.`);
			}
			if (change.after !== undefined) {
				const first = now.tasks.find(({ id }) => id === change.after);
				if (first === undefined || first.id === task.id) throw invalid("args", "after is the id of another task.");
				if (!isOpen(first)) throw invalid("args", `That task is closed already: ${first.did}`);
			}
			const bot = change.bot === undefined ? task.bot : handed(now, change.bot);
			// What it works on while nothing else is active is.
			const works =
				now.routine === "" &&
				change.did !== undefined &&
				change.active === undefined &&
				task.nextAt === null &&
				!task.after;
			const next = { ...task, bot, active: task.active || (works && isFree(now.tasks, { ...task, bot })) };
			await book.putTask({ task: next }, ctx);
			return next;
		},
		/** The routines a task of its has already. */
		servedBy: async (id: string, ctx: Context): Promise<readonly string[]> =>
			taskOf(await read(ctx), id).routines ?? [],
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
 * for a time makes room for another. `aside`: a routine that serves the task says it, which ends nothing.
 */
export function changed(task: Task, change: TaskChange, now: EpochMs, aside = false): Task {
	const { title, did, note, active, waits, lookAgain, goal, after, routines } = change;
	const at = lookAgain === undefined ? undefined : timeOf(lookAgain);
	if (lookAgain !== undefined && at === undefined) throw invalid("args", `There is no time ${lookAgain}.`);
	if (typeof at === "number" && at > now && at - now < SOONEST)
		throw invalid("args", "Name a time at least five minutes ahead, or go on now.");
	if (typeof at === "number" && at <= now) throw invalid("args", `${lookAgain} is over. It is ${new Date(now)}.`);
	const said = did === undefined ? task : stepped(task, did, now);
	// The question the person sees stays: a routine's word is only a step beside it.
	const beside = aside && task.state === "waiting" ? { ...said, did: task.did, didAt: task.didAt } : said;
	const past = did === undefined || aside ? beside : without(said, "after");
	const next = active === undefined ? past : without(past, "held");
	const goesOn = did !== undefined && !aside;
	const waiting = waits ?? (!goesOn && task.state === "waiting");
	const nextAt = waiting ? null : at === undefined ? (goesOn ? null : task.nextAt) : (at as EpochMs | null);
	return {
		...(waiting ? without(next, "after") : next),
		...(title === undefined ? {} : { title }),
		...(note === undefined ? {} : { note }),
		...(goal === undefined ? {} : { goal }),
		...(routines === undefined ? {} : { routines: [...new Set(routines)] }),
		...(after === undefined || waiting ? {} : { after }),
		state: waiting ? "waiting" : "open",
		nextAt,
		active:
			waiting ||
			(nextAt === null && (after ?? (goesOn ? undefined : task.after)) === undefined
				? (active ?? task.active)
				: active === true),
	};
}
