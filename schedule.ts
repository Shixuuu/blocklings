// When a routine is due: five-field cron in the Pi's local time, and once. Pure.

import { type EpochMs, invalid } from "@earendil-works/pi-roam/v1";
import type { Bot, Trigger } from "./model.ts";

const RANGES = [
	{ name: "minute", min: 0, max: 59 },
	{ name: "hour", min: 0, max: 23 },
	{ name: "day", min: 1, max: 31 },
	{ name: "month", min: 1, max: 12 },
	{ name: "weekday", min: 0, max: 7 },
] as const;

export type Cron = {
	readonly fields: readonly ReadonlySet<number>[];
	/** Whether day and weekday are both set, when either is enough (as cron does). */
	readonly eitherDay: boolean;
};

/** Reads `minute hour day month weekday`; throws in words a person can act on. */
export function parseCron(text: string): Cron {
	const parts = text.trim().split(/\s+/);
	if (parts.length !== RANGES.length)
		throw invalid(
			"args",
			`A schedule has five fields: minute hour day month weekday ("${text}" has ${parts.length}).`,
		);
	const fields = parts.map((part, index) => fieldOf(part, RANGES[index]!));
	if (fields[4]!.has(7)) fields[4]!.add(0);
	return { fields, eitherDay: !parts[2]!.startsWith("*") && !parts[4]!.startsWith("*") };
}

function fieldOf(text: string, { name, min, max }: (typeof RANGES)[number]): Set<number> {
	const values = new Set<number>();
	for (const piece of text.split(",")) {
		const match = /^(?:(\*)|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(piece);
		const bad = invalid("args", `"${piece}" isn't a valid ${name}: use ${min}-${max}, a list, a range or */n.`);
		if (match === null) throw bad;
		const step = match[4] === undefined ? 1 : Number(match[4]);
		const from = match[1] !== undefined ? min : Number(match[2]);
		const to =
			match[1] !== undefined ? max : match[3] !== undefined ? Number(match[3]) : match[4] !== undefined ? max : from;
		if (step < 1 || from < min || to > max || from > to) throw bad;
		for (let value = from; value <= to; value += step) values.add(value);
	}
	return values;
}

/** The first minute after `after` a schedule names; `undefined`: none in the next five years (30 February). */
export function nextCron(cron: Cron, after: number): EpochMs | undefined {
	const [minutes, hours, days, months, weekdays] = cron.fields as [
		Set<number>,
		Set<number>,
		Set<number>,
		Set<number>,
		Set<number>,
	];
	const at = new Date(after);
	at.setSeconds(0, 0);
	at.setMinutes(at.getMinutes() + 1);
	const end = after + 5 * 366 * 24 * 60 * 60 * 1000;
	while (at.getTime() <= end) {
		const day = cron.eitherDay
			? days.has(at.getDate()) || weekdays.has(at.getDay())
			: days.has(at.getDate()) && weekdays.has(at.getDay());
		if (!months.has(at.getMonth() + 1)) {
			at.setMonth(at.getMonth() + 1, 1);
			at.setHours(0, 0);
		} else if (!day) {
			at.setDate(at.getDate() + 1);
			at.setHours(0, 0);
		} else if (!hours.has(at.getHours())) at.setHours(at.getHours() + 1, 0);
		else if (!minutes.has(at.getMinutes())) at.setMinutes(at.getMinutes() + 1);
		else return at.getTime() as EpochMs;
	}
	return undefined;
}

/** When `trigger` is due next after `now`; `null`: it isn't on a clock. */
export function nextOf(trigger: Trigger, now: EpochMs): EpochMs | null {
	switch (trigger.kind) {
		case "cron":
			return nextCron(parseCron(trigger.cron), now) ?? null;
		case "once":
			return trigger.at;
		case "app":
			return (now + trigger.every * 60_000) as EpochMs;
		case "webhook":
		case "bot":
			return null;
	}
}

/** Refuses a trigger that could never fire. */
export function checkTrigger(
	trigger: Trigger,
	known: { readonly bots: readonly Pick<Bot, "id">[] },
	now: EpochMs,
): void {
	if (trigger.kind === "cron" && nextOf(trigger, now) === null)
		throw invalid("args", `"${trigger.cron}" names no day in the next five years.`);
	if (trigger.kind === "once" && trigger.at <= now) throw invalid("args", "That time has passed.");
	if (trigger.kind === "bot" && !known.bots.some((bot) => bot.id === trigger.bot))
		throw invalid("args", "There is no such bot.");
}

/** Whether `now` is in the quiet hours from `from` to `to` (minutes since midnight; equal: there are none). */
export function isQuiet(now: Date, from: number, to: number): boolean {
	const minute = now.getHours() * 60 + now.getMinutes();
	return from <= to ? minute >= from && minute < to : minute >= from || minute < to;
}
