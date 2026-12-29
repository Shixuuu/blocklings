// Tailscale in Pi (data only: every facet imports it): one thing, seeded, that a person switches on. Everyone here sees
// whether it is on and at which address; switching it, and the page to sign in on, are an admin's, and a person's:
// no agent puts the Pi on a network.

import { bool, method, nul, obj, oneOf, type Static, str, viewer } from "@earendil-works/pi-roam/v1";
import { blocklingsPlugin } from "../plugin.ts";
import { messages } from "./messages.ts";

export { messages } from "./messages.ts";

export const Phase = oneOf(
	"off",
	"installing",
	"starting",
	/** The person signs in on Tailscale's page. */
	"signIn",
	/** The tailnet's admin approves this computer. */
	"approve",
	/** The tailnet has yet to allow https addresses. */
	"https",
	"certificate",
	"on",
	"failed",
);
export type Phase = Static<typeof Phase>;

export const TailnetState = obj({ phase: Phase, detail: str(), origin: str() });
export type TailnetState = Static<typeof TailnetState>;

export const TailscaleKind = blocklingsPlugin.thing("tailnet", {
	version: 1,
	seed: { name: "Tailscale", input: {} },
	input: obj({}),
	state: {
		status: TailnetState,
		/** Tailscale's page the person has to open now; whoever signs in there decides whose tailnet Pi joins. */
		link: str(),
		/** Whether the plugin runs a Tailscale of its own, with a place on a tailnet to give up. */
		joined: bool(),
	},
	methods: {
		connect: method(obj({}), nul()),
		disconnect: method(obj({}), nul()),
		/** Off, and this Pi's place on the tailnet given up: the next connect asks for a sign-in again. */
		leave: method(obj({}), nul()),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["status"], atLeast: viewer },
		// No rung: Admin's.
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "link", "joined", "connect", "disconnect", "leave"],
		},
	},
});
