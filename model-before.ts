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
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { BotSettings, type Room, RoomMember, type RoomMessage, type SharedSettings } from "./model.ts";

/** A room while the plugin passed the turns: one bot at a time, in rounds, paused after some. */
export const RoomV1 = obj({
	id: str(),
	name: str({ min: 1, max: 60 }),
	members: arr(RoomMember),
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

export function roomNow(old: JsonValue): Room {
	const { id, name, members, lead, createdAt, seq, last } = old as Static<typeof RoomV1>;
	return { id, name, members, lead, createdAt, seq, told: seq, last };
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

export function messageNow(old: JsonValue): RoomMessage {
	return { ...(old as Static<typeof RoomMessageV1>), to: [] };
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
