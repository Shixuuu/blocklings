// This device among those a person is told on: what the page remembers of it between visits, and keeping the server's
// word of it right when its address, the Pi's key or the sign-in changed.

import { type Context, invalid } from "@earendil-works/pi-roam/v1";
import { type Held, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { pageSignIn } from "@earendil-works/pi-roam/v1/web/sign-in";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Alerts } from "./contract.ts";
import { deviceHere, isRefused, Refused, type Support, subscribe, supportHere, unsubscribe } from "./device.ts";

const READ = ["devices", "key", "wants"] as const;
export type AlertsHeld = Held<typeof Alerts, typeof READ>;

export function useAlerts(): AlertsHeld | undefined {
	const hold = useHeld(Alerts, {}, READ);
	return hold.kind === "ready" ? hold.held : undefined;
}

type Mine = { readonly id: string; readonly endpoint: string; readonly key: string; readonly signIn: string };
const MINE = "shixu.blocklings.alerts";
const listeners = new Set<() => void>();
const listen = (hear: () => void) => {
	listeners.add(hear);
	return () => listeners.delete(hear);
};
const readMine = () => localStorage.getItem(MINE);
const mineOf = (text: string | null): Mine | undefined => (text === null ? undefined : JSON.parse(text));
function keep(mine: Mine | undefined): void {
	if (mine === undefined) localStorage.removeItem(MINE);
	else localStorage.setItem(MINE, JSON.stringify(mine));
	for (const hear of listeners) hear();
}

/** What this device is told notifications as; `""`: it isn't. */
export const deviceIdHere = (): string => mineOf(readMine())?.id ?? "";

/** Asks this device's push service for its address and tells Pi. */
async function enrol(alerts: AlertsHeld, address: ReturnType<typeof subscribe>, key: string, ctx: Context) {
	const { endpoint, p256dh, auth } = await address.catch((error: unknown) => {
		if (error instanceof Refused) throw error;
		console.warn("blocklings: this device has no push address:", error);
		throw invalid("args", "This device’s push service didn’t answer. Try again in a moment.");
	});
	const signIn = pageSignIn() ?? "";
	const was = mineOf(readMine())?.id;
	const own = { ...deviceHere(), endpoint, p256dh, auth, signIn, ...(was === undefined ? {} : { was }) };
	const { id } = await alerts.plain.add(own, ctx);
	keep({ id, endpoint, key, signIn });
}

export type Here = {
	readonly support: Support;
	readonly on: boolean;
	readonly id: string | undefined;
	readonly refused: boolean;
	readonly pending: boolean;
	readonly error: string | undefined;
	/** Call it in the person's press: the device may ask them. */
	readonly turn: (on: boolean) => void;
};

/** This device's own notifications, for the switch that turns them. */
export function useHere(alerts: AlertsHeld): Here {
	const mine = mineOf(useSyncExternalStore(listen, readMine));
	const { devices, key } = alerts.data;
	const action = useAction(alerts);
	const [refused, setRefused] = useState(isRefused);
	const { run } = action;
	useEffect(() => {
		if (key === "") void run((ctx) => alerts.plain.ready({}, ctx));
	}, [alerts, key, run]);
	const turn = useCallback(
		(on: boolean) => {
			const address = on ? subscribe(key) : undefined;
			void run(async (ctx) => {
				if (address === undefined) {
					if (mine !== undefined) await alerts.plain.remove({ id: mine.id }, ctx);
					keep(undefined);
					await unsubscribe().catch(() => undefined);
					return;
				}
				try {
					await enrol(alerts, address, key, ctx);
					setRefused(false);
				} catch (error) {
					if (!(error instanceof Refused)) throw error;
					setRefused(true);
				}
			});
		},
		[alerts, key, mine, run],
	);
	const known = mine !== undefined && devices.some(({ id }) => id === mine.id);
	return {
		support: supportHere(),
		on: known,
		id: known ? mine.id : undefined,
		refused,
		pending: action.pending,
		error: action.error,
		turn,
	};
}

/** Keeps the server's word of this device right, once a visit. */
export function useEnrolled(alerts: AlertsHeld | undefined): void {
	const [done, setDone] = useState(false);
	const { overlap } = useAction(alerts);
	useEffect(() => {
		if (done || alerts === undefined || alerts.data.key === "") return;
		setDone(true);
		const mine = mineOf(readMine());
		const support = supportHere();
		if (mine === undefined || isRefused() || (support !== "app" && support !== "browser")) return;
		const { key, devices } = alerts.data;
		void overlap(async (ctx) => {
			const address = await subscribe(key);
			const same = address.endpoint === mine.endpoint && mine.signIn === (pageSignIn() ?? "") && mine.key === key;
			if (!same) return enrol(alerts, Promise.resolve(address), key, ctx);
			// The same phone, and Pi knows it no more: the person took it off the list on another device.
			if (!devices.some(({ id }) => id === mine.id)) {
				keep(undefined);
				await unsubscribe();
			}
		});
	}, [alerts, done, overlap]);
}
