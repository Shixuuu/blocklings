// The Android app's widgets, from the page's side: giving the phone its key (`contract.ts`), and asking it to put a
// widget on the Home Screen.

import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import { deviceIdHere } from "../alerts/here.ts";
import { Widgets } from "./contract.ts";

/** What Pi's Android app offers its page (`android/app/src/main/assets/shell.js`). */
type AppWidgets = {
	/** The key the phone has; `""`: none. */
	readonly key: () => Promise<string>;
	readonly keep: (key: string) => void;
	readonly pin: (widget: Pinned) => void;
};
type Pinned = { readonly kind: "inbox" | "usage" } | { readonly kind: "space"; readonly space: string };
const appWidgets = () => (globalThis as { readonly piWidgets?: AppWidgets }).piWidgets;

export const canPin = () => appWidgets() !== undefined;
export const pinWidget = (widget: Pinned) => appWidgets()?.pin(widget);

const NO_READ = [] as const;
/** What this phone's key was made for: the notifications' name of it. */
const DEVICE = "shixu.blocklings.widgets";

/** Has the phone hold a key of its own, once a visit. */
export function WidgetsHold() {
	const app = appWidgets();
	const hold = useHeld(Widgets, app === undefined ? undefined : {}, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const done = useRef(false);
	useEffect(() => {
		if (app === undefined || held === undefined || done.current) return;
		done.current = true;
		void overlap(async (ctx) => {
			const was = await app.key();
			const device = deviceIdHere();
			if (was !== "" && localStorage.getItem(DEVICE) === device) return;
			const { key } = await held.plain.pair({ device, was }, ctx);
			app.keep(key);
			localStorage.setItem(DEVICE, device);
		});
	}, [app, held, overlap]);
	return null;
}
