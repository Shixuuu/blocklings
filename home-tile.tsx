// The Bots tile on Pi Roam's Home, beside Coding: a few blocks come to rest, on Home's own pixel grid.

import { homePath } from "@earendil-works/pi-roam/v1/web";
import type { HomeTileProps } from "@earendil-works/pi-roam/v1/web/home";
import { useLayoutEffect } from "react";
import { BotsApp } from "./contract.ts";

const TILE = {
	title: "Bots",
	path: homePath([], BotsApp),
	glyph: {
		columns: 8,
		cells: [
			[0, 2, "cyan"],
			[0, 3, "cyan"],
			[1, 2, "cyan"],
			[1, 3, "cyan"],
			[3, 0, "yellow"],
			[3, 1, "yellow"],
			[4, 0, "yellow"],
			[4, 1, "yellow"],
			[4, 2, "blue"],
			[4, 3, "blue"],
			[4, 4, "blue"],
			[3, 4, "blue"],
			[3, 6, "coral"],
			[4, 5, "coral"],
			[4, 6, "coral"],
			[4, 7, "coral"],
		],
	},
} as const;

export function BotsTile({ onTile }: HomeTileProps) {
	useLayoutEffect(() => {
		onTile(TILE);
		return () => onTile(null);
	}, [onTile]);
	return null;
}
