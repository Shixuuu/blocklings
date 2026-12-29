// What Pi tells a person on their phones and computers while they look elsewhere: which devices, about what. Everyone
// has their own, whoever owns the Pi.

import { arr, bool, method, obj, oneOf, opt, Server, type Static, str } from "@earendil-works/pi-roam/v1";
import { blocklingsPlugin } from "../plugin.ts";

/** What a person is told about. */
export const Wants = obj({
	/** A bot or a room wrote, or a bot is stuck. */
	bots: bool(),
	/** A question, an approval, a bot's computer that waits for them. */
	asks: bool(),
	/** A coding session finished or failed. */
	sessions: bool(),
});
export type Wants = Static<typeof Wants>;
export const FIRST_WANTS: Wants = { bots: true, asks: true, sessions: false };

export const DeviceKind = oneOf("android", "iphone", "browser");
export type DeviceKind = Static<typeof DeviceKind>;

const Device = obj({
	id: str(),
	kind: DeviceKind,
	name: str({ max: 80 }),
	/** Why the last message didn't get there; `""`: it did. */
	trouble: str(),
});
export type Device = Static<typeof Device>;

export const Alerts = blocklingsPlugin.remote("alerts", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		/** The public key a device subscribes with; `""`: `ready` makes it. */
		key: str(),
		devices: arr(Device),
		wants: Wants,
	},
	methods: {
		/** Has the key made, if there is none yet. */
		ready: method(obj({})),
		/** Has a device told from now on, or again at a new address. */
		add: method(
			obj({
				kind: DeviceKind,
				name: str({ max: 80 }),
				endpoint: str({ max: 2000 }),
				p256dh: str({ pattern: "^[A-Za-z0-9_-]{87}$" }),
				auth: str({ pattern: "^[A-Za-z0-9_-]{22}$" }),
				/** What this device was added as before, if it was. */
				was: opt(str()),
				/** The sign-in it is told under: it ends with it. */
				signIn: opt(str()),
			}),
			obj({ id: str() }),
		),
		remove: method(obj({ id: str() })),
		setWants: method(Wants),
		/** Sends one now, to see it arrive; what keeps it away becomes the device's `trouble`. */
		test: method(obj({ id: str() })),
	},
});

/**
 * What a person has before their eyes: each page of theirs that shows holds this at its address, and lets go as it is
 * put away. They are told nothing about that.
 */
export const Looking = blocklingsPlugin.remote(
	"looking",
	{
		version: 1,
		params: { at: str({ max: 500 }) },
		hostAddress: () => Server(),
		admission: obj({}),
		state: {},
	},
	{ linger: false },
);

/** What a device gets. A worker or the app draws it. */
export type Message =
	| {
			readonly title: string;
			readonly body: string;
			/** The one of this name shows before is replaced by it. */
			readonly tag: string;
			/** Where a press leads. */
			readonly path: string;
			/** Whether a person is waited for. */
			readonly urgent?: true;
			/** A bot's block: its name (`FACES`), colour, cells and where its eyes are. */
			readonly face?: Face;
	  }
	/** The person saw it elsewhere. Only for devices that may take a message without showing one. */
	| { readonly seen: string }
	/** The phone's widgets have something new to ask for (`widgets/`). Only for a phone that has them. */
	| { readonly widgets: readonly string[] };

export type Face = {
	readonly name: string;
	readonly tint: string;
	readonly cells: readonly (readonly [number, number])[];
	readonly eyes: readonly [number, number];
};
