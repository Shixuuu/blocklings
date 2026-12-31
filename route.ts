// The Bots app's piece of the address: which bot, room or page of the section shows.

import { homePath, type RouteShape, useLinkHref } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { BotsApp } from "./contract.ts";

export const BOT_TABS = ["chat", "memory", "routines", "settings"] as const;
export type BotTab = (typeof BOT_TABS)[number];

export type Spot =
	| { readonly kind: "start" }
	| { readonly kind: "new" }
	| { readonly kind: "bot"; readonly bot: string; readonly tab: BotTab }
	| { readonly kind: "side"; readonly side: string }
	| { readonly kind: "room"; readonly room: string }
	| { readonly kind: "inbox"; readonly request?: string }
	| { readonly kind: "tasks" }
	| { readonly kind: "goals" }
	| { readonly kind: "spaces" }
	| { readonly kind: "automations" }
	| { readonly kind: "space"; readonly space: string }
	| { readonly kind: "apps" }
	| { readonly kind: "settings" };

export const START: Spot = { kind: "start" };

export const botsRoute: RouteShape<Spot> = {
	parse: ([first, id, tab, ...rest]) => {
		const at = (value: Spot) => ({ value, inner: [] });
		if (rest.length > 0) return undefined;
		if (first === undefined) return at(START);
		if (first === "bot" && id !== undefined) {
			if (tab === undefined) return at({ kind: "bot", bot: id, tab: "chat" });
			const known = BOT_TABS.find((other) => other === tab);
			return known === undefined ? undefined : at({ kind: "bot", bot: id, tab: known });
		}
		if (first === "side" && id !== undefined && tab === undefined) return at({ kind: "side", side: id });
		if (first === "room" && id !== undefined && tab === undefined) return at({ kind: "room", room: id });
		if (first === "space" && id !== undefined && tab === undefined) return at({ kind: "space", space: id });
		if (first === "inbox" && tab === undefined)
			return at(id === undefined ? { kind: "inbox" } : { kind: "inbox", request: id });
		if (id !== undefined) return undefined;
		return first === "new" ||
			first === "tasks" ||
			first === "goals" ||
			first === "spaces" ||
			first === "automations" ||
			first === "apps" ||
			first === "settings"
			? at({ kind: first })
			: undefined;
	},
	format: (spot) => {
		switch (spot.kind) {
			case "start":
				return [];
			case "bot":
				return spot.tab === "chat" ? ["bot", spot.bot] : ["bot", spot.bot, spot.tab];
			case "side":
				return ["side", spot.side];
			case "room":
				return ["room", spot.room];
			case "space":
				return ["space", spot.space];
			case "inbox":
				return spot.request === undefined ? ["inbox"] : ["inbox", spot.request];
			default:
				return [spot.kind];
		}
	},
};

/** Where a bot's chat shows, or its side chat. */
export const spotOfChat = ({
	bot,
	side,
}: {
	readonly bot: { readonly id: string };
	readonly side?: { readonly id: string } | undefined;
}): Spot => (side === undefined ? { kind: "bot", bot: bot.id, tab: "chat" } : { kind: "side", side: side.id });

/** The address of a spot, for a link. */
export function useSpotHref(): (spot: Spot) => string {
	const href = useLinkHref();
	return useMemo(() => (spot) => href(homePath(botsRoute.format(spot), BotsApp)), [href]);
}
