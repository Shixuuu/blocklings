// The bots' agent to agent network: Pi Roam's own, one Agent to agent thing in the Blocklings place. It is the nearest
// one there, so bots are in a network apart from the person's other sessions, and only bots with a group chat, or with a
// Chief among them, are shown it. Within it Pi Roam's rules hold: the chat of a bot in a group chat takes messages, its background work takes
// replies alone. That two bots share a group chat, which Pi Roam knows nothing of, is checked where a bot calls
// (`group-chats.ts`).

import {
	type Ctx,
	NO_KIND,
	type PiRoamPrincipal,
	type Reference,
	ThingsList,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import type { Snapshot, Store } from "./own.server.ts";
import { isThere, openInbox, showToBot } from "./places.ts";
import { blocklingsPlugin } from "./plugin.ts";
import { sessionsOf } from "./turns.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

/** Brings every bot's place up to date: the models, the apps it was given, and the network if others may write to it. */
export async function showToBots(store: Reference<typeof Store>, ctx: ServerCtx): Promise<void> {
	const all = await store.read({}, ctx);
	const network = all.rooms.length === 0 && all.chiefs.length === 0 ? "" : await networkIn(all.home, ctx);
	for (const { id, place, session } of all.bots) {
		if (!(await isThere(place, ctx))) continue;
		const servers = all.apps.filter((app) => app.server !== "" && app.bots.includes(id)).map((app) => app.server);
		// A Chief writes to every bot, and every bot to a Chief.
		const reached = peersOf(all, id).length > 0 || all.chiefs.length > 0;
		await showToBot(place, new Set(reached ? [...servers, network] : servers), ctx);
		if (await isThere(session, ctx)) await openInbox(session, reached, ctx);
	}
}

/** Shows newly added or removed model providers above `home` to every bot without waiting for `hub.open()`. */
export async function syncProviders(
	store: Reference<typeof Store>,
	all: Snapshot,
	seen: { key: string },
	ctx: ServerCtx,
): Promise<void> {
	if (all.home === "" || !(await isThere(all.home, ctx))) return;
	const list = await ctx.get(ThingsList, { workspace: all.home as WorkspaceId, kind: NO_KIND, from: "above" });
	const { rows } = await until(list.list, () => true, ctx);
	const key = rows
		.filter((row) => row.implements === ModelProvider.name)
		.map((row) => row.thing)
		.sort()
		.join(",");
	if (key === seen.key) return;
	try {
		await showToBots(store, ctx);
		seen.key = key;
	} catch (error) {
		if (ctx.abortSignal?.aborted) throw error;
		// Tried again at the next round; the routines go on meanwhile.
		console.warn("blocklings: the bots don't see every model provider yet:", error);
	}
}

/** The network's thing in `home`, made when there is none; `""`: Pi has agent to agent switched off. */
async function networkIn(home: string, ctx: ServerCtx): Promise<string> {
	const workspace = home as WorkspaceId;
	const there = async () => {
		const list = await ctx.get(ThingsList, { workspace, kind: MessagesKind.name, from: "here" });
		return (await until(list.list, () => true, ctx)).rows[0]?.thing ?? "";
	};
	const known = await there();
	if (known !== "") return known;
	const make = {
		workspace,
		name: "Agent to agent",
		// Its own switches are the person's.
		input: { disabled: ["manage" as const] },
		by: { kind: "plugin", plugin: blocklingsPlugin.name } as const,
	};
	try {
		return (await makeThing(await ctx.get(Things, {}), MessagesKind, make, ctx)).thing;
	} catch (error) {
		console.warn("blocklings: bots can't message each other:", error);
		// Made by another page meanwhile, or not at all.
		return there();
	}
}

type Groups = Pick<Snapshot, "bots" | "rooms" | "sides" | "chiefs">;

/** The other bots of bot `id`'s group chats, once for each chat they share. */
export function peersOf(
	{ bots, rooms }: Pick<Groups, "bots" | "rooms">,
	id: string,
): { room: string; name: string; session: string }[] {
	return rooms
		.filter(({ members }) => members.some((member) => member.bot === id))
		.flatMap(({ name: room, members }) =>
			members.flatMap(({ bot }) => {
				const peer = bots.find((other) => other.id === bot);
				return bot === id || peer === undefined ? [] : [{ room, name: peer.name, session: peer.session }];
			}),
		);
}

/** Every session bot `id` may write to: of the bots it shares a group chat with, of a Chief, and for a Chief of all. */
export function reachOf({ bots, rooms, sides, chiefs }: Groups, id: string): string[] {
	const mine = rooms.filter(({ members }) => members.some((member) => member.bot === id));
	const peers = new Set(mine.flatMap(({ members }) => members.map(({ bot }) => bot)));
	return bots
		.filter((bot) => bot.id !== id && (peers.has(bot.id) || chiefs.includes(id) || chiefs.includes(bot.id)))
		.flatMap((bot) => sessionsOf(bot, sides));
}
