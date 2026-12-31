// The shapes stored rows had in earlier versions, kept as they were: a store of any age is read from here up
// (`store.ts`). Never changed.

import {
	arr,
	bool,
	EpochMs,
	int,
	type JsonValue,
	nul,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { BotSettings, type Room, type RoomMessage, type SharedSettings, TimeOrNull } from "./model.ts";
import type { Task } from "./tasks/model.ts";

/** A member while it had a session of its own for each room, its seat. */
const RoomMemberV1 = obj({ bot: str(), session: str(), seen: int({ min: 0 }) });

/** A room while the plugin passed the turns: one bot at a time, in rounds, paused after some. */
export const RoomV1 = obj({
	id: str(),
	name: str({ min: 1, max: 60 }),
	members: arr(RoomMemberV1),
	lead: str(),
	createdAt: EpochMs,
	seq: int({ min: 0 }),
	round: int({ min: 0 }),
	state: oneOf("idle", "talking", "paused"),
	turns: arr(str()),
	next: arr(str()),
	asked: union([obj({ bot: str(), at: EpochMs }), nul()]),
	last: obj({ at: EpochMs, text: str() }),
});

/** A room whose members answered from their seats. */
export const RoomV2 = obj({
	id: str(),
	name: str({ min: 1, max: 60 }),
	members: arr(RoomMemberV1),
	lead: str(),
	createdAt: EpochMs,
	seq: int({ min: 0 }),
	told: int({ min: 0 }),
	last: obj({ at: EpochMs, text: str() }),
});

export function roomV2(old: JsonValue): Static<typeof RoomV2> {
	const { id, name, members, lead, createdAt, seq, last } = old as Static<typeof RoomV1>;
	return { id, name, members, lead, createdAt, seq, told: seq, last };
}

export function roomNow(old: JsonValue): Room {
	const { members, ...room } = old as Static<typeof RoomV2>;
	return {
		...room,
		members: members.map(({ bot, seen }) => ({ bot, turn: false, seen })),
		seats: members.flatMap(({ session }) => (session === "" ? [] : [session])),
	};
}

export const RoomMessageV1 = obj({
	id: str(),
	room: str(),
	seq: int(),
	from: str(),
	name: str(),
	text: str(),
	at: EpochMs,
});

export const RoomMessageV2 = obj({
	id: str(),
	room: str(),
	seq: int(),
	from: str(),
	name: str(),
	to: arr(str()),
	text: str(),
	at: EpochMs,
});

export function messageV2(old: JsonValue): Static<typeof RoomMessageV2> {
	return { ...(old as Static<typeof RoomMessageV1>), to: [] };
}

export function messageNow(old: JsonValue): RoomMessage {
	return { ...(old as Static<typeof RoomMessageV2>), own: false };
}

export const SharedSettingsV1 = obj({
	defaults: BotSettings,
	maxAwake: int({ min: 1, max: 8 }),
	roomRounds: int({ min: 1, max: 10 }),
	playful: bool(),
});

export function settingsNow(old: JsonValue): SharedSettings {
	const { defaults, maxAwake, playful } = old as Static<typeof SharedSettingsV1>;
	return { defaults, maxAwake, playful };
}

const TASK_V1 = {
	id: str(),
	bot: str(),
	title: str({ min: 1, max: 120 }),
	ask: str({ max: 2000 }),
	active: bool(),
	rank: int(),
	state: oneOf("open", "waiting", "done", "archived"),
	did: str({ max: 160 }),
	didAt: EpochMs,
	note: str({ max: 4000 }),
	nextAt: TimeOrNull,
	goal: str(),
	steps: arr(obj({ at: EpochMs, text: str({ max: 160 }), you: bool() })),
	createdAt: EpochMs,
	endedAt: TimeOrNull,
};
/** A task before it could wait for another one and was looked at by itself. */
export const TaskV1 = obj(TASK_V1);
/** A task before routines could belong to it. */
export const TaskV2 = obj({
	...TASK_V1,
	after: opt(str()),
	look: opt(obj({ at: EpochMs, count: int() })),
	upAt: opt(EpochMs),
	held: opt(bool()),
});

export const taskV2 = (old: JsonValue): Static<typeof TaskV2> => old as Static<typeof TaskV1>;

/** What a press ended and Undo took back had kept that step: an open task has none of it. */
export function taskNow(old: JsonValue): Task {
	const task = old as Static<typeof TaskV2>;
	if (task.state !== "open" && task.state !== "waiting") return task;
	const over = (text: string) => text === "Done" || text === "Put away";
	return { ...task, steps: task.steps.filter(({ you, text }) => !you || !over(text)) };
}
