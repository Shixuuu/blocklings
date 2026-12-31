// The device a page runs on: whether it can take notifications, and having it take them. Pi's Android app does so by
// itself; an iPhone only once Pi is on its Home Screen; a computer's browser by its worker.

import { ALERTS_SCOPE, ALERTS_WORKER } from "./paths.ts";
import type { Address } from "./webpush.ts";

/** What Pi's Android app offers its page (`android/app/src/main/assets/shell.js`). */
type AppAlerts = {
	readonly on: (key: string) => Promise<Address | { readonly refused: true } | { readonly failed: true }>;
	readonly off: () => Promise<unknown>;
	/** The page shows this address: what was told about it goes. */
	readonly shows: (at: string) => void;
};
const appAlerts = () => (window as { readonly piAlerts?: AppAlerts }).piAlerts;

/**
 * `home`: an iPhone's browser, which takes none until Pi is an app there. `old`: an app from before it could.
 */
export type Support = "app" | "browser" | "home" | "old" | "none";

const isApple = () => "standalone" in navigator;
export const isInHomeApp = () => isApple() && matchMedia("(display-mode: standalone)").matches;

export function supportHere(): Support {
	if (appAlerts() !== undefined) return "app";
	if ("webkit" in window && "messageHandlers" in (window.webkit as object) && /Android/.test(navigator.userAgent))
		return "old";
	if (isApple() && !isInHomeApp()) return isSecureContext ? "home" : "none";
	const able = isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
	return able ? "browser" : "none";
}

/** Whether the person said no, which only the device's own settings take back. */
export const isRefused = () =>
	appAlerts() === undefined && "Notification" in window && Notification.permission === "denied";

export function deviceHere(): { readonly kind: "android" | "iphone" | "browser"; readonly name: string } {
	if (appAlerts() !== undefined) return { kind: "android", name: "Android phone" };
	const { userAgent, maxTouchPoints } = navigator;
	if (isApple()) return { kind: "iphone", name: /iPhone/.test(userAgent) || maxTouchPoints === 0 ? "iPhone" : "iPad" };
	const system = /Windows|Android|Linux|CrOS|Mac/.exec(userAgent)?.[0] ?? "";
	const browser = /Edg|OPR|Firefox|Chrome|Safari/.exec(userAgent)?.[0] ?? "Browser";
	const names: Readonly<Record<string, string>> = { Edg: "Edge", OPR: "Opera", CrOS: "ChromeOS" };
	const called = (word: string) => names[word] ?? word;
	return { kind: "browser", name: system === "" ? called(browser) : `${called(browser)} on ${called(system)}` };
}

/** Keeps Pi's worker registered, and so the first page kept for offline use, before any notification is asked for. */
export async function prepare(): Promise<void> {
	if (appAlerts() !== undefined || !("serviceWorker" in navigator)) return;
	await navigator.serviceWorker.register(ALERTS_WORKER, { scope: ALERTS_SCOPE });
}

export class Refused extends Error {}

/** Has this device take messages signed with `key`. The first time it asks the person: call it in their press. */
export async function subscribe(key: string): Promise<Address> {
	const app = appAlerts();
	if (app !== undefined) {
		const answer = await app.on(key);
		if ("refused" in answer) throw new Refused();
		if ("failed" in answer) throw new Error("no push service answered");
		return answer;
	}
	// Asked before anything is waited for: a browser forgets the press.
	if ((await Notification.requestPermission()) !== "granted") throw new Refused();
	const worker = await navigator.serviceWorker.register(ALERTS_WORKER, { scope: ALERTS_SCOPE });
	await started(worker);
	const before = await worker.pushManager.getSubscription();
	if (before !== null && keyOf(before) === key) return addressOf(before);
	await before?.unsubscribe();
	return addressOf(await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
}

export async function unsubscribe(): Promise<void> {
	const app = appAlerts();
	if (app !== undefined) {
		await app.off();
		return;
	}
	const worker = await navigator.serviceWorker.getRegistration(ALERTS_SCOPE);
	await (await worker?.pushManager.getSubscription())?.unsubscribe();
}

/** Takes away what was told about `at`, now that it shows. */
export async function shows(at: string): Promise<void> {
	const app = appAlerts();
	if (app !== undefined) return app.shows(at);
	if (!("serviceWorker" in navigator)) return;
	const worker = await navigator.serviceWorker.getRegistration(ALERTS_SCOPE);
	if (worker === undefined || worker.getNotifications === undefined) return;
	const told = await worker.getNotifications();
	const seen = told.filter(({ data }) => isAt(at, data?.path));
	for (const one of seen) one.close();
	const left = told.length - seen.length;
	await (left === 0 ? navigator.clearAppBadge?.() : navigator.setAppBadge?.(left));
}

/** Whether the address `at` shows the place `path` leads to, or a part of it. */
function isAt(at: string, path: unknown): boolean {
	const place = typeof path === "string" ? path.split("?", 1)[0]! : "";
	return place.length > 1 && `${at.split("?", 1)[0]}/`.startsWith(`${place}/`);
}

async function started(registration: ServiceWorkerRegistration): Promise<void> {
	const worker = registration.active ?? registration.waiting ?? registration.installing;
	if (worker === null || worker.state === "activated") return;
	await new Promise<void>((resolve, reject) => {
		worker.addEventListener("statechange", () => {
			if (worker.state === "activated") resolve();
			if (worker.state === "redundant") reject(new Error("The browser didn't start Pi's worker."));
		});
	});
}

function addressOf(subscription: PushSubscription): Address {
	const { endpoint, keys } = subscription.toJSON();
	return { endpoint: endpoint!, p256dh: plainBase64(keys!.p256dh!), auth: plainBase64(keys!.auth!) };
}

const plainBase64 = (text: string) => text.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

function keyOf({ options }: PushSubscription): string {
	const bytes = new Uint8Array(options.applicationServerKey ?? new ArrayBuffer(0));
	return plainBase64(btoa(String.fromCharCode(...bytes)));
}
