// The bots' data for every part of the app: one hold of the hub, and what follows from it.

import { RequestInbox, type SessionId } from "@earendil-works/pi-roam/v1";
import { type Held, useAction, useHeld, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { createContext, useContext, useEffect, useState } from "react";
import type { Mood } from "./block.tsx";
import type { ComputerState, Hub } from "./contract.ts";
import type { Bot, Room, Side } from "./model.ts";

export const HUB_READ = [
	"allowed",
	"apps",
	"bots",
	"chiefs",
	"computers",
	"computerSupport",
	"connectorApprovals",
	"home",
	"imported",
	"machine",
	"onMachine",
	"composio",
	"ownApps",
	"phone",
	"plans",
	"rooms",
	"sides",
	"lines",
	"routines",
	"runs",
	"secrets",
	"settings",
	"signedIn",
	"spaces",
	"spacesBusy",
	"usage",
	"usageBusy",
	"wakes",
] as const;
export type HubHeld = Held<typeof Hub, typeof HUB_READ>;

export const HubContext = createContext<HubHeld | null>(null);

export function useHub(): HubHeld {
	const hub = useContext(HubContext);
	if (hub === null) throw new Error("useHub is used outside the Bots app");
	return hub;
}

/** Calls of a component on the hub, with whether one is out and the last refusal's words. */
export function useHubAction() {
	const hub = useHub();
	return { action: useAction(hub), call: hub.plain };
}

/** Bots in the order they were made. */
export function botsOf(hub: HubHeld): readonly Bot[] {
	return hub.data.bots.rows.toSorted((a, b) => a.createdAt - b.createdAt);
}

/** A bot's side chats that aren't settled, in the order they were opened. */
export function sidesOf(hub: HubHeld, bot: string): readonly Side[] {
	return hub.data.sides.rows
		.filter((side) => side.bot === bot && side.state !== "settled")
		.toSorted((a, b) => a.createdAt - b.createdAt);
}

export const isChief = (hub: HubHeld, bot: string): boolean => hub.data.chiefs.includes(bot);

/** The line under a chat in the list; `""`: it has answered nothing yet. */
export const lineOf = (hub: HubHeld, session: string): string =>
	hub.data.lines.rows.find(({ id }) => id === session)?.text ?? "";

export function computerOf(hub: HubHeld, bot: string): ComputerState {
	return hub.data.computers[bot] ?? { bot, state: "none", detail: "", asks: "" };
}

/** The questions open in the person's Inbox, by the session that asks. */
type Asks = ReadonlyMap<string, readonly Ask[]>;
type Ask = Pick<
	Awaited<ReturnType<Held<typeof RequestInbox>["plain"]["page"]>>["rows"][number],
	"conversation" | "request"
>;
export const AsksContext = createContext<Asks>(new Map());

const REVISION = ["revision"] as const;

export function useAsks(): Asks {
	const hold = useHeld(RequestInbox, {}, REVISION);
	const inbox = hold.kind === "ready" ? hold.held : undefined;
	const revision = inbox?.data.revision;
	const { overlap } = useAction(inbox);
	const [asks, setAsks] = useState<Asks>(new Map());
	useEffect(() => {
		if (inbox === undefined || revision === undefined) return;
		let gone = false;
		void overlap((ctx) => inbox.plain.page({ limit: 50, closed: false }, ctx)).then((read) => {
			if (gone || read.kind !== "done") return;
			const found = new Map<string, Ask[]>();
			for (const { workspace, conversation, request } of read.value.rows)
				found.set(workspace, [...(found.get(workspace) ?? []), { conversation, request }]);
			setAsks(found);
		});
		return () => {
			gone = true;
		};
	}, [inbox, revision, overlap]);
	return asks;
}

const ACTIVITY = ["activity"] as const;

export type Doing = { readonly mood: Mood; readonly words: string; readonly unread: boolean };

/** What a bot is doing now, as its body and a few words say it. */
export function useDoing(bot: Bot, computer: ComputerState): Doing {
	const hold = useWorkspace(bot.session === "" ? undefined : (bot.session as SessionId), ACTIVITY);
	const asks = useContext(AsksContext);
	const attention = hold.kind === "ready" ? hold.held.data.activity.attention : "none";
	if (computer.state === "held") return { mood: "held", words: "You have the computer", unread: false };
	if (computer.asks !== "") return { mood: "waiting", words: "Asks you to take over", unread: true };
	if (attention === "needs-you" || asks.has(bot.session) || asks.has(bot.background))
		return { mood: "waiting", words: "Waiting for you", unread: true };
	if (computer.state === "installing" || computer.state === "creating")
		return { mood: "working", words: "Making its computer", unread: false };
	if (attention === "working") return { mood: "working", words: "Working", unread: false };
	if (attention === "failed") return { mood: "stuck", words: "Stuck, needs a look", unread: true };
	return { mood: "idle", words: bot.purpose === "" ? "Ready" : firstLine(bot.purpose), unread: false };
}

type Attention = "working" | "failed" | "other";

function useAttention(session: string | undefined): Attention {
	const hold = useWorkspace(session ? (session as SessionId) : undefined, ACTIVITY);
	const attention = hold.kind === "ready" ? hold.held.data.activity.attention : "none";
	return attention === "working" || attention === "failed" ? attention : "other";
}

/** The bots whose chats are at work for a room, or were last; what they do for the person alone is not the room's. */
export function atWorkFor(hub: HubHeld, { members }: Pick<Room, "members">): readonly Bot[] {
	return members.flatMap(({ bot, turn }) => (turn ? (hub.data.bots.rows.find(({ id }) => id === bot) ?? []) : []));
}

/** What each member of a room is doing for it, by bot: `ROOM_MAX` of them, so as many hooks. */
export function useAtWork(room: Pick<Room, "members">): ReadonlyMap<string, Attention> {
	const bots = atWorkFor(useHub(), room);
	const doing = [
		useAttention(bots[0]?.session),
		useAttention(bots[1]?.session),
		useAttention(bots[2]?.session),
		useAttention(bots[3]?.session),
		useAttention(bots[4]?.session),
		useAttention(bots[5]?.session),
	];
	return new Map(bots.map(({ id }, at) => [id, doing[at] ?? "other"]));
}

function firstLine(text: string): string {
	return text.split("\n", 1)[0]!.trim();
}
