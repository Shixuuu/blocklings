// A bot's side of its group chats, on its session's worker: Pi Roam's agent to agent tools, kept to the bots it shares
// a group chat with, and what goes through them, and what it answers for a group chat, shown to the person there. What
// began a run is read from the run's own entries, so it is known after a restart as before one.

import { agentTool, type Context } from "@earendil-works/pi-roam/v1";
import { MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { drawnInput, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	chord,
	type EntryId,
	GenerationTask,
	type HookApi,
	hook,
	LiveDoc,
	ToolTask,
} from "@earendil-works/pi-roam/v1/worker";
import { GroupEntry, type Profile } from "./contract.ts";
import { SEND } from "./prompt.ts";
import type { Began } from "./turns.ts";
import type { BotRef } from "./worker.ts";

const NAMES_A_SESSION: ReadonlySet<string> = new Set([
	SEND,
	agentTool(MessagesKind.name, "answer"),
	agentTool(MessagesKind.name, "stop"),
]);
/** Entries read at once. */
const PAGE = 100;

export type GroupChats = {
	readonly session: string;
	readonly bot: BotRef;
	/** Whether this is the session's main conversation: a helper's answers are not the bot's. */
	readonly isMain: (conversation: ConversationId) => boolean;
};

/** Why a call may not go out; `undefined`: it may. */
export function refusalOf(name: string, session: unknown, { reach }: Pick<Profile, "reach">): string | undefined {
	if (!NAMES_A_SESSION.has(name) || reach.includes(String(session))) return undefined;
	return "You share no group chat with that one. The person decides who does.";
}

/** What an entry brought into a run from outside the bot's own chat; `undefined`: nothing. */
export function beganBy(entry: { readonly kind: string; readonly data?: unknown }): Began | undefined {
	if (entry.kind === GroupEntry.kind) {
		const { room } = (drawnInput(entry)?.data ?? {}) as { room?: string };
		return room === undefined ? undefined : { kind: "room", room };
	}
	const author = inputAuthor(entry);
	return author?.kind === "agent" ? { kind: "bot", session: author.session } : undefined;
}

/** Reads what came into the run under way, oldest first, each entry once. */
function runReader() {
	let run: EntryId | undefined;
	let next: EntryId | undefined;
	let began: Began[] = [];
	return async (api: HookApi, context: Context, first?: EntryId): Promise<readonly Began[]> => {
		const start = first ?? (await api.snapshot(LiveDoc, api.conversationId, context))?.run?.first;
		if (start === undefined) return [];
		if (start !== run) {
			run = start;
			next = start;
			began = [];
		}
		for (;;) {
			const query = { minEntryId: next!, order: "ascending" } as const;
			const { items } = await api.entries(query, PAGE, undefined, context);
			for (const entry of items) {
				const from = beganBy(entry);
				if (from !== undefined) began.push(from);
			}
			const last = items.at(-1);
			if (last !== undefined) next = (last.id + 1) as EntryId;
			if (items.length < PAGE) return [...began];
		}
	};
}

export function groupHooks({ session, bot, isMain }: GroupChats) {
	const read = runReader();
	const isChat = (conversation: ConversationId) => bot.profile.value.role === "main" && isMain(conversation);
	/** What began the chat's run; a helper's or a routine's own counts as the bot's own. */
	const beganIn = async (api: HookApi, context: Context, first?: EntryId) =>
		isChat(api.conversationId) ? read(api, context, first) : [];
	let told = "";
	return [
		hook(ToolTask, {
			beforeTool: async (call, api, context) => {
				const why = refusalOf(call.name, call.arguments.session, bot.profile.value);
				if (why !== undefined) return { block: why };
				if (call.name !== SEND) return undefined;
				const { session: to, message: text } = call.arguments as { session: string; message: unknown };
				if (typeof text !== "string" || text === "") return undefined;
				const began = [...(await beganIn(api, context))];
				const key = `${session}:${api.taskId}`;
				const missed = await chord((ctx) => bot.sending!({ to, text, key, began }, ctx), context);
				return missed === "" ? undefined : { arguments: { ...call.arguments, message: `${missed}${text}` } };
			},
			afterTool: async (call, result, api, context) => {
				if (call.name !== SEND || !bot.profile.value.reach.includes(String(call.arguments.session)))
					return undefined;
				const sent = {
					to: String(call.arguments.session),
					key: `${session}:${api.taskId}`,
					arrived: result.isError !== true,
				};
				await chord((ctx) => bot.sent!(sent, ctx), context);
				return undefined;
			},
		}),
		hook(GenerationTask, {
			beforeRequest: async (_request, api, context) => {
				if (!isChat(api.conversationId)) return undefined;
				try {
					const began = [...(await read(api, context))];
					const now = JSON.stringify([api.taskId, began]);
					if (now !== told) await chord((ctx) => bot.turn!({ began }, ctx), context);
					told = now;
				} catch (error) {
					// Only what the group chat shows of it is late: the bot answers either way.
					console.warn("blocklings: a group chat wasn't told who is at work:", error);
				}
				return undefined;
			},
			afterRun: async (run, api, context) => {
				if (run.reason !== "answer" || !isChat(api.conversationId)) return undefined;
				const began = [...(await beganIn(api, context, run.first))];
				if (began.length === 0) return undefined;
				const text = wordsOf((await api.entry(run.answer, context))?.model ?? []);
				const key = `${session}:${run.answer}`;
				if (text !== "") await chord((ctx) => bot.answered!({ text, key, began }, ctx), context);
				return undefined;
			},
		}),
	];
}

type Said = { readonly role: string; readonly content: string | readonly { readonly type: string }[] };

/** The words of an entry's messages, without thoughts and calls. */
export function wordsOf(messages: readonly Said[]): string {
	return messages
		.flatMap(({ content }) =>
			typeof content === "string"
				? [content]
				: content.flatMap((part) => ("text" in part && part.type === "text" ? [String(part.text)] : [])),
		)
		.join("\n\n")
		.trim();
}
