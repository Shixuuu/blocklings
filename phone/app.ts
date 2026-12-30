// What Pi's Android app offers its page for the phone it is on (`android/app/src/main/assets/shell.js`). All of the
// reading, choosing and sending is the app's own: a page only starts it and shows how it stands. No notification and no
// health data ever comes through here.

import type { PhonePart } from "./contract.ts";

export type PhoneHere = {
	/** The key the phone has; `""`: none. */
	readonly key: string;
	readonly notifications: {
		readonly on: boolean;
		/** Android lets the app read them. */
		readonly allowed: boolean;
		/** From all apps but those switched off, instead of only those switched on. */
		readonly all: boolean;
		/** How many apps are switched on, or off where `all`. */
		readonly picked: number;
		/** How many wait to be sent. */
		readonly waiting: number;
		readonly trouble: string;
	};
	readonly health: {
		readonly on: boolean;
		/** Health Connect on this phone: there, there but too old, or not at all. */
		readonly there: "ready" | "old" | "none";
		/** How many of the kinds of data asked for the person allowed. */
		readonly granted: number;
		readonly of: number;
		/** Whether it may be read while Pi is closed; `never`: this phone can't. */
		readonly background: "yes" | "no" | "never";
		/** When it was last read to its end, ms; `0`: not yet. */
		readonly syncedAt: number;
		readonly trouble: string;
	};
	/** Whether Android leaves the app alone in the background. */
	readonly unrestricted: boolean;
	/** Dictation (`talk/`), and the key it has for it; `""`: none. Left out by an app from before it. */
	readonly talk?: { readonly key: string };
};
export type PhoneAppRow = { readonly id: string; readonly name: string; readonly on: boolean };

/** What the page may ask of the app, each with what it gives and what comes back. */
type Asks = {
	state: [Record<never, never>, PhoneHere];
	keep: [{ readonly key: string }, PhoneHere];
	turn: [{ readonly part: PhonePart; readonly on: boolean }, PhoneHere];
	/** Opens one of Android's own screens. */
	open: [{ readonly screen: "access" | "info" | "battery" | "health" | "healthSettings" }, PhoneHere];
	apps: [Record<never, never>, { readonly rows: readonly PhoneAppRow[] }];
	pick: [{ readonly app: string; readonly on: boolean }, PhoneHere];
	all: [{ readonly on: boolean }, PhoneHere];
	/** Answered once it is done. */
	sync: [Record<never, never>, PhoneHere];
	/** Starts dictating to `bot`; opens dictation's settings; keeps its key. */
	talk: [{ readonly bot: string }, PhoneHere];
	talkSettings: [Record<never, never>, PhoneHere];
	talkKeep: [{ readonly key: string }, PhoneHere];
};
type AppPhone = {
	readonly ask: <K extends keyof Asks>(what: K, given: Asks[K][0]) => Promise<Asks[K][1]>;
};

/** Sent to the page when something changed on the phone: the person came back from one of Android's screens. */
export const PHONE_CHANGED = "pi-phone-changed";

export const phoneHere = () => (globalThis as { readonly piPhone?: AppPhone }).piPhone;
/** Pi's Android app, from before it could do this. */
export const isOldApp = () => phoneHere() === undefined && "piPocket" in globalThis;
