// Making and removing bots as tools of a bot's own sessions, for when the person tells it to. Removing asks them first,
// as any deleting does (`approvals.ts`).

import { agentTool, nul, obj, str } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, type HarnessTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { ProfileKind, type Role } from "./contract.ts";
import { BotName, Purpose } from "./model.ts";
import type { BotRef } from "./worker.ts";

export const REMOVE_BOT = agentTool(ProfileKind.name, "remove-bot");

export function botTools(bot: BotRef, role: Role): HarnessTool[] {
	// A routine has nobody to tell it to.
	if (role !== "main" && role !== "side") return [];
	return [
		defineTool({
			name: agentTool(ProfileKind.name, "make-bot"),
			scope: "main",
			description:
				"Make another bot, only when the person tells you to. name: short, no other bot's. purpose: what it is for and how " +
				"it should work, in a few sentences; all it knows at first. From a group chat it joins that chat (room: its " +
				"name); else it is in none, and only a Chief can write to it (session) until the person adds you both to one.",
			parameters: obj({ name: BotName, purpose: Purpose }),
			structuredOutputSchema: obj({ name: str(), room: str(), id: str(), session: str() }),
			execute: async (args, _api, context) => answered(await chord((ctx) => bot.makeBot!(args, ctx), context)),
		}),
		defineTool({
			name: REMOVE_BOT,
			scope: "main",
			description:
				"Remove another bot by its name, only when the person tells you to. Its chat, routines and computer are gone for " +
				"good; its memory is kept in the _archive folder. The person is asked by itself.",
			parameters: obj({ name: BotName }),
			structuredOutputSchema: nul(),
			execute: async (args, _api, context) => answered(await chord((ctx) => bot.removeBot!(args, ctx), context)),
		}),
	];
}
