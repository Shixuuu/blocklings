// The notifications' part of every page: it says what is before the person's eyes, goes where a pressed notification
// leads, and, as an app on an iPhone's Home Screen, behaves like one.

import { navigate, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { Looking } from "./contract.ts";
import { isInHomeApp, prepare, shows } from "./device.ts";
import { useAlerts, useEnrolled } from "./here.ts";
import { feelNative } from "./native.ts";

const NO_READ = [] as const;
const LONGEST = 500;

export function AlertsHold() {
	const at = useShown();
	useHeld(Looking, at === undefined ? undefined : { at }, NO_READ);
	useEnrolled(useAlerts());
	useEffect(() => {
		// Notifications on or not: the worker keeps the Home Screen app's first page.
		void prepare().catch(() => undefined);
	}, []);
	useEffect(() => {
		if (at !== undefined) void shows(at).catch(() => undefined);
	}, [at]);
	useEffect(() => {
		const go = (path: unknown) => {
			// Only ever a place of this Pi's.
			if (typeof path === "string" && /^\/(?![/\\])/.test(path)) navigate(path);
		};
		const said = (event: MessageEvent) => go(event.data?.blocklings?.open);
		const pressed = (event: Event) => go((event as CustomEvent).detail);
		const workers = "serviceWorker" in navigator ? navigator.serviceWorker : undefined;
		workers?.addEventListener("message", said);
		window.addEventListener("pi-alerts-open", pressed);
		return () => {
			workers?.removeEventListener("message", said);
			window.removeEventListener("pi-alerts-open", pressed);
		};
	}, []);
	useEffect(() => (isInHomeApp() ? feelNative() : undefined), []);
	return null;
}

/** The address the page shows; `undefined` while it is hidden. */
function useShown(): string | undefined {
	const [at, setAt] = useState(shownNow);
	useEffect(() => {
		const look = () => setAt(shownNow());
		// Moves within the page say nothing of themselves everywhere: looked at each second while it shows.
		const timer = setInterval(() => document.visibilityState === "visible" && look(), 1000);
		document.addEventListener("visibilitychange", look);
		window.addEventListener("popstate", look);
		return () => {
			clearInterval(timer);
			document.removeEventListener("visibilitychange", look);
			window.removeEventListener("popstate", look);
		};
	}, []);
	return at;
}

const shownNow = () =>
	document.visibilityState === "visible" ? `${location.pathname}${location.search}`.slice(0, LONGEST) : undefined;
