// The line a finished routine run leaves in its bot's chat (run-line.tsx): what kind of run it was, and the streak of
// runs that came one after another with nothing said in between. Pure.

import { GOALS, type Trigger, WAKE } from "./model.ts";
import { nextCron, parseCron } from "./schedule.ts";

/** `cron`: work on a schedule. `heartbeat`: a frequent check that all is well. `hook`: something happened. */
export type RunKind = "cron" | "heartbeat" | "hook";

export type RunItem = {
	/** The run's id. */
	readonly id: string;
	readonly kind: RunKind;
	readonly title: string;
	readonly at: number;
	readonly failed: boolean;
	/** The start of what it said, for when the page no longer holds the run. */
	readonly said: string;
};

/** A streak: its newest runs, oldest first, and how many there were in all. */
export type RunStreak = { runs: RunItem[]; count: number };

export const SAID_MAX = 600;
export const STREAK_KEPT = 30;

const HEARTBEAT = /\b(heart ?beat|watch ?dog|liveness|keep[- ]?alive|health[- ]?check)\b/i;
const HOUR = 60 * 60 * 1000;

/**
 * No trigger is a heartbeat's own: it is a routine on the clock that is named as one, or that comes round at least
 * hourly. What an event sets off is a hook whatever it is named. `undefined`: no run of a routine's.
 */
export function runKind(
	routine: string,
	title: string,
	trigger: Trigger | undefined,
	now: number,
): RunKind | undefined {
	if (routine === WAKE) return "hook";
	if (routine === GOALS) return "heartbeat";
	if (trigger === undefined) return undefined;
	if (trigger.kind !== "cron" && trigger.kind !== "once") return "hook";
	if (HEARTBEAT.test(title)) return "heartbeat";
	return trigger.kind === "cron" && oftenerThanHourly(trigger.cron, now) ? "heartbeat" : "cron";
}

/** By the shortest of its next few gaps: one kept to office hours is as frequent at night. */
function oftenerThanHourly(cron: string, now: number): boolean {
	const read = parseCron(cron);
	let last = nextCron(read, now);
	for (let step = 0; step < 4 && last !== undefined; step++) {
		const next = nextCron(read, last);
		if (next !== undefined && next - last <= HOUR) return true;
		last = next;
	}
	return false;
}

/** `before`, the streak that is the last thing in the chat, with `run` after it. */
export function addRun(before: RunStreak | undefined, run: RunItem): RunStreak {
	return { runs: [...(before?.runs ?? []), run].slice(-STREAK_KEPT), count: (before?.count ?? 0) + 1 };
}
