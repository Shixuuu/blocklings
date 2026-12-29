// What waits for the person, for every part of the app: Pi's own Inbox, read as theirs, and the bots that ask them to
// take over a computer.

import { RequestInbox, type RequestView } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { createContext, useContext, useEffect, useState } from "react";
import { botsOf, type HubHeld } from "./hub-context.tsx";
import type { Bot } from "./model.ts";

const REVISION = ["revision"] as const;
const WAITING_MAX = 100;
const EARLIER = 20;

export type Inbox = {
	readonly state: "loading" | "failed" | "ready";
	/** Those the person can answer, newest first. */
	readonly waiting: readonly RequestView[];
	/** Those settled lately. */
	readonly earlier: readonly RequestView[];
};
const NONE: Inbox = { state: "loading", waiting: [], earlier: [] };
export const InboxContext = createContext<Inbox>(NONE);

/** Follows the Inbox; one of these serves the whole app (`InboxContext`). */
export function useInbox(): Inbox {
	const hold = useHeld(RequestInbox, {}, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [inbox, setInbox] = useState(NONE);
	useEffect(() => {
		if (held === undefined || revision === undefined) return;
		let gone = false;
		void overlap(async (ctx) => {
			const [waiting, earlier] = await Promise.all([
				held.plain.actionablePage({ limit: WAITING_MAX }, ctx),
				held.plain.page({ limit: EARLIER, closed: true }, ctx),
			]);
			return { waiting: waiting.rows, earlier: earlier.rows };
		}).then((read) => {
			if (gone) return;
			// What was read before stays: it is likelier right than nothing.
			if (read.kind === "done") setInbox({ state: "ready", ...read.value });
			else setInbox((before) => (before.state === "ready" ? before : { ...before, state: "failed" }));
		});
		return () => {
			gone = true;
		};
	}, [held, revision, overlap]);
	return inbox;
}

/** The bots that ask the person to take over their computer. */
export const askingBots = (hub: HubHeld): readonly Bot[] =>
	botsOf(hub).filter(({ id }) => (hub.data.computers[id]?.asks ?? "") !== "");

/** How many things wait. */
export function useWaiting(hub: HubHeld): number {
	return useContext(InboxContext).waiting.length + askingBots(hub).length;
}
