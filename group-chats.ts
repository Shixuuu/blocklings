// A bot's side of its group chats, on its session's worker: Pi Roam's agent to agent tools, kept to the bots it shares
// a group chat with, and what goes through them shown to the person in the chat.

import { agentTool } from "@earendil-works/pi-roam/v1";
import { MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { type ConversationId, chord, GenerationTask, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import type { Profile } from "./contract.ts";
import { SEND } from "./prompt.ts";
import type { BotRef } from "./worker.ts";

const NAMES_A_SESSION: ReadonlySet<string> = new Set([
	SEND,
	agentTool(MessagesKind.name, "answer"),
	agentTool(MessagesKind.name, "stop"),
]);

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

export function groupHooks({ session, bot, isMain }: GroupChats) {
	return [
		hook(ToolTask, {
			beforeTool: (call) => {
				const why = refusalOf(call.name, call.arguments.session, bot.profile.value);
				return why === undefined ? undefined : { block: why };
			},
			afterTool: async (call, result, api, context) => {
				if (call.name !== SEND || result.isError === true) return undefined;
				const { session: to, message: text } = call.arguments as { session: string; message: string };
				await chord((ctx) => bot.sent!({ to, text, key: `${session}:${api.taskId}` }, ctx), context);
				return undefined;
			},
		}),
		hook(GenerationTask, {
			afterRun: async (run, api, context) => {
				if (run.reason !== "answer" || bot.profile.value.role !== "room" || !isMain(api.conversationId))
					return undefined;
				const text = wordsOf((await api.entry(run.answer, context))?.model ?? []);
				if (text !== "")
					await chord((ctx) => bot.answered!({ text, key: `${session}:${run.answer}` }, ctx), context);
				return undefined;
			},
		}),
	];
}

type Said = { readonly role: string; readonly content: string | readonly { readonly type: string }[] };

/** The words of an entry's messages, without thoughts and calls. */
function wordsOf(messages: readonly Said[]): string {
	return messages
		.flatMap(({ content }) =>
			typeof content === "string"
				? [content]
				: content.flatMap((part) => ("text" in part && part.type === "text" ? [String(part.text)] : [])),
		)
		.join("\n\n")
		.trim();
}
