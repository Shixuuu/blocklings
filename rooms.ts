// Group chats on the server. A room is a view: each member has a session of its own for it, its seat, and bots write to
// each other's seats over Pi Roam's agent to agent (`network.ts`). What they send and answer is shown in the room as it
// happens (`group-chats.ts`); what the person says there goes to the seats of whoever they name, else the lead's.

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
import { type Bot, ROOM_MAX, type Room, type RoomMember, type RoomMessage, settingsOf } from "./model.ts";
import { showToBots } from "./network.ts";
import type { Snapshot, Store } from "./own.server.ts";
import { isThere, makeBotSession, modelOf, removePlace, renamePlace, sessionsOf } from "./places.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;
type StoreRef = Reference<typeof Store>;

/** The most of what was said before that a bot is told with a message. */
const EARLIER_MAX = 30_000;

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
	for (const { bot, session } of room.members)
		if (!members.some((member) => member.bot === bot)) await removePlace(session, ctx);
	if (name !== undefined && name !== room.name) await nameSeats(store, id, ctx);
	await settleRoom(store, id, ctx);
}

/** Names a room's seats after their bots and the room. */
export async function nameSeats(store: StoreRef, id: string, ctx: ServerCtx): Promise<void> {
	const all = await store.read({}, ctx);
	const room = roomOf(all, id);
	for (const bot of membersOf(all, room)) {
		const session = room.members.find((member) => member.bot === bot.id)?.session ?? "";
		if (await isThere(session, ctx)) await renamePlace(session, seatName(bot, room), ctx);
	}
}

export async function removeRoom(store: StoreRef, id: string, ctx: ServerCtx): Promise<void> {
	const room = roomOf(await store.read({}, ctx), id);
	await store.dropRoom({ id }, ctx);
	for (const { session } of room.members) await removePlace(session, ctx);
	await showToBots(store, ctx);
}

/** Adds a bot to a room, unless it is full. */
export async function joinRoom(store: StoreRef, id: string, bot: string, ctx: ServerCtx): Promise<boolean> {
	const { members } = roomOf(await store.read({}, ctx), id);
	if (members.length >= ROOM_MAX) return false;
	await changeRoom(store, { id, bots: [...members.map((member) => member.bot), bot] }, ctx);
	return true;
}

/** Gives every member of a room its seat, and lets the bots reach each other. */
export async function settleRoom(store: StoreRef, id: string, ctx: ServerCtx): Promise<void> {
	const all = await store.read({}, ctx);
	const room = roomOf(all, id);
	for (const member of room.members) {
		const bot = all.bots.find((other) => other.id === member.bot);
		if (bot === undefined || member.session !== "") continue;
		const session = await makeBotSession(
			{
				place: bot.place,
				// Other bots and Pi's own pages read who wrote by the session's name.
				name: seatName(bot, room),
				bot: bot.id,
				model: settingsOf(bot.own, all.settings).model ?? (await modelOf(bot.session, ctx)),
				open: true,
			},
			ctx,
		);
		// Another call may have been first, or the bot left.
		if ((await store.seat({ room: id, bot: bot.id, session }, ctx)) !== session) await removePlace(session, ctx);
	}
	await showToBots(store, ctx);
}

const seatName = (bot: Pick<Bot, "name">, room: Pick<Room, "name">) => `${bot.name} in ${room.name}`;

/** A person says something in a room: whoever they name gets it, else the lead, in the middle of what they do. */
export async function sayInRoom(
	store: StoreRef,
	{ room: id, text }: { readonly room: string; readonly text: string },
	person: { readonly person: PersonId; readonly name: string },
	ctx: ServerCtx,
): Promise<void> {
	if (roomOf(await store.read({}, ctx), id).members.some(({ session }) => session === ""))
		await settleRoom(store, id, ctx);
	const all = await store.read({}, ctx);
	const room = roomOf(all, id);
	const named = mentioned(text, membersOf(all, room));
	const to = named.length > 0 ? named : [room.lead];
	const said = await store.say({ id: uuidv7(), room: id, from: "", name: "You", to, text }, ctx);
	for (const { bot, session, seen } of room.members) {
		if (!to.includes(bot) || session === "") continue;
		const before = (await store.said({ room: id, after: seen }, ctx)).filter(({ seq }) => seq < said.seq);
		const input = {
			text: `${earlier(before, bot, all.bots)}${text}`,
			author: { kind: "person", person: person.person, name: person.name } as const,
			requestId: `${said.id}:${bot}`,
			whenBusy: "steer" as const,
		};
		await (await ctx.get(SessionControl, { session: session as SessionId })).send(input, ctx);
		await store.caughtUp({ room: id, bot, seq: said.seq }, ctx);
	}
}

/** What a bot missed of a room, for the top of a message to it: all it neither wrote nor was sent. */
export function earlier(said: readonly RoomMessage[], bot: string, bots: readonly Pick<Bot, "id" | "name">[]): string {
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
	return kept.length === 0 ? "" : `[Said in the group since you last looked]\n${kept.join("\n\n")}\n\n[Now, to you]\n`;
}

/** Stops every bot at work in a room. */
export async function stopRoom(store: StoreRef, id: string, ctx: ServerCtx): Promise<void> {
	const seats = roomOf(await store.read({}, ctx), id).members.filter(({ session }) => session !== "");
	// Twice: one that still ran may have written to one that had stopped.
	for (let round = 0; round < 2; round++)
		await Promise.all(
			seats.map(async ({ session }) =>
				(await ctx.get(SessionControl, { session: session as SessionId })).stop({}, ctx),
			),
		);
}

/** Shows in a room what session `from` of `bot` sent session `to`: in the room of the seat it went to, else its own. */
export async function showSent(
	store: StoreRef,
	{ bot, from, to, text, key }: { bot: Bot; from: string; to: string; text: string; key: string },
	ctx: ServerCtx,
): Promise<void> {
	const { bots, rooms } = await store.read({}, ctx);
	const seatedAt = (session: string) => rooms.find(({ members }) => members.some((one) => one.session === session));
	const room = seatedAt(to) ?? seatedAt(from);
	const target = bots.find((other) => sessionsOf({ rooms }, other).includes(to));
	if (room === undefined || target === undefined) return;
	await store.say({ id: key, room: room.id, from: bot.id, name: bot.name, to: [target.id], text }, ctx);
}

/** Shows a seat's answer in its room, unless it says there is nothing to say. */
export async function showAnswer(
	store: StoreRef,
	{ bot, from, text, key }: { bot: Bot; from: string; text: string; key: string },
	ctx: ServerCtx,
): Promise<void> {
	const { rooms } = await store.read({}, ctx);
	const room = rooms.find(({ members }) => members.some((member) => member.session === from));
	if (room === undefined || saysNothing(text)) return;
	await store.say({ id: key, room: room.id, from: bot.id, name: bot.name, to: [], text: text.trim() }, ctx);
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

/** A room's members from its bots' ids, those there already with their seats. */
function membersFor({ bots }: Snapshot, ids: readonly string[], before: readonly RoomMember[]): RoomMember[] {
	return [...new Set(ids)].map((bot) => {
		if (!bots.some((other) => other.id === bot)) throw invalid("args", "One of these bots is gone.");
		return before.find((member) => member.bot === bot) ?? { bot, session: "", seen: 0 };
	});
}
