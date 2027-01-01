// What stands on the two boards of the main page: tasks, what bots do for the person, each with the last thing done; and
// goals, what the person is after for longer. Data only, but for the few rules that say where a task stands.

import { arr, bool, EpochMs, int, num, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { TimeOrNull } from "../model.ts";

/** What a bot's figure on the board acts out. */
export const SCENES = ["laptop", "hammer", "write", "read", "ask", "clock", "idle", "sleep", "done"] as const;
export const Scene = oneOf(...SCENES);
export type Scene = Static<typeof Scene>;

/** One sentence: a row has room for no more. */
export const Did = str({ min: 1, max: 160 });
export const TaskTitle = str({ min: 1, max: 120 });
const Note = str({ max: 4000 });

export const Step = obj({
	at: EpochMs,
	text: str({ max: 160 }),
	/** The person did it on the board. */
	you: bool(),
});
export type Step = Static<typeof Step>;
/** The newest steps a task keeps. */
export const STEPS_KEPT = 20;

export const Task = obj({
	id: str(),
	bot: str(),
	title: TaskTitle,
	/** What the person asked, in their words. */
	ask: str({ max: 2000 }),
	/** In the upper section. Of a bot's open tasks one is at most. */
	active: bool(),
	/** Among a bot's inactive ones the lowest is next. */
	rank: int(),
	/** `waiting`: for the person. */
	state: oneOf("open", "waiting", "done", "archived"),
	/** What was done last, and when. */
	did: str({ max: 160 }),
	didAt: EpochMs,
	/** What a later run needs to go on. */
	note: Note,
	/** When the bot looks at it again by itself. */
	nextAt: TimeOrNull,
	/** The goal it serves; `""`: none. */
	goal: str(),
	/** The newest last. */
	steps: arr(Step),
	createdAt: EpochMs,
	endedAt: TimeOrNull,
	/** The task it goes on after. */
	after: opt(str()),
	/** The last look at it by itself, and how many came to nothing in a row. */
	look: opt(obj({ at: EpochMs, count: int() })),
	/** Since when its bot should be on it: it came up by itself, or the person put it up. */
	upAt: opt(EpochMs),
	/** The person put it down: it doesn't come up by itself. */
	held: opt(bool()),
	/** The routines that serve it. */
	routines: opt(arr(str())),
});
export type Task = Static<typeof Task>;

export const GOAL_ICONS = ["heart", "carrot", "coin", "star"] as const;
export const GoalIcon = oneOf(...GOAL_ICONS);
export type GoalIcon = Static<typeof GoalIcon>;

/** `amount`: a number to reach. `habit`: so many times a week. `open`: only words. */
export const GoalKind = oneOf("amount", "habit", "open");
export type GoalKind = Static<typeof GoalKind>;

const Amount = num({ min: 0, max: 1e12 });
export const LogEntry = obj({
	at: EpochMs,
	/** How much came to it; for a habit, how many times. */
	amount: num({ min: -1e12, max: 1e12 }),
	text: str({ max: 160 }),
	/** The bot that wrote it; `""`: the person. */
	bot: str(),
});
export type LogEntry = Static<typeof LogEntry>;
export const LOG_KEPT = 400;

const GOAL_WORDS = {
	title: str({ min: 1, max: 120 }),
	/** Why it matters to them. */
	why: str({ max: 500 }),
	icon: GoalIcon,
	kind: GoalKind,
	/** What to reach, or how many times a week; 0 where the kind is `open`. */
	target: Amount,
	/** "S$", "km"; `""`: none. */
	unit: str({ max: 12 }),
	/** The bot that looks after it; `""`: none. */
	bot: str(),
	/** The day it is to be reached by, only when the person named one. */
	by: str({ max: 10, pattern: "^(\\d{4}-\\d{2}-\\d{2})?$" }),
};
export const Goal = obj({
	id: str(),
	...GOAL_WORDS,
	/** How far an amount is. A habit's comes from its log (`standsAt`). */
	now: num({ min: -1e12, max: 1e12 }),
	state: oneOf("open", "paused", "archived"),
	/** The newest last. */
	log: arr(LogEntry),
	createdAt: EpochMs,
});
export type Goal = Static<typeof Goal>;

/** What the server keeps of both, for who decides with all of it at once. */
export const Boards = obj({ tasks: arr(Task), goals: arr(Goal) });
export type Boards = Static<typeof Boards>;

// What a bot says of them.

export const TaskInput = obj({
	title: TaskTitle,
	ask: opt(str({ max: 2000 })),
	note: opt(Note),
	did: opt(Did),
	/** Without it the new task is the active one. */
	inactive: opt(bool()),
	goal: opt(str()),
	bot: opt(str()),
});
/** A local time, `""` for none. */
const When = str({ max: 16, pattern: "^(\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2})?$" });
export const TaskChange = obj({
	id: str(),
	title: opt(TaskTitle),
	did: opt(Did),
	note: opt(Note),
	active: opt(bool()),
	waits: opt(bool()),
	lookAgain: opt(When),
	after: opt(str()),
	routines: opt(arr(str(), { max: 20 })),
	goal: opt(str()),
	bot: opt(str()),
});
export type TaskChange = Static<typeof TaskChange>;
export const TaskEnd = obj({ id: str(), did: Did, dropped: opt(bool()) });
export type TaskInput = Static<typeof TaskInput>;
export type TaskEnd = Static<typeof TaskEnd>;

export const GoalChange = obj({
	id: opt(str()),
	title: opt(GOAL_WORDS.title),
	why: opt(GOAL_WORDS.why),
	icon: opt(GoalIcon),
	kind: opt(GoalKind),
	target: opt(Amount),
	unit: opt(GOAL_WORDS.unit),
	bot: opt(str()),
	by: opt(GOAL_WORDS.by),
	/** How far an amount is already. */
	now: opt(num({ min: -1e12, max: 1e12 })),
	state: opt(oneOf("open", "paused", "archived")),
});
export type GoalChange = Static<typeof GoalChange>;
export const GoalLog = obj({ id: str(), amount: opt(num({ min: -1e12, max: 1e12 })), text: opt(Did) });
export type GoalLog = Static<typeof GoalLog>;

// Where a task stands.

/** Whether it is still under way. */
export const isOpen = ({ state }: Pick<Task, "state">): boolean => state === "open" || state === "waiting";

/** The active ones by what happened last, the newest first. */
export const byNews = (a: Task, b: Task): number => b.didAt - a.didAt;
/** The inactive ones: what looks again by itself when its time comes first, then by rank. */
export const byTurn = (a: Task, b: Task): number =>
	(a.nextAt ?? Number.MAX_SAFE_INTEGER) - (b.nextAt ?? Number.MAX_SAFE_INTEGER) || a.rank - b.rank;

/**
 * What changes when `task`, as it is to be, joins the others of `all`: it and those that make room. An active one sends
 * the bot's other active one to the top of the inactive ones; one that steps down or ends has the bot's next one up,
 * unless `alone`. What waits for something or was put down never comes up by itself, and one that waits for the person
 * leaves the place to another.
 */
export function placed(all: readonly Task[], task: Task, now: EpochMs, alone = false): Task[] {
	const others = all.filter(({ id, bot, state }) => id !== task.id && bot === task.bot && state === "open");
	const top = Math.min(0, ...others.map(({ rank }) => rank)) - 1;
	if (task.state === "open" && task.active)
		return [task, ...others.filter(({ active }) => active).map((other) => ({ ...other, active: false, rank: top }))];
	const was = all.find(({ id }) => id === task.id);
	if (alone || was?.active !== true || others.some(({ active }) => active)) return [task];
	const next = nextUp(others);
	return next === undefined ? [task] : [task, { ...next, active: true, upAt: now }];
}

/** Which of a bot's inactive tasks comes up when it has nothing else to do. */
export const nextUp = (inactive: readonly Task[]): Task | undefined =>
	inactive
		.filter((task) => task.nextAt === null && task.after === undefined && task.held !== true)
		.toSorted(byTurn)[0];

/** `task` with what the person did to it: the bot's last sentence and its time stay in the row. */
export const noted = (task: Task, text: string, at: EpochMs): Task => ({
	...task,
	steps: [...task.steps, { at, text: text.slice(0, 160), you: true }].slice(-STEPS_KEPT),
});

/**
 * `now` as it stood in `before`, a change of the person's undone: what a bot did meanwhile stays, what the change itself
 * wrote down goes.
 */
export function takenBack(now: Task, before: Task): Task {
	const { state, active, rank, nextAt, endedAt, title, note, bot, after, held, upAt } = before;
	const known = new Set(before.steps.filter(({ you }) => you).map(({ at }) => at));
	return {
		...without(now, "after", "held", "upAt"),
		...{ state, active, rank, nextAt, endedAt, title, note, bot },
		steps: now.steps.filter(({ you, at }) => !you || known.has(at)),
		...(after === undefined ? {} : { after }),
		...(held === undefined ? {} : { held }),
		...(upAt === undefined ? {} : { upAt }),
	};
}

/** `task` without its marks `keys`: what isn't so any more is left out, not kept empty. */
export function without<K extends "after" | "look" | "upAt" | "held">(task: Task, ...keys: readonly K[]): Task {
	const next = { ...task };
	for (const key of keys) delete next[key];
	return next;
}

const MINUTE = 60_000;
/** What came up is begun after this, so that a person who puts something up can still take it back. */
export const BEGINS_AFTER = 2 * MINUTE;
/** The first look at what stands still, then twice as long after each that came to nothing. */
const LOOKS_AFTER = 30 * MINUTE;
const LOOKS_AT_LEAST = 24 * 60 * MINUTE;
/** So many looks that came to nothing are enough: then the person is asked. */
export const LOOKS_MAX = 5;

/** The looks at `task` since its last step. */
export const looksOf = ({ look, didAt }: Pick<Task, "look" | "didAt">): number =>
	look === undefined || look.at < didAt ? 0 : look.count;

/** When its bot looks at an active task if nobody goes on with it before; `undefined`: it waits for something else. */
export function lookDue(task: Task): number | undefined {
	if (task.state !== "open" || !task.active || task.nextAt !== null || task.after !== undefined) return undefined;
	if (task.upAt !== undefined) return task.upAt + BEGINS_AFTER;
	return Math.max(task.didAt, task.look?.at ?? 0) + Math.min(LOOKS_AFTER * 2 ** looksOf(task), LOOKS_AT_LEAST);
}

/** Whether nobody has gone on with an active task for so long that its bot should look at it. */
export const standsStill = (task: Task, now: number): boolean => now >= (lookDue(task) ?? Number.POSITIVE_INFINITY);

/** Whether a bot has no other active task, so that `task` may be it. */
export const isFree = (all: readonly Task[], task: Pick<Task, "id" | "bot" | "active">): boolean =>
	task.active ||
	!all.some(({ id, bot, state, active }) => id !== task.id && bot === task.bot && state === "open" && active);

const DAY = 24 * 60 * MINUTE;
/** A new goal gets its first look after this; one on its way, once nothing came to it for so long. */
const GOAL_NEW = DAY;
const GOAL_QUIET = 7 * DAY;

/**
 * When its bot should look at an open goal. What counts is progress, and a step on a task that serves it. `looked`: the
 * bot's last look at its goals, once a day at most; one that changed nothing is repeated after a week.
 */
export function goalDue(
	goal: Pick<Goal, "id" | "log" | "createdAt">,
	tasks: readonly Pick<Task, "goal" | "didAt">[],
	looked = 0,
): number {
	const came = [...goal.log.map(({ at }) => at), ...tasks.filter((task) => task.goal === goal.id).map((t) => t.didAt)];
	const quiet = came.length === 0 ? goal.createdAt + GOAL_NEW : Math.max(...came) + GOAL_QUIET;
	return quiet > looked ? Math.max(quiet, looked + DAY) : looked + GOAL_QUIET;
}

/** `task` with a step more. */
export function stepped(task: Task, text: string, at: EpochMs, you = false): Task {
	const steps = [...task.steps, { at, text, you }].slice(-STEPS_KEPT);
	return { ...without(task, "look", "upAt"), steps, did: text, didAt: at };
}

/** The Monday before `now`, or that day, at midnight. */
export function weekOf(now: number): number {
	const day = new Date(now);
	return new Date(day.getFullYear(), day.getMonth(), day.getDate() - ((day.getDay() + 6) % 7)).getTime();
}

/** How far a goal is at `now`: a habit counts this week alone. */
export function standsAt({ kind, now: amount, log }: Pick<Goal, "kind" | "now" | "log">, now: number): number {
	if (kind !== "habit") return amount;
	const since = weekOf(now);
	return log.reduce((sum, entry) => (entry.at >= since ? sum + entry.amount : sum), 0);
}

/** An amount with its unit: "S$1,200", "4 km". */
export function amountWords(value: number, unit: string): string {
	const number = value.toLocaleString("en", { maximumFractionDigits: 2 });
	if (unit === "") return number;
	return /[$€£¥]$/.test(unit) ? `${unit}${number}` : `${number} ${unit}`;
}

/** What a log's entry says: its words, else how much it was. */
export const logWords = ({ text, amount }: LogEntry, { kind, unit }: Pick<Goal, "kind" | "unit">): string =>
	text || (kind !== "amount" ? "Logged." : `${amount < 0 ? "Minus" : "Plus"} ${amountWords(Math.abs(amount), unit)}.`);

/** "S$1,200 of S$3,000", "2 of 3 this week"; `""`: a goal of words alone. */
export function progressWords(goal: Pick<Goal, "kind" | "now" | "log" | "target" | "unit">, now: number): string {
	const at = standsAt(goal, now);
	const say = (value: number) => amountWords(value, goal.unit);
	if (goal.kind === "open") return "";
	return goal.kind === "habit" ? `${at} of ${goal.target} this week` : `${say(at)} of ${say(goal.target)}`;
}

/** A goal's bar: its cells, and how many of them are lit. */
export function barOf(goal: Pick<Goal, "kind" | "now" | "log" | "target">, now: number) {
	const cells = goal.kind === "habit" && goal.target >= 1 && goal.target <= 14 ? Math.round(goal.target) : 10;
	const part = goal.target <= 0 ? 0 : standsAt(goal, now) / goal.target;
	return { cells, lit: Math.max(0, Math.min(cells, Math.floor(part * cells + 1e-6))) };
}

/** What a bot acts out for `task`, by how the bot stands and what it was last seen to use. */
export function sceneOf(
	{ state, active, nextAt, after }: Pick<Task, "state" | "active" | "nextAt" | "after">,
	bot: { readonly mood: string; readonly scene: Scene | undefined },
): Scene {
	if (state === "done") return "done";
	if (state === "archived") return "sleep";
	if (state === "waiting") return "ask";
	if (nextAt !== null || after !== undefined) return "clock";
	if (!active) return "sleep";
	if (bot.mood === "waiting" || bot.mood === "stuck") return "ask";
	return bot.mood === "working" ? (bot.scene ?? "laptop") : "idle";
}

/** A local "2026-12-31 18:00" as a time; `null`: none, `undefined`: no such time. */
export function timeOf(when: string): number | null | undefined {
	if (when === "") return null;
	const [year = 0, month = 0, day = 0, hour = 0, minute = 0] = when.split(/[- :]/).map(Number);
	const at = new Date(year, month - 1, day, hour, minute);
	const same = at.getMonth() === month - 1 && at.getDate() === day && at.getHours() === hour && minute < 60;
	return same ? at.getTime() : undefined;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const two = (value: number) => String(value).padStart(2, "0");
const daysOff = (at: Date, now: Date) =>
	Math.round(
		(new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() -
			new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) /
			86_400_000,
	);
const dayWords = (date: Date) => `${DAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;

/** When something was, as short as a row has room for: "16:20", "Yesterday", "Tue 29 Dec". */
export function pastWords(at: number, now: number = Date.now()): string {
	const date = new Date(at);
	const days = daysOff(date, new Date(now));
	if (days === 0) return `${two(date.getHours())}:${two(date.getMinutes())}`;
	return days === -1 ? "Yesterday" : dayWords(date);
}

/** When it is looked at again: "at 18:00", "tomorrow at 09:00", "on Sat 2 Jan at 09:00". */
export function againWords(at: number, now: number = Date.now()): string {
	const date = new Date(at);
	const days = daysOff(date, new Date(now));
	const day = days === 0 ? "" : days === 1 ? "tomorrow " : `on ${dayWords(date)} `;
	return `${day}at ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** What a task waits for, before what was done last: "Looks again at 18:00. ", "Goes on after Book a room. ". */
export function waitWords(
	{ nextAt, after }: Pick<Task, "nextAt" | "after">,
	all: readonly Task[],
	now?: number,
): string {
	if (nextAt !== null) return `Looks again ${againWords(nextAt, now)}. `;
	if (after === undefined) return "";
	const first = all.find(({ id }) => id === after);
	return first === undefined ? "" : `Goes on after “${first.title}”. `;
}

/** What moving `task` to the other section came to, a time that is dropped by it said. */
export function movedWords({ active, nextAt }: Pick<Task, "active" | "nextAt">, now?: number): string {
	if (active) return "Inactive now.";
	return nextAt === null ? "Active now." : `Active now, not only ${againWords(nextAt, now)}.`;
}
