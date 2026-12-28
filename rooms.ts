// Rooms on the server: who answers a message, one bot at a time, each from a session of its own that is told only what
// was said since it last spoke. Bots may bring each other in for a few rounds; then the room waits for a person.

import {
	type Ctx,
	contribute,
	epochNow,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	sleep,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { type Bot, type Room, settingsOf } from "./model.ts";
import { type Snapshot, Store } from "./own.server.ts";
import { makeBotSession, modelOf } from "./places.ts";
import { blocklingsPlugin } from "./plugin.ts";
import { sendAsPlugin } from "./say.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;
type StoreRef = Reference<typeof Store>;

const TICK = 1000;
/** How long an asked bot may look idle before it counts as having nothing to say. */
const SETTLE = 15_000;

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

/** A person says something in a room: whoever they name answers, else the lead. */
export async function sayInRoom(store: StoreRef, id: string, text: string, ctx: ServerCtx): Promise<void> {
	const all = await store.read({}, ctx);
	const room = roomOf(all, id);
	await store.say({ room: id, from: "", name: "You", text }, ctx);
	const named = mentioned(text, membersOf(all, room));
	// A person's word ends whatever the bots were about to say to each other.
	const turns = named.length > 0 ? named : [room.lead];
	await store.patchRoom({ id, set: { turns, next: [], round: 0, state: "talking" } }, ctx);
}

export async function continueRoom(store: StoreRef, id: string, ctx: ServerCtx): Promise<void> {
	const room = roomOf(await store.read({}, ctx), id);
	if (room.state !== "paused") return;
	await store.patchRoom({ id, set: { round: 0, state: "talking" } }, ctx);
}

export async function stopRoom(store: StoreRef, id: string, ctx: ServerCtx): Promise<void> {
	const room = roomOf(await store.read({}, ctx), id);
	const asked = room.members.find((member) => member.bot === room.asked?.bot);
	await store.patchRoom({ id, set: { turns: [], next: [], asked: null, state: "idle" } }, ctx);
	if (asked !== undefined && asked.session !== "")
		await (await ctx.get(SessionControl, { session: asked.session as SessionId })).stop({}, ctx);
}

export function serveRooms(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, blocklingsPlugin.id("rooms"), (self) => {
		const store = self.get(Store, {});
		const runtime = self.registry(ServerRuntime);
		self.onLive(async (live) => {
			while (!live.abortSignal?.aborted) {
				try {
					await runtime.value.host.root(async (ctx) => {
						const all = await store.read({}, ctx);
						for (const room of all.rooms) if (room.state === "talking") await step(store, all, room, ctx);
					}, live);
				} catch (error) {
					if (live.abortSignal?.aborted) return;
					console.warn("blocklings: rooms:", error);
				}
				try {
					await sleep(TICK, live);
				} catch {
					return;
				}
			}
		});
		return {};
	});
}

/** One step of a room that talks: hear the bot asked, else ask the next, else begin a round or rest. */
async function step(store: StoreRef, all: Snapshot, room: Room, ctx: ServerCtx): Promise<void> {
	if (room.asked !== null) return hear(store, all, room, room.asked, ctx);
	const [turn, ...turns] = room.turns;
	if (turn !== undefined) return ask(store, all, { ...room, turns }, turn, ctx);
	if (room.next.length === 0) {
		await store.patchRoom({ id: room.id, set: { state: "idle" } }, ctx);
		return;
	}
	const round = room.round + 1;
	const paused = round >= all.settings.roomRounds;
	await store.patchRoom(
		{ id: room.id, set: { turns: room.next, next: [], round, state: paused ? "paused" : "talking" } },
		ctx,
	);
}

async function ask(store: StoreRef, all: Snapshot, room: Room, id: string, ctx: ServerCtx): Promise<void> {
	const bot = all.bots.find((other) => other.id === id);
	const member = room.members.find((other) => other.bot === id);
	if (bot === undefined || member === undefined) {
		await store.patchRoom({ id: room.id, set: { turns: room.turns } }, ctx);
		return;
	}
	const session =
		member.session !== ""
			? member.session
			: await makeBotSession(
					{
						place: bot.place,
						name: room.name,
						bot: bot.id,
						model: settingsOf(bot.own, all.settings).model ?? (await modelOf(bot.session, ctx)),
					},
					ctx,
				);
	const news = (await store.said({ room: room.id, after: member.seen }, ctx)).filter((message) => message.from !== id);
	const seen = room.seq;
	const members = room.members.map((other) => (other.bot === id ? { ...other, session, seen } : other));
	const others = membersOf(all, room).filter((other) => other.id !== id);
	const intro =
		member.session === ""
			? `This is the group chat "${room.name}" with the person and ${others.map(({ name, purpose }) => `${name}${purpose === "" ? "" : ` (${purpose.slice(0, 100)})`}`).join(", ")}.\n\n`
			: "";
	const at = epochNow();
	await store.patchRoom({ id: room.id, set: { turns: room.turns, members, asked: { bot: id, at } } }, ctx);
	await sendAsPlugin(
		{
			session,
			text: `${intro}${news.map((message) => `${message.name}: ${message.text}`).join("\n\n")}\n\nYour turn.`,
			requestId: uuidv7(),
			name: room.name,
		},
		ctx,
	);
}

async function hear(
	store: StoreRef,
	all: Snapshot,
	room: Room,
	asked: NonNullable<Room["asked"]>,
	ctx: ServerCtx,
): Promise<void> {
	const bot = all.bots.find((other) => other.id === asked.bot);
	const session = room.members.find((member) => member.bot === asked.bot)?.session;
	if (bot === undefined || session === undefined || session === "") {
		await store.patchRoom({ id: room.id, set: { asked: null } }, ctx);
		return;
	}
	const { state, answers } = await (await ctx.get(SessionControl, { session: session as SessionId })).answer({}, ctx);
	if (state === "working") return;
	const last = answers.at(-1);
	const answered = last !== undefined && last.at >= asked.at;
	if (!answered && epochNow() - asked.at < SETTLE) return;
	const text = answered ? last.text.trim() : "(couldn't answer)";
	if (text !== "") await store.say({ room: room.id, from: bot.id, name: bot.name, text }, ctx);
	const brought = mentioned(text, membersOf(all, room)).filter((id) => id !== bot.id && !room.next.includes(id));
	await store.patchRoom({ id: room.id, set: { asked: null, next: [...room.next, ...brought] } }, ctx);
}

function membersOf(all: Snapshot, room: Room): Bot[] {
	return room.members.flatMap((member) => all.bots.find((bot) => bot.id === member.bot) ?? []);
}

export function roomOf(all: Snapshot, id: string): Room {
	const room = all.rooms.find((other) => other.id === id);
	if (room === undefined) throw invalid("args", "This room is gone.");
	return room;
}
