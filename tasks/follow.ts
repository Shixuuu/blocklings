// Going on with a task by itself. Three things begin a run in its bot's background session, told the task and its note:
// the time its bot named, the task it waited for, and a look at what has stood still, or came up, while its bot was
// free. A free bot with no such task looks at its goals, when nothing came to one for a while. The run is a routine's in all but the routine (`routines.ts`).

import { type Ctx, epochNow, type PiRoamPrincipal, type Reference, type SessionId } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import type { AutoBookRef } from "../auto/book.ts";
import { type Bot, GOALS, type Run } from "../model.ts";
import type { Snapshot, Store } from "../own.server.ts";
import { attentionOf } from "../places.ts";
import type { RunKind } from "../run-lines.ts";
import type { TaskBookRef } from "./book.ts";
import {
	type Goal,
	goalDue,
	isFree,
	isOpen,
	LOOKS_MAX,
	logWords,
	looksOf,
	nextUp,
	progressWords,
	standsStill,
	stepped,
	type Task,
	without,
} from "./model.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;
type Queue = (
	routine: { readonly id: string; readonly bot: string; readonly title: string },
	cause: string,
) => Promise<void>;

/** What a run has for its routine when it goes on with a task: this and the task's id. */
const TASK = "task:";
export const taskOfRun = ({ routine }: Pick<Run, "routine">): string | undefined =>
	routine.startsWith(TASK) ? routine.slice(TASK.length) : undefined;

/** Why a run goes on with a task, in the words it is told. */
const TIMED = "You named this time yourself.";
const AFTER = "The task it waited for is closed: ";
const LOOK = "Nothing was done on it for a while, so look how it stands.";
const UP = "Its turn has come: you have nothing else active.";

/** Its sign in the chat. */
export const kindOfTaskRun = ({ cause }: Pick<Run, "cause">): RunKind =>
	cause === TIMED ? "cron" : cause.startsWith(AFTER) ? "hook" : "heartbeat";
const isLook = ({ cause }: Pick<Run, "cause">) => cause === LOOK || cause === UP;

/** A bot looks at its tasks by itself so often a day at most. */
export const LOOKS_A_DAY = 12;
/** A bot that just finished something is left alone so long: the person may be about to answer. */
const LEFT_ALONE = 10 * 60_000;

/** The open goals `bot` looks after. Those nobody was named for are the Chief's. */
function goalsOf(bot: Bot, goals: readonly Goal[], { bots, chiefs }: Snapshot): Goal[] {
	const chief = bots.find(({ id }) => chiefs.includes(id))?.id;
	return goals.filter((goal) => goal.state === "open" && (goal.bot || chief) === bot.id);
}

type Following = {
	readonly book: TaskBookRef;
	readonly auto: AutoBookRef;
	readonly store: Reference<typeof Store>;
	/** By bot: when it was last seen to work. */
	readonly busy: Map<string, number>;
};

/** Queues a run for each task that goes on now. One missed while Pi was off is due once. */
export async function goOnWithTasks(at: Following, all: Snapshot, queue: Queue, ctx: ServerCtx): Promise<void> {
	const { book } = at;
	const { tasks } = await book.read({}, ctx);
	const now = epochNow();
	const begins = async (task: Task, cause: string) => {
		await book.putTask({ task }, ctx);
		await queue({ id: TASK + task.id, bot: task.bot, title: task.title }, cause);
	};
	for (const task of tasks) {
		if (task.state !== "open" || !all.bots.some(({ id }) => id === task.bot)) continue;
		if (task.nextAt !== null) {
			if (task.nextAt <= now) await begins({ ...task, nextAt: null, active: isFree(tasks, task) }, TIMED);
		} else if (task.after !== undefined) {
			const first = tasks.find(({ id }) => id === task.after);
			if (first === undefined || !isOpen(first))
				await begins(
					{ ...without(task, "after"), active: isFree(tasks, task) },
					`${AFTER}${first === undefined ? "it is gone." : `"${first.title}": ${first.did}`}`,
				);
		}
	}
	if (at.auto.settings.value.checkIns) await lookAtOne(at, all, begins, queue, ctx);
}

/** Has one bot that is free look at the task it should be on, if one stands still, else at its goals: one at a time. */
async function lookAtOne(
	{ book, auto, store, busy }: Following,
	all: Snapshot,
	begins: (task: Task, cause: string) => Promise<void>,
	queue: Queue,
	ctx: ServerCtx,
): Promise<void> {
	const { tasks, goals } = await book.read({}, ctx);
	const now = epochNow();
	const runs = await store.openRuns({}, ctx);
	if (runs.some((run) => run.routine === GOALS || (taskOfRun(run) !== undefined && isLook(run)))) return;
	for (const bot of all.bots) {
		if ((auto.looks.value[bot.id] ?? 0) >= LOOKS_A_DAY || runs.some((run) => run.bot === bot.id)) continue;
		const mine = tasks.filter((task) => task.bot === bot.id && task.state === "open");
		const active = mine.find((task) => task.active);
		const task = active ?? raised(mine, now);
		if (task === undefined || !standsStill(task, now)) {
			const own = goalsOf(bot, goals, all);
			if (!own.some((goal) => goalDue(goal, tasks) <= now)) continue;
			const last = await store.lastRun({ routine: GOALS, bot: bot.id, before: now }, ctx);
			if (!own.some((goal) => goalDue(goal, tasks, last?.at) <= now)) continue;
			if (!(await isFreeNow(bot, busy, now, ctx))) continue;
			await auto.looked({ bot: bot.id }, ctx);
			await queue({ id: GOALS, bot: bot.id, title: "Goals" }, "");
			return;
		}
		if (!(await isFreeNow(bot, busy, now, ctx))) continue;
		if (looksOf(task) >= LOOKS_MAX) {
			const did = `Stuck: ${LOOKS_MAX} looks brought it no further. How should I go on?`;
			await book.putTask({ task: { ...stepped(task, did, now), state: "waiting" } }, ctx);
			return;
		}
		await auto.looked({ bot: bot.id }, ctx);
		const look = { at: now, count: looksOf(task) + 1 };
		await begins({ ...without(task, "upAt"), look }, task.upAt === undefined ? LOOK : UP);
		return;
	}
}

/** The task that comes up for a bot that has none active, once it has lain there for a moment. */
function raised(mine: readonly Task[], now: number): Task | undefined {
	const next = nextUp(mine);
	return next === undefined ? undefined : { ...next, active: true, upAt: Math.min(next.didAt, now) as Task["didAt"] };
}

async function isFreeNow(bot: Bot, busy: Map<string, number>, now: number, ctx: ServerCtx): Promise<boolean> {
	for (const session of [bot.session, bot.background]) {
		if (session === "") continue;
		const attention = await attentionOf(session, ctx);
		// What waits for the person's OK is no reason to begin something else beside it.
		if (attention === "working" || attention === "needs-you") {
			busy.set(bot.id, now);
			return false;
		}
	}
	return now - (busy.get(bot.id) ?? 0) >= LEFT_ALONE;
}

const SAID_MAX = 1500;

/** What a run that goes on with a task is told; `undefined`: it is over or waits for the person. */
export async function taskRunText(book: TaskBookRef, bot: Bot, run: Run, ctx: ServerCtx): Promise<string | undefined> {
	const task = (await book.read({}, ctx)).tasks.find(({ id }) => id === taskOfRun(run));
	if (task === undefined || !isOpen(task) || task.state === "waiting") return undefined;
	const control = await ctx.get(SessionControl, { session: bot.session as SessionId });
	const said = (await control.answer({}, ctx)).answers.at(-1);
	return [
		`Go on with your task "${task.title}" (id ${task.id}). Now: ${new Date().toString()}. ${run.cause}`,
		...(task.ask === "" ? [] : [`What the person asked: ${task.ask}`]),
		task.did === "" ? "Nothing is done yet." : `Done last (${new Date(task.didAt).toString()}): ${task.did}`,
		task.note === "" ? "You left no note: look in your memory for how it stands." : `Your note:\n${task.note}`,
		...(said === undefined
			? []
			: [
					`What you said last in your main chat, perhaps on something else (${new Date(said.at).toString()}):\n` +
						`<said>\n${said.text.slice(-SAID_MAX)}\n</said>`,
				]),
		"Do the next step if you can do it well from here: this session sees neither your main chat nor its files' history. " +
			"What is large, risky or can't be undone, such as code that goes live, isn't begun here: say with waits that you " +
			"are ready to go on in the chat. This run is no OK for anything that needs the person's: ask as always.",
		"Then keep the board true, always: close-task when it is all done; else change-task with did (only what you really " +
			"did), an up to date note, and what comes next: waits: true (only the person can go on; did is the question), " +
			"lookAgain (a time to go on) or after (another task's id). Is it done already, or waiting for an answer? Then say so " +
			"there and do nothing else.",
		"End with finish. tell is null unless this is worth interrupting the person for: it is done, or you need them.",
	].join("\n\n");
}

/** What a look at a bot's goals is told; `undefined`: none is open any more. */
export async function goalsRunText(
	{ book, store }: Pick<Following, "book" | "store">,
	all: Snapshot,
	bot: Bot,
	run: Run,
	ctx: ServerCtx,
): Promise<string | undefined> {
	const { tasks, goals } = await book.read({}, ctx);
	const now = epochNow();
	const own = goalsOf(bot, goals, all);
	if (own.length === 0) return undefined;
	const last = await store.lastRun({ routine: GOALS, bot: bot.id, before: run.at }, ctx);
	const line = (goal: Goal) => {
		const entry = goal.log.at(-1);
		const serving = tasks.filter((task) => isOpen(task) && task.goal === goal.id).map(({ title }) => `"${title}"`);
		return [
			`- "${goal.title}" (id ${goal.id})`,
			...[progressWords(goal, now), goal.by && `by ${goal.by}`, goal.why && `why: ${goal.why}`].filter(Boolean),
			entry === undefined
				? "nothing logged yet"
				: `last (${new Date(entry.at).toDateString()}): ${logWords(entry, goal)}`,
			...(serving.length === 0 ? [] : [`open tasks for it: ${serving.join(", ")}`]),
		].join("; ");
	};
	return [
		`Look at the person's goals that are yours to look after. Now: ${new Date().toString()}. To at least one of them ` +
			"nothing came for a while.",
		own.map(line).join("\n"),
		...(last === null || (last.news || last.outcome) === ""
			? []
			: [
					`What came of your last look (${new Date(last.at).toString()}):\n` +
						`<last>\n${(last.news || last.outcome).slice(0, SAID_MAX)}\n</last>`,
				]),
		"Be of use, not a reminder: see in your memory and connected apps whether something came to a goal and log-goal what " +
			"you really find there, never a guess. Then look for the one next step that helps most, and do what you can of it " +
			"now, such as finding out or preparing something. What is large, or can't be undone, you only suggest. This run " +
			"is no OK for anything that needs the person's.",
		"End with finish. tell is null unless you have something of use to say: progress you found, or one concrete next " +
			"step, in a sentence or two for all goals together. Never what you said last time, and never only that nothing happened.",
	].join("\n\n");
}

/** What a run of a routine is told of the task it serves; `""`: none that is open. */
export async function servedTask(book: TaskBookRef, routine: string, ctx: ServerCtx): Promise<string> {
	const { tasks } = await book.read({}, ctx);
	const task = tasks.find((one) => isOpen(one) && one.routines?.includes(routine));
	if (task === undefined) return "";
	return (
		`It serves the task "${task.title}" (id ${task.id}) on the person's Tasks board; last there: ${task.did || "nothing yet"}. ` +
		`If something they would want to know has changed since, say it there with change-task (did). That changes nothing of what the task waits for.`
	);
}
