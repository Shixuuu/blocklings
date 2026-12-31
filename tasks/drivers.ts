// What keeps a task going, as its row and its page say it: the time its bot named, the task it waits for, its routines,
// and the look its bot takes when nothing happens. Each has the sign its runs have in a chat (`run-lines.ts`). Pure.

import type { Bot, Routine } from "../model.ts";
import { type RunKind, runKind } from "../run-lines.ts";
import { againWords, isOpen, lookDue, type Task } from "./model.ts";

export type Driver = {
	readonly id: string;
	readonly kind: RunKind;
	readonly title: string;
	/** When it is next, or what sets it off. */
	readonly when: string;
	readonly off: boolean;
	readonly failed: boolean;
};

export function driversOf(
	task: Task,
	{
		tasks,
		routines,
		bots,
	}: { readonly tasks: readonly Task[]; readonly routines: readonly Routine[]; readonly bots: readonly Bot[] },
	checkIns: boolean,
	now: number,
): Driver[] {
	if (!isOpen(task)) return [];
	const plain = { off: false, failed: false };
	const drivers: Driver[] = [];
	if (task.nextAt !== null)
		drivers.push({
			...plain,
			id: "time",
			kind: "cron",
			title: "Goes on by itself",
			when: againWords(task.nextAt, now),
		});
	const first = task.after === undefined ? undefined : tasks.find(({ id }) => id === task.after);
	if (first !== undefined)
		drivers.push({ ...plain, id: "after", kind: "hook", title: `Goes on once “${first.title}” is done`, when: "" });
	for (const routine of task.routines?.flatMap((id) => routines.find((one) => one.id === id) ?? []) ?? [])
		drivers.push({
			id: routine.id,
			kind: runKind(routine.id, routine.title, routine.trigger, now) ?? "cron",
			title: routine.title,
			when: routineWhen(routine, bots, now),
			off: !routine.on,
			failed: routine.failures > 0,
		});
	const due = checkIns ? lookDue(task) : undefined;
	if (due !== undefined)
		drivers.push({
			...plain,
			id: "look",
			kind: "heartbeat",
			title: task.upAt === undefined ? "Checks in if nothing happens" : "Starts by itself",
			when: due <= now ? "soon" : againWords(due, now),
		});
	return drivers;
}

function routineWhen({ on, nextAt, trigger, failures }: Routine, bots: readonly Bot[], now: number): string {
	if (!on) return "off";
	const failed = failures > 0 ? ", failed last time" : "";
	if (nextAt !== null && trigger.kind !== "app") return `next ${againWords(nextAt, now)}${failed}`;
	switch (trigger.kind) {
		case "app":
			return `every ${trigger.every} min${failed}`;
		case "bot":
			return `after ${bots.find(({ id }) => id === trigger.bot)?.name ?? "another bot"}${failed}`;
		default:
			return `when called${failed}`;
	}
}
