// A bot's memory as tools of its sessions. Helpers get none of them: what is worth keeping, the bot decides.

import { agentTool, arr, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, type HarnessTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { PROPOSE_SOUL } from "./approvals.ts";
import { ProfileKind } from "./contract.ts";
import { mapText } from "./memory-map.ts";
import type { BotRef } from "./worker.ts";

const text = (value: string) => ({ output: [{ type: "text" as const, text: value }] });

/** The longest claim kept whole of a script's call: with its source, within Pi Roam's 1,024 characters of JSON. */
const SUBJECT_MAX = 600;

/** The names of the tools a bot files with, those of scripts left out. */
export const FILING: ReadonlySet<string> = new Set([
	"remember",
	"search_memory",
	"read_memory",
	"map_memory",
	"write_memory",
]);

export function memoryTools(bot: BotRef): HarnessTool[] {
	return [
		defineTool({
			name: "remember",
			direct: true,
			scope: "main",
			description:
				"Note one lasting claim in today's log: a fact, preference, decision or open loop. One claim per call, in full, " +
				'with where it came from ("you", a link, "guess"). It is filed into your library later.',
			parameters: obj({ claim: str({ min: 1, max: 2000 }), source: str({ min: 1, max: 200 }) }),
			// What the chat shows of a script's call (`saved.ts`); Pi Roam keeps no longer one.
			subject: ({ claim, source }): Record<string, string> => (claim.length > SUBJECT_MAX ? {} : { claim, source }),
			execute: async (args, _api, context) =>
				text(`Noted in ${await chord((ctx) => bot.remember!(args, ctx), context)}.`),
		}),
		defineTool({
			name: "search_memory",
			direct: true,
			scope: "main",
			description: "Find lines in your memory folder holding every word of the query. Then read_memory the file.",
			parameters: obj({ query: str({ min: 1, max: 200 }) }),
			execute: async (args, _api, context) => {
				const hits = await chord((ctx) => bot.searchMemory!(args, ctx), context);
				if (hits.length === 0) return text("Nothing. Try fewer or other words.");
				return text(hits.map((hit) => `${hit.path}:${hit.line}: ${hit.text}`).join("\n"));
			},
		}),
		defineTool({
			name: "read_memory",
			direct: true,
			scope: "main",
			description: "Read a file of your memory folder; without a path, list every file with its heading.",
			parameters: obj({ path: opt(str({ min: 1, max: 500 })) }),
			execute: async ({ path }, _api, context) => {
				if (path !== undefined) return text(await chord((ctx) => bot.readMemory!({ path }, ctx), context));
				const files = await chord((ctx) => bot.listMemory!({}, ctx), context);
				return text(files.map((file) => `${file.path} - ${file.title}`).join("\n"));
			},
		}),
		defineTool({
			name: "map_memory",
			direct: true,
			scope: "main",
			description:
				"See how your notes link, by heading, without reading them. With a path: what that note links to, what links " +
				"to it, and what is one step further. Without: the most linked notes, and those nothing links to.",
			parameters: obj({ path: opt(str({ min: 1, max: 500 })) }),
			execute: async ({ path }, _api, context) =>
				text(mapText(await chord((ctx) => bot.mapMemory!({}, ctx), context), path)),
		}),
		defineTool({
			name: "write_memory",
			direct: true,
			scope: "main",
			description:
				"Write a file of your memory folder whole (Markdown or JSON): a library note, memory.md, a goal, a distilled day, " +
				"or _shared/user.md for what every bot should know about the person. Read it first when it exists. Link notes that " +
				"belong together, [name](../people/name.md): map_memory follows the links. The index is rebuilt for you. soul.md goes through propose_soul.",
			parameters: obj({ path: str({ min: 1, max: 500 }), text: str({ max: 100_000 }) }),
			subject: ({ path }) => ({ path }),
			execute: async (args, _api, context) => {
				await chord((ctx) => bot.writeMemory!(args, ctx), context);
				return text(`Wrote ${args.path}.`);
			},
		}),
		defineTool({
			name: agentTool(ProfileKind.name, "check-memory"),
			scope: "main",
			description:
				"Check your memory folder: broken links, files over their size, notes without a source. What is wrong.",
			parameters: obj({}),
			structuredOutputSchema: arr(str()),
			execute: async (_args, _api, context) => answered(await chord((ctx) => bot.checkMemory!({}, ctx), context)),
		}),
	];
}

/** Runs only once the person agreed (`approvals.ts` holds the call until then). */
export function proposeSoulTool(bot: BotRef): HarnessTool {
	return defineTool({
		name: PROPOSE_SOUL,
		direct: true,
		scope: "main",
		description:
			"Propose your whole new soul.md: who you are, how you work and talk, what you never do. Short, in your own words. " +
			"The person sees what changes and decides; the call waits for them.",
		parameters: obj({ text: str({ min: 1, max: 20_000 }) }),
		subject: () => ({ path: "soul.md" }),
		execute: async (args, _api, context) => {
			await chord((ctx) => bot.writeSoul!(args, ctx), context);
			return text("They agreed. Your soul.md is changed.");
		},
	});
}
