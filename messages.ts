// The texts the plugin gives to Pi Roam's own screens: titles of its app and kinds, labels of its ticks, titles of its
// requests. The app's own screens hold their words themselves.

import { blocklingsPlugin } from "./plugin.ts";

export const messages = blocklingsPlugin.messages({
	en: {
		app: "Bots",
		home: "Blocklings",
		bot: "Bot",
		profile: "Bot profile",
		computer: "Bot computer",
		claude: "Claude plan",
		antigravity: "Google plan",
		showed: (what: string) => `Showed ${what}`,
		showing: (what: string) => `Showing ${what}`,
		showedSome: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Showed" : "showed"} ${count === 1 ? "something" : `${count} things`}`,
		saved: "Saved to memory",
		saving: "Saving to memory",
		notSaved: "Not saved to memory",
		tickRead: "Read",
		tickUse: "Be the bot",
		tickWork: "Work on it",
		tickEdit: "Change it",
		profileLine: "Part of this bot: it goes when the bot does.",
		approveAction: "Approve an action",
		approveSoul: "Approve a change to who it is",
		approveSecret: "Share a secret",
		notTheBot: "Only the bot itself works on its computer.",
		takeOver: "Take over the computer",
		notifications: "Notifications",
		ownApp: "Blocklings",
		ownAppSignedOut: "Sign in under Bots, Connectors.",
	},
});
