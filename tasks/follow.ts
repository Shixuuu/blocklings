// Going on with a task by itself: when the time its bot named comes, a run in that bot's background session is told the
// task and its note. The run is a routine's in all but the routine (`routines.ts`).

import { type Ctx, epochNow, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import type { Run } from "../model.ts";
import type { Snapshot } from "../own.server.ts";
import type { TaskBookRef } from "./book.ts";
import { isOpen, type Task } from "./model.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

/** What a run has for its routine when it goes on with a task: this and the task's id. */
const TASK = "task:";
export const taskOfRun = ({ routine }: Pick<Run, "routine">): string | undefined =>
	routine.startsWith(TASK) ? routine.slice(TASK.length) : undefined;

/** Queues a run for each task whose time came. One missed while Pi was off is due once. */
export async function dueTasks(
	book: TaskBookRef,
	all: Snapshot,
	queue: (routine: { readonly id: string; readonly bot: string; readonly title: string }) => Promise<void>,
	ctx: ServerCtx,
): Promise<void> {
	const { tasks } = await book.read({}, ctx);
	const now = epochNow();
	for (const task of tasks) {
		if (task.state !== "open" || task.nextAt === null || task.nextAt > now) continue;
		if (!all.bots.some(({ id }) => id === task.bot)) continue;
		await book.putTask({ task: { ...task, nextAt: null, active: isFree(tasks, task) } }, ctx);
		await queue({ id: TASK + task.id, bot: task.bot, title: task.title });
	}
}

/** Whether a bot has no other active task, so that `task` may be it. */
export const isFree = (all: readonly Task[], task: Task): boolean =>
	task.active ||
	!all.some(({ id, bot, state, active }) => id !== task.id && bot === task.bot && state === "open" && active);

/** What a run that goes on with a task is told; `undefined`: it is over or waits for the person. */
export async function taskRunText(book: TaskBookRef, run: Run, ctx: ServerCtx): Promise<string | undefined> {
	const task = (await book.read({}, ctx)).tasks.find(({ id }) => id === taskOfRun(run));
	if (task === undefined || !isOpen(task) || task.state === "waiting") return undefined;
	return [
		`Go on with your task "${task.title}" (id ${task.id}). Now: ${new Date().toString()}. You named this time yourself.`,
		...(task.ask === "" ? [] : [`What the person asked: ${task.ask}`]),
		task.did === "" ? "Nothing is done yet." : `Done last: ${task.did}`,
		task.note === "" ? "You left no note: look in your memory for how it stands." : `Your note:\n${task.note}`,
		"Do the next step. Then keep the board true: close-task when it is all done; else change-task with did, an up to date " +
			"note, and either waits: true (only the person can go on) or lookAgain (when to go on). This run is no OK for " +
			"anything that needs the person's: ask as always.",
		"End with finish. tell is null unless this is worth interrupting the person for: it is done, or you need them.",
	].join("\n\n");
}
