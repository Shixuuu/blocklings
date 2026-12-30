// The line under each chat in the list: its newest answer. A session says it as it answers (`worker.ts`); for one that
// answered before there were lines, it is read back from its chat here.

import type { Ctx, PiRoamPrincipal, Reference, SessionId } from "@earendil-works/pi-roam/v1";
import { withTicks } from "@earendil-works/pi-roam/v1";
import { AgentConversation, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import type { Store } from "./own.server.ts";
import { isThere } from "./places.ts";
import { previewOf } from "./preview.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;
type Part = { readonly type: string; readonly text?: string };
type Entry = {
	readonly kind: string;
	readonly model?: readonly { readonly content: string | readonly Part[] }[] | null;
};

/** The newest answer among entries, newest first, as a line; `""`: none. A step that calls a tool is no answer. */
export function lastAnswer(entries: readonly Entry[]): string {
	for (const { kind, model } of entries) {
		if (kind !== "pi.assistant") continue;
		const parts = (model ?? []).flatMap(({ content }) =>
			typeof content === "string" ? [{ type: "text", text: content }] : content,
		);
		if (parts.some(({ type }) => type === "toolCall")) continue;
		const line = previewOf(parts.flatMap((part) => (part.type === "text" ? [part.text ?? ""] : [])).join("\n\n"));
		if (line !== "") return line;
	}
	return "";
}

/** Gives every chat that has no line yet the one its newest answer makes. `ctx`: the server's. */
export async function fillLines(store: Reference<typeof Store>, ctx: ServerCtx): Promise<void> {
	const { bots, sides } = await store.read({}, ctx);
	const has = new Set(await store.lined({}, ctx));
	const chats = [
		...bots.map(({ id, session }) => ({ id: session, bot: id })),
		...sides.map(({ bot, session }) => ({ id: session, bot })),
	];
	for (const { id, bot } of chats) {
		if (id === "" || has.has(id) || !(await isThere(id, ctx))) continue;
		try {
			const chat = await ctx.get(AgentConversation, { session: id as SessionId, conversation: ROOT_MAIN });
			const read = withTicks(chat, "read");
			if (read === undefined) continue;
			const { items } = await read.entries({ order: "descending", limit: 100 }, ctx);
			const text = lastAnswer(items as Entry[]);
			if (text !== "") await store.fillLine({ id, bot, text }, ctx);
		} catch (error) {
			console.warn("blocklings: a chat's last line wasn't read:", error);
		}
	}
}
