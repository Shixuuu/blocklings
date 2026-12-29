// Group chats on the server. A room is a view: each bot works in its one chat, whoever asked. Bots write to each other
// there over Pi Roam's agent to agent (`network.ts`); what they send, and what they answer to something that came from the
// room (`turns.ts`), is shown in it as it happens (`group-chats.ts`). What the person says in a room goes to the chats of
// whoever they name, else the lead's; the others are told of it with the next message that reaches them from the room.

import {
	type Ctx,
	epochNow,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { GroupEntry } from "./contract.ts";
import { type Bot, ROOM_MAX, type Room, type RoomMember, type RoomMessage } from "./model.ts";
import { showToBots } from "./network.ts";
import type { Snapshot, Store } from "./own.server.ts";
import { archivePlace } from "./places.ts";
import { type Began, botAt, placeOf, sharedRooms } from "./turns.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;
type StoreRef = Reference<typeof Store>;

/** The most of what was said before that a bot is told with a message. */
const EARLIER_MAX = 30_000;
/** How far back a room is read for who asked whom. */
const LOOKS_BACK = 200;

/** The members `text` names with @name, in the order named. */
export function mentioned(text: string, members: readonly Pick<Bot, "id" | "name">[]): string[] {
	const lower = text.toLowerCase();
	const found: { readonly id: string; readonly at: number }[] = [];
	// Longest names first, so "@Ann Lee" is not also "@Ann".
	const taken = new Set<number>();
	for (const { id, name } of members.toSorted((a, b) => b.name.length - a.name.length)) {
		const tag = `@${name.toLowerCase()}`;
		for (let at = lower.indexOf(tag); at >= 0; at = lower.indexOf(tag, at + 1)) {
			if (taken.has(at) || /[\p{L}\p{N}]/u.test(lower.charAt(at + tag.length))) continue;
			taken.add(at);
			found.push({ id, at });
			break;
		}
	}
	return found.sort((a, b) => a.at - b.at).map(({ id }) => id);
}

export async function makeRoom(
	store: StoreRef,
	{ name, bots, lead }: { readonly name: string; readonly bots: readonly string[]; readonly lead: string },
	ctx: ServerCtx,
): Promise<Room> {
	const now = epochNow();
	const room: Room = {
		id: uuidv7(),
		name,
		members: membersFor(await store.read({}, ctx), bots, []),
		lead: bots.includes(lead) ? lead : bots[0]!,
		createdAt: now,
		seq: 0,
		told: 0,
		last: { at: now, text: "" },
		seats: [],
	};
	await store.putRoom(room, ctx);
	await settleRoom(store, room.id, ctx);
	return roomOf(await store.read({}, ctx), room.id);
}

export async function changeRoom(
	store: StoreRef,
	{ id, name, bots, lead }: { id: string; name?: string; bots?: readonly string[]; lead?: string },
	ctx: ServerCtx,
): Promise<void> {
	const all = await store.read({}, ctx);
	const room = roomOf(all, id);
	const members = bots === undefined ? room.members : membersFor(all, bots, room.members);
	const leads = lead ?? room.lead;
	const known = members.some((member) => member.bot === leads);
	await store.patchRoom(
		{ id, set: { name: name ?? room.name, members, lead: known ? leads : (members[0]?.bot ?? "") } },
		ctx,
	);
	await settleRoom(store, id, ctx);
}

export async function removeRoom(store: StoreRef, id: string, ctx: ServerCtx): Promise<void> {
	const { seats } = roomOf(await store.read({}, ctx), id);
	await store.dropRoom({ id }, ctx);
	for (const session of seats) await archivePlace(session, ctx);
	await showToBots(store, ctx);
}

/** Adds a bot to a room, unless it is full. */
export async function joinRoom(store: StoreRef, id: string, bot: string, ctx: ServerCtx): Promise<boolean> {
	const { members } = roomOf(await store.read({}, ctx), id);
	if (members.length >= ROOM_MAX) return false;
	await changeRoom(store, { id, bots: [...members.map((member) => member.bot), bot] }, ctx);
	return true;
}

/** Lets a room's bots reach each other, and archives the sessions an earlier version gave them for it. */
export async function settleRoom(store: StoreRef, id: string, ctx: ServerCtx): Promise<void> {
	const { seats } = roomOf(await store.read({}, ctx), id);
	// Archived, not removed: what a bot did there is in no other chat, and a person can restore it.
	for (const session of seats) await archivePlace(session, ctx);
	if (seats.length > 0) await store.patchRoom({ id, set: { seats: [] } }, ctx);
	await showToBots(store, ctx);
}

/** A person says something in a room: whoever they name gets it in their own chat, else the lead. */
export async function sayInRoom(
	store: StoreRef,
	{ room: id, text }: { readonly room: string; readonly text: string },
	person: { readonly person: PersonId; readonly name: string },
	ctx: ServerCtx,
): Promise<void> {
	const all = await store.read({}, ctx);
	const room = roomOf(all, id);
	const named = mentioned(text, membersOf(all, room));
	const to = named.length > 0 ? named : [room.lead];
	const said = await store.say({ id: uuidv7(), room: id, from: "", name: "You", to, own: false, text }, ctx);
	for (const { id: bot, session } of membersOf(all, room)) {
		if (!to.includes(bot)) continue;
		const { seen, turn } = room.members.find((member) => member.bot === bot)!;
		const before = (await store.said({ room: id, after: seen }, ctx)).filter(({ seq }) => seq < said.seq);
		const input = {
			text: `${earlier(before, bot, all.bots, room.name)}[The person, in the group chat ${room.name}]\n${text}`,
			author: { kind: "person", person: person.person, name: person.name } as const,
			entry: { kind: GroupEntry.kind, data: { room: id, name: room.name, text } },
			requestId: `${said.id}:${bot}`,
			// Into the middle of what it does for this room, but never of what the person asked it in its own chat: one
			// answer to both would be shown here.
			whenBusy: turn ? ("steer" as const) : ("followUp" as const),
		};
		await (await ctx.get(SessionControl, { session: session as SessionId })).send(input, ctx);
		await store.caughtUp({ room: id, bot, seq: said.seq }, ctx);
	}
}

/** What a bot missed of room `room`, for the top of a message to it: all it neither wrote nor was sent. */
export function earlier(
	said: readonly RoomMessage[],
	bot: string,
	bots: readonly Pick<Bot, "id" | "name">[],
	room: string,
): string {
	const lines = said
		.filter(({ from, to }) => from !== bot && !to.includes(bot))
		.map(({ from, name, to, text }) => {
			const names = to.flatMap((id) => bots.find((other) => other.id === id)?.name ?? []);
			return `${from === "" ? "The person" : name}${names.length === 0 ? "" : ` to ${names.join(", ")}`}: ${text}`;
		});
	const kept: string[] = [];
	let size = 0;
	for (const line of lines.toReversed()) {
		size += line.length;
		if (size > EARLIER_MAX) break;
		kept.unshift(line);
	}
	if (kept.length === 0) return "";
	return `[Said in the group chat ${room} since you last heard]\n${kept.join("\n\n")}\n\n[Now, to you]\n`;
}

/** Stops every bot at work for a room; what one does in its own chat for the person goes on. */
export async function stopRoom(store: StoreRef, id: string, ctx: ServerCtx): Promise<void> {
	// Twice: one that still ran may have written to one that had stopped.
	for (let round = 0; round < 2; round++) {
		const all = await store.read({}, ctx);
		const { members } = roomOf(all, id);
		const atWork = all.bots.filter((bot) => members.some((member) => member.bot === bot.id && member.turn));
		await Promise.all(
			atWork.map(async ({ session }) =>
				(await ctx.get(SessionControl, { session: session as SessionId })).stop({}, ctx),
			),
		);
	}
}

type From = { readonly bot: Bot; readonly began: readonly Began[] };

/** Keeps which room a bot's chat is at work for, as a run of it begins or hears more. */
export async function takeTurn(store: StoreRef, { bot, began }: From, ctx: ServerCtx): Promise<void> {
	await store.turn({ bot: bot.id, room: await roomOfRun(store, bot, began, ctx) }, ctx);
}

/**
 * Shows in a room what `bot` is about to send session `to`: before it goes, so nothing that comes of it is there first.
 * Answers what the other bot missed of the room.
 */
export async function showSent(
	store: StoreRef,
	{ bot, began, to, text, key }: From & { readonly to: string; readonly text: string; readonly key: string },
	ctx: ServerCtx,
): Promise<string> {
	const all = await store.read({}, ctx);
	const target = botAt(all.bots, to);
	if (target === undefined) return "";
	const place = await roomOfRun(store, bot, began, ctx);
	const shared = sharedRooms(all, [bot.id, target.id]);
	const room = shared.find(({ id }) => id === place) ?? shared[0];
	if (room === undefined) return "";
	const line = { id: key, room: room.id, from: bot.id, name: bot.name, to: [target.id], own: place === "", text };
	const { seq } = await store.say(line, ctx);
	const seen = room.members.find((member) => member.bot === target.id)?.seen ?? 0;
	const before = (await store.said({ room: room.id, after: seen }, ctx)).filter((message) => message.seq < seq);
	return earlier(before, target.id, all.bots, room.name);
}

/** What became of a message shown by `showSent`: the other bot has it, or it went nowhere. */
export async function settleSent(
	store: StoreRef,
	{ bot, to, key, arrived }: { bot: Bot; to: string; key: string; arrived: boolean },
	ctx: ServerCtx,
): Promise<void> {
	if (!arrived) {
		await store.unsay({ id: key }, ctx);
		return;
	}
	const all = await store.read({}, ctx);
	const target = botAt(all.bots, to);
	if (target === undefined) return;
	for (const { id, seq } of sharedRooms(all, [bot.id, target.id])) {
		const message = (await store.said({ room: id, after: seq - LOOKS_BACK }, ctx)).find((one) => one.id === key);
		if (message !== undefined) await store.caughtUp({ room: id, bot: target.id, seq: message.seq }, ctx);
	}
}

/** Shows a bot's answer in the room it is for, unless it is for its own chat or says there is nothing to say. */
export async function showAnswer(
	store: StoreRef,
	{ bot, began, text, key }: From & { readonly text: string; readonly key: string },
	ctx: ServerCtx,
): Promise<void> {
	if (saysNothing(text)) return;
	const room = await roomOfRun(store, bot, began, ctx);
	if (room === "") return;
	const line = { id: key, room, from: bot.id, name: bot.name, to: [], own: false, text: text.trim() };
	await store.say(line, ctx);
}

/** The room a run of `bot` is for; `""`: none. */
async function roomOfRun(store: StoreRef, bot: Bot, began: readonly Began[], ctx: ServerCtx): Promise<string> {
	if (began.length === 0) return "";
	const all = await store.read({}, ctx);
	const said: RoomMessage[] = [];
	if (began.some(({ kind }) => kind === "bot"))
		for (const { id, seq } of sharedRooms(all, [bot.id]))
			said.push(...(await store.said({ room: id, after: seq - LOOKS_BACK }, ctx)));
	return placeOf(all, bot.id, began, said);
}

/** Whether an answer is the "-" a bot was told to give when it has nothing for the person. */
export const saysNothing = (text: string) => /^[\s\-–—_.*`"']*$/.test(text);

function membersOf(all: Snapshot, room: Room): Bot[] {
	return room.members.flatMap((member) => all.bots.find((bot) => bot.id === member.bot) ?? []);
}

export function roomOf(all: Snapshot, id: string): Room {
	const room = all.rooms.find((other) => other.id === id);
	if (room === undefined) throw invalid("args", "This room is gone.");
	return room;
}

/** A room's members from its bots' ids, those there already as they are. */
function membersFor({ bots }: Snapshot, ids: readonly string[], before: readonly RoomMember[]): RoomMember[] {
	return [...new Set(ids)].map((bot) => {
		if (!bots.some((other) => other.id === bot)) throw invalid("args", "One of these bots is gone.");
		return before.find((member) => member.bot === bot) ?? { bot, turn: false, seen: 0 };
	});
}
