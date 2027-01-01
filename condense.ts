// Condensing a bot's chat before it grows past its limit (docs/design.md, "Condensing"). When an answer leaves the
// context at or over the limit, the bot gets a turn for it: it files what matters while the whole chat is still in the
// provider's cache, then calls `condense`, which starts its next context from its own note. Pi Roam's own compaction
// stays set a step above the limit, for a bot that doesn't.

import { type Context, obj, str } from "@earendil-works/pi-roam/v1";
import { type ConversationId, GenerationTask, type HookApi, hook } from "@earendil-works/pi-roam/v1/worker";
import { defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { CONDENSE_ASK, START_FRESH, STILL_THERE } from "./prompt.ts";

/** The tool that starts a bot's next context. */
export const condenseTool = defineTool({
	name: "condense",
	direct: true,
	callers: ["model"],
	scope: "main",
	description:
		"Start your next context from a note of your own; the chat stays visible to the person and you can search it. " +
		"Only when asked to condense or start fresh, after filing what matters into memory. The note is all you keep in " +
		"view beside your standing files: what is under way, what was agreed, open questions, where the files are.",
	parameters: obj({ note: str({ min: 1, max: 40_000, pattern: "\\S" }) }),
	replay: "safe",
	execute: async ({ note }) => ({
		output: [{ type: "text", text: "Your next context starts with this note." }],
		control: { handoff: note, terminate: true },
	}),
});

/** Where a chat condenses with a model of `window` tokens and `maxTokens` reply room, and Pi Roam's compaction reserve. */
export function limits(
	condenseAt: number,
	window: number,
	maxTokens = 0,
): { readonly ask: number; readonly reserve: number } {
	const nativeReserve = Math.min(Math.max(16_000, maxTokens), Math.floor(window * 0.2));
	let blocking = window - nativeReserve;
	const filingRoom = Math.min(32_000, Math.floor(window * 0.2));
	const ask = Math.min(
		condenseAt,
		Math.max(Math.min(blocking - filingRoom, Math.floor(blocking * 0.87)), Math.floor(window * 0.5)),
	);
	blocking = Math.min(blocking, Math.max(Math.floor(ask * 1.15), ask + filingRoom));
	return { ask, reserve: window - blocking };
}

export type Condensing = {
	readonly condenseAt: number;
	/** Whether this is the session's main conversation: a helper's never condenses this way. */
	readonly isMain: (conversation: ConversationId) => boolean;
	/** Sets where the main conversation compacts by itself with model `model`. */
	readonly compactAt: (model: string, reserveTokens: number, context: Context) => Promise<void>;
	/** Has the plugin ask the bot to condense; once for `after`, the entry it follows. */
	readonly ask: (why: "full" | "fresh", after: string, context: Context) => Promise<void>;
};

/** Asks once, when an answer left the context at or over the limit, or when one came instead of a fresh start. */
export function condenseHook({ condenseAt, isMain, compactAt, ask: askTo }: Condensing) {
	/** The model and limit the compaction was last set for, by this worker. */
	let set = "";
	/**
	 * Keeps the compaction at the limits of the model the chat thinks with, and answers where the bot is asked. By the
	 * chat's own choice: an answer names its provider otherwise than Pi Roam's compaction and model list do.
	 */
	const sync = async (api: HookApi, context: Context): Promise<number> => {
		const ref = (await api.agent(context)).model;
		const info = ref === undefined ? undefined : api.models.getModel(ref.provider, ref.modelId);
		const { ask, reserve } = limits(condenseAt, info?.contextWindow ?? 200_000, info?.maxTokens);
		if (ref === undefined || info === undefined) return ask;
		const model = `${ref.provider}/${ref.modelId}`;
		if (set !== `${model}:${reserve}`) {
			try {
				await compactAt(model, reserve, context);
				set = `${model}:${reserve}`;
			} catch (error) {
				// Tried again at the next request; the bot is asked to condense either way.
				console.warn("blocklings: a chat's compaction wasn't set:", error);
			}
		}
		return ask;
	};
	return hook(GenerationTask, {
		// Before a request too: a fresh chat and a switched model have their limits from the first turn.
		beforeRequest: async (_request, api, context) => {
			if (isMain(api.conversationId)) await sync(api, context);
			return undefined;
		},
		onYield: async (answer, api, context) => {
			if (!isMain(api.conversationId)) return undefined;
			const ask = await sync(api, context);
			const { items } = await api.entries({ order: "descending" }, 60, undefined, context);
			// What was said since the chat last started fresh, newest first.
			const reset = items.findIndex(({ kind }) => kind === "pi.reset");
			const said = items
				.slice(0, reset === -1 ? undefined : reset)
				.filter((entry) => entry.model?.[0]?.role === "user");
			const wordsOf = (entry: (typeof said)[number] | undefined) => JSON.stringify(entry?.model?.[0]?.content ?? "");
			// The person may have written on while it was at it, and had their answer in place of the fresh start.
			const pressed = said.find((entry) => wordsOf(entry).includes(START_FRESH.slice(0, 40)));
			if (pressed !== undefined) {
				await askTo("fresh", String(pressed.id), context);
				return undefined;
			}
			const newest = said[0];
			const told = wordsOf(newest);
			const { input, cacheRead, cacheWrite, output } = answer.usage;
			if (input + cacheRead + cacheWrite + output < ask) return undefined;
			if ([CONDENSE_ASK, STILL_THERE].some((asked) => told.includes(asked.slice(0, 40)))) return undefined;
			// A turn of its own, not a longer one: what the plugin says is a quiet line then, no message.
			await askTo("full", String(newest?.id), context);
			return undefined;
		},
	});
}
