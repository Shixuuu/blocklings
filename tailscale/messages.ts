// Tailscale's texts people read: its title and ticks, what its Settings say in each state, its offer where a link
// would work on this computer only.

import { blocklingsPlugin } from "../plugin.ts";

export const messages = blocklingsPlugin.messages(
	{
		en: {
			kindTitle: "Tailscale",
			phoneTitle: "Phone",
			tickRead: "Read",
			tickEdit: "Connect and disconnect",
			help: "Tailscale is a private network of your own devices. Once connected, your phone and laptops open this Pi from anywhere. Nobody outside your tailnet can reach it, and it still asks for a sign-in.",
			connect: "Connect",
			disconnect: "Disconnect",
			leave: "Remove from my tailnet",
			leaveTitle: "Remove this Pi from your tailnet?",
			leaveText: "Its address stops working. Connecting again asks you to sign in to Tailscale.",
			leaveAct: "Remove",
			here: "This page uses that address, so it stops working. Open Pi on the computer it runs on to go on.",
			disconnectTitle: "Disconnect?",
			off: "Not connected",
			offHint: "Installs Tailscale for this Pi if this computer has none. No administrator password.",
			installing: "Downloading Tailscale",
			starting: "Connecting",
			signIn: "Sign in to Tailscale",
			signInHint: "Or make a free account. This page goes on by itself once you are signed in.",
			approve: "Waiting for approval",
			approveHint: "An admin of your tailnet has to approve this computer.",
			approveAct: "Open the machines page",
			https: "Allow a secure address",
			httpsHint: "Your tailnet needs HTTPS certificates turned on, once. This page goes on by itself.",
			httpsAct: "Turn it on",
			certificate: "Getting a certificate",
			certificateHint: "This takes up to a minute, the first time only.",
			on: "Connected",
			failed: "Not connected",
			again: "Trying again by itself.",
			getTailscale: "Get Tailscale",
			address: "Address",
			copy: "Copy the address",
			copied: "Copied",
			phone: "Open it on another device",
			phoneSteps:
				"Install Tailscale there and sign in with the same account. Then make a link and scan it with that device.",
			app: "On a phone, Pi is an app of its own, with notifications. An iPhone gets it by scanning a code.",
			appFirst:
				"The Android app opens this Pi over Tailscale. Connect above, then install Tailscale on the phone too.",
			appAgain:
				"The newest Android app of this Pi. If Android won’t install it, make a sign-in link above, then remove this app first.",
			androidApp: "Get the Android app",
			iphoneApp: "Get the iPhone app",
			offer: "Tailscale lets your own devices open this Pi from anywhere, over a private network.",
			offerOpen: "Connect with Tailscale",
		},
	},
	"tailscale",
);
