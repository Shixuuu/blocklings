// Routines as tools of a bot's sessions, and `finish`, which ends the run a background session is on.

import { agentTool, arr, nul, obj, str, union } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, type HarnessTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { ProfileKind, type Role, RoutineInput } from "./contract.ts";
import { Routine } from "./model.ts";
import type { BotRef } from "./worker.ts";

export function routineTools(bot: BotRef, role: Role): HarnessTool[] {
	const tools: HarnessTool[] = [
		defineTool({
			name: agentTool(ProfileKind.name, "list-routines"),
			scope: "main",
			description: "Your routines.",
			parameters: obj({}),
			structuredOutputSchema: arr(Routine),
			execute: async (_args, _api, context) => answered(await chord((ctx) => bot.routines!({}, ctx), context)),
		}),
		defineTool({
			name: agentTool(ProfileKind.name, "make-routine"),
			scope: "main",
			description:
				"Do something later or again without being asked. trigger: { kind: 'cron', cron: '0 8 * * 1-5' } (five fields, the " +
				"person's local time), { kind: 'once', at: <ms since 1970> }, { kind: 'webhook', token: '' } (a new address is " +
				"made), { kind: 'bot', bot: <id> } (another bot finished a routine), or { kind: 'app', app: <name>, watch: 'new " +
				"mail from my landlord', every: 15 } (checks a connected app every so many minutes). task says all a run needs to " +
				"know: it doesn't see this chat. forTask: the id of the task on the Tasks board it serves, so that it shows there.",
			parameters: RoutineInput,
			structuredOutputSchema: Routine,
			execute: async (args, _api, context) => answered(await chord((ctx) => bot.makeRoutine!(args, ctx), context)),
		}),
		defineTool({
			name: agentTool(ProfileKind.name, "remove-routine"),
			scope: "main",
			description: "Remove one of your routines.",
			parameters: obj({ id: str() }),
			structuredOutputSchema: nul(),
			execute: async (args, _api, context) => answered(await chord((ctx) => bot.removeRoutine!(args, ctx), context)),
		}),
	];
	if (role !== "background") return tools;
	return [
		...tools,
		defineTool({
			name: "finish",
			direct: true,
			callers: ["model"],
			scope: "main",
			description:
				"End this routine run. outcome: what you did, for the log. tell: null when there is nothing worth interrupting the " +
				"person for, else what they should hear, complete in itself (you will say it in your chat with them).",
			parameters: obj({ outcome: str({ min: 1, max: 4000 }), tell: union([str({ min: 1, max: 8000 }), nul()]) }),
			execute: async (args, _api, context) => {
				await chord((ctx) => bot.finish!(args, ctx), context);
				return { output: [{ type: "text", text: "Run finished." }], control: { terminate: true } };
			},
		}),
	];
}
