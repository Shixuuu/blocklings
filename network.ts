// The bots' agent to agent network: Pi Roam's own, one Agent to agent thing in the Blocklings place. It is the nearest
// one there, so bots are in a network apart from the person's other sessions, and only bots with a group chat are
// shown it. Within it Pi Roam's rules hold: a bot's seats in group chats take messages, its own chat and its
// background work take replies alone. That two bots share a group chat, which Pi Roam knows nothing of, is checked
// where a bot calls (`group-chats.ts`).

import {
	type Ctx,
	type PiRoamPrincipal,
	type Reference,
	ThingsList,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import type { Snapshot, Store } from "./own.server.ts";
import { isThere, sessionsOf, showToBot } from "./places.ts";
import { blocklingsPlugin } from "./plugin.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

/** Brings every bot's place up to date: the models, the apps it was given, and the network if it has a group chat. */
export async function showToBots(store: Reference<typeof Store>, ctx: ServerCtx): Promise<void> {
	const all = await store.read({}, ctx);
	const network = all.rooms.length === 0 ? "" : await networkIn(all.home, ctx);
	for (const { id, place } of all.bots) {
		if (!(await isThere(place, ctx))) continue;
		const servers = all.apps.filter((app) => app.server !== "" && app.bots.includes(id)).map((app) => app.server);
		await showToBot(place, new Set(peersOf(all, id).length === 0 ? servers : [...servers, network]), ctx);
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

type Groups = Pick<Snapshot, "bots" | "rooms">;

/** The other bots of bot `id`'s group chats, once for each chat they share. */
export function peersOf({ bots, rooms }: Groups, id: string): { room: string; name: string; session: string }[] {
	return rooms
		.filter(({ members }) => members.some((member) => member.bot === id))
		.flatMap(({ name: room, members }) =>
			members.flatMap(({ bot, session }) => {
				const name = bots.find((other) => other.id === bot)?.name;
				return bot === id || name === undefined ? [] : [{ room, name, session }];
			}),
		);
}

/** Every session of the bots that share a group chat with bot `id`. */
export function reachOf({ bots, rooms }: Groups, id: string): string[] {
	const mine = rooms.filter(({ members }) => members.some((member) => member.bot === id));
	const peers = new Set(mine.flatMap(({ members }) => members.map(({ bot }) => bot)));
	return bots.filter((bot) => bot.id !== id && peers.has(bot.id)).flatMap((bot) => sessionsOf({ rooms }, bot));
}
