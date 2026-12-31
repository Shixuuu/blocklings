// A reply on its way to a bot's chat: a press elsewhere, on a task, opens the chat with what is replied to already quoted
// in its composer. It lives in the page alone, and only as long as the chat takes to open.

import type { Quote } from "@earendil-works/pi-roam/v1/web/transcript";
import { type RefObject, useEffect } from "react";
import type { Task } from "./tasks/model.ts";

/** The chat has opened by then, or it was opened somewhere else. */
const OPENS_WITHIN = 10_000;

let waiting: { readonly bot: string; readonly quote: Quote; readonly at: number } | undefined;

/** Has `bot`'s chat, opened by the same press, start with `quote`. */
export function replyIn(bot: string, quote: Quote): void {
	waiting = { bot, quote, at: Date.now() };
}

function replyFor(bot: string): Quote | undefined {
	return waiting?.bot === bot && Date.now() - waiting.at < OPENS_WITHIN ? waiting.quote : undefined;
}

/**
 * A task as it is replied to. Pi's composer shows more than three lines as one piece, taken out with one press, and has
 * it once however often the same is quoted; so there are always more.
 */
export function quoteOfTask({
	id,
	title,
	did,
	didAt,
	ask,
}: Pick<Task, "id" | "title" | "did" | "didAt" | "ask">): Quote {
	const last = did.trim() || (ask.trim() === "" ? "Nothing done yet" : `You asked: ${ask.trim()}`);
	return { kind: "answer", key: `task:${id}:${didAt}`, markdown: `${title}\n\n${last}\n\nFrom the Tasks board` };
}

/** Quotes what waits for `bot`'s chat once the composer inside `chat` is there; `writes`: whether there is to be one. */
export function useReply(
	bot: string,
	writes: boolean,
	chat: RefObject<HTMLElement | null>,
	composer: RefObject<{ readonly quote: (quote: Quote) => void } | null>,
): void {
	useEffect(() => {
		if (!writes || replyFor(bot) === undefined) return;
		const timer = setInterval(() => {
			const quote = replyFor(bot);
			if (quote === undefined) return clearInterval(timer);
			// The handle is there before the field is, and until then drops what it is given.
			if (composer.current === null || !chat.current?.querySelector("[data-composer-field]")) return;
			clearInterval(timer);
			waiting = undefined;
			composer.current.quote(quote);
		}, 50);
		return () => clearInterval(timer);
	}, [bot, writes, chat, composer]);
}
