// Words the plugin itself puts into a session: a routine's task, a room's turn, news for the main chat.

import {
	type Ctx,
	invalid,
	type JsonValue,
	type PiRoamPrincipal,
	type SessionId,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { AgentConversation, ROOT_MAIN, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { blocklingsPlugin } from "./plugin.ts";

export type Words = {
	readonly session: string;
	readonly text: string;
	/** Sent once however often it is tried. */
	readonly requestId: string;
	readonly name?: string;
	readonly entry?: { readonly kind: string; readonly data: JsonValue };
};

export async function sendAsPlugin(words: Words, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const control = await ctx.get(SessionControl, { session: words.session as SessionId });
	const author = { kind: "plugin", plugin: blocklingsPlugin.name, name: words.name ?? "Blocklings" } as const;
	const { text, requestId, entry } = words;
	await control.send(
		{ text, author, requestId, whenBusy: "followUp", ...(entry === undefined ? {} : { entry }) },
		ctx,
	);
}

/** Says `text` in a bot's chat as the person whose call `ctx` is. */
export async function sayAsPerson(session: string, text: string, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const chat = await ctx.get(AgentConversation, { session: session as SessionId, conversation: ROOT_MAIN });
	const send = withTicks(chat, "send");
	if (send === undefined) throw invalid("args", "This bot takes no messages now.");
	await send.submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx);
}
