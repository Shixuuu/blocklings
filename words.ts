// Times and triggers in words a person would use.

import type { Routine, Trigger } from "./model.ts";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** "Every weekday at 08:30", for the schedules the form makes; any other cron as it is written. */
export function cronWords(cron: string): string {
	const [minute, hour, day, month, weekday] = cron.trim().split(/\s+/);
	if (month !== "*" || minute === undefined || weekday === undefined) return `Cron: ${cron}`;
	const every = /^\*\/(\d+)$/.exec(minute)?.[1];
	if (every !== undefined && hour === "*" && day === "*" && weekday === "*") return `Every ${every} minutes`;
	if (hour === "*" && day === "*" && weekday === "*" && /^\d+$/.test(minute))
		return `Every hour at :${minute.padStart(2, "0")}`;
	if (!/^\d+$/.test(minute) || hour === undefined || !/^\d+$/.test(hour)) return `Cron: ${cron}`;
	const at = `at ${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
	if (day === "*" && weekday === "*") return `Every day ${at}`;
	if (day === "*" && weekday === "1-5") return `Every weekday ${at}`;
	if (day === "*" && /^[0-6]$/.test(weekday)) return `Every ${DAYS[Number(weekday)]} ${at}`;
	if (day !== undefined && /^\d+$/.test(day) && weekday === "*") return `On day ${day} of every month ${at}`;
	return `Cron: ${cron}`;
}

export function triggerWords(
	trigger: Trigger,
	names: { bot: (id: string) => string; app: (id: string) => string },
): string {
	switch (trigger.kind) {
		case "cron":
			return cronWords(trigger.cron);
		case "once":
			return `Once, ${momentWords(trigger.at)}`;
		case "webhook":
			return "When its address is called";
		case "bot":
			return `When ${names.bot(trigger.bot)} finishes a routine`;
		case "app":
			return `Watches ${names.app(trigger.app)} every ${trigger.every} min: ${trigger.watch}`;
	}
}

/** When a routine is due and how it went last: "next today 18:00 · last ran today 08:00 · failed 2 times in a row". */
export function standingWords(
	{ on, nextAt, lastAt, failures, trigger }: Pick<Routine, "on" | "nextAt" | "lastAt" | "failures" | "trigger">,
	now: number = Date.now(),
): string {
	const failed = failures === 1 ? "failed" : `failed ${failures} times in a row`;
	return [
		// What runs once says when already.
		...(on && nextAt !== null && trigger.kind !== "once" ? [`next ${momentWords(nextAt, now)}`] : []),
		lastAt === null ? "not run yet" : `last ran ${momentWords(lastAt, now)}`,
		...(failures === 0 ? [] : [failed]),
	].join(" · ");
}

/** The order of routines of several bots: those on by when they are due, then those on without a clock, then the rest. */
export function byDue(a: Routine, b: Routine): number {
	const due = ({ on, nextAt }: Routine) => (on ? (nextAt ?? Number.MAX_VALUE) : Number.POSITIVE_INFINITY);
	const [first, second] = [due(a), due(b)];
	return first === second ? b.createdAt - a.createdAt : first < second ? -1 : 1;
}

/** A moment, near ones by day. */
export function momentWords(at: number, now: number = Date.now()): string {
	const date = new Date(at);
	const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
	const days = Math.round((midnight(date) - midnight(new Date(now))) / 86_400_000);
	if (days === 0) return `today ${time}`;
	if (days === 1) return `tomorrow ${time}`;
	if (days === -1) return `yesterday ${time}`;
	return `${date.toLocaleDateString([], { day: "numeric", month: "short" })} ${time}`;
}

function midnight(date: Date): number {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Minutes since midnight as a clock field's value, and back. */
export function clockOf(minutes: number): string {
	return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export function minutesOf(clock: string): number | undefined {
	const match = /^(\d\d):(\d\d)$/.exec(clock);
	if (match === null) return undefined;
	const [hours, minutes] = [Number(match[1]), Number(match[2])];
	return hours > 23 || minutes > 59 ? undefined : hours * 60 + minutes;
}
