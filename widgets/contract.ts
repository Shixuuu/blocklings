// The widgets of Pi's Android app: the phone's own key to what they show, and nothing else of this Pi's.

import { method, obj, Server, str } from "@earendil-works/pi-roam/v1";
import { blocklingsPlugin } from "../plugin.ts";

export const Widgets = blocklingsPlugin.remote("widgets", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/**
		 * A new key for the phone this page is on, good for as long as its sign-in. `device`: what it is told
		 * notifications as, if it is, so its widgets hear of news at once; `was`: the key it had, which ends.
		 */
		pair: method(obj({ device: str({ max: 100 }), was: str({ max: 200 }) }), obj({ key: str() })),
	},
});

/** Where the widgets ask. */
export const WIDGET_PATH = `/x/${blocklingsPlugin.name}/widget`;
/** The header their key comes in. */
export const WIDGET_KEY = "x-pi-widget";
