// Dictation in the Android app: words spoken on the phone, written down there, go to one bot, without Pi being open. The
// app has a key of its own for this (`Talk.pair`), which lists the bots and says something to one of them, nothing else.

import { method, obj, opt, Server, type Static, str } from "@earendil-works/pi-roam/v1";
import { blocklingsPlugin } from "../plugin.ts";

/** Where the app asks for the bots and sends what was said. */
export const TALK_PATH = `/x/${blocklingsPlugin.name}/talk`;
/** The header its key comes in. */
export const TALK_KEY = "x-pi-talk";

export const Talk = blocklingsPlugin.remote("talk", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** A new key for the phone this page is on, good for as long as its sign-in. `was`: the key it had, which ends. */
		pair: method(obj({ was: str({ max: 200 }) }), obj({ key: str() })),
	},
});

/** The largest request: a picture of the screen is most of it. */
export const SAID_MAX_BYTES = 6 * 1024 * 1024;

export const Said = obj({
	/** The phone's own, the same however often it is tried: it is said once. */
	id: str({ pattern: "^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$" }),
	bot: str({ max: 100 }),
	text: str({ min: 1, max: 50_000 }),
	/** What was on the screen, a JPEG in base64. */
	picture: opt(str({ max: 5 * 1024 * 1024 })),
});
export type Said = Static<typeof Said>;
