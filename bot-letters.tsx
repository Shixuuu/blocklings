// What another bot wrote, in a bot's chat, as a letter (moments.tsx) that opens when pressed. Pi Roam's transcript draws
// the message of another session's agent itself, whole and letter by letter, and offers no way to draw it otherwise. So
// a letter is drawn right behind each one, and the message is hidden by a style (moments.module.css). Without this the
// message is still there, plain.

import { imageLinks, Markdown } from "@earendil-works/elanor-markdown/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { type HubHeld, useHub } from "./hub-context.tsx";
import type { Bot } from "./model.ts";
import styles from "./moments.module.css";
import { Moment } from "./moments.tsx";
import { momentWords } from "./words.ts";

type Said = { readonly from: string; readonly text: string; readonly at: number };
type Place = Said & { readonly id: string; readonly message: Element; readonly drawn: HTMLElement };

const MESSAGE = '[data-transcript-user="agent"]';

/** Around a transcript: the messages of other bots in it. */
export function BotLetters({ children }: { readonly children: ReactNode }) {
	const hub = useHub();
	const root = useRef<HTMLDivElement>(null);
	const [places, setPlaces] = useState<readonly Place[]>([]);
	useEffect(() => {
		const within = root.current;
		if (within === null) return;
		let known: readonly Place[] = [];
		let made = 0;
		const look = () => {
			const now = [...within.querySelectorAll(MESSAGE)].map((message): Place => {
				const said = saidIn(message);
				const before = known.find((place) => place.message === message);
				if (before?.drawn.isConnected)
					return before.text === said.text && before.from === said.from && before.at === said.at
						? before
						: { ...before, ...said };
				const drawn = document.createElement("div");
				drawn.setAttribute("data-bot-letter", "");
				message.after(drawn);
				return { ...said, id: String(++made), message, drawn };
			});
			if (now.length === known.length && now.every((place, at) => place === known[at])) return undefined;
			const gone = known.filter(({ id }) => !now.some((place) => place.id === id));
			known = now;
			return gone;
		};
		const show = (gone: readonly Place[]) => {
			// Before the page paints: a message never shows plain first.
			flushSync(() => setPlaces(known));
			for (const { drawn } of gone) drawn.remove();
		};
		const observer = new MutationObserver(() => {
			const gone = look();
			if (gone !== undefined) show(gone);
		});
		observer.observe(within, { childList: true, subtree: true });
		if (look() !== undefined) setPlaces(known);
		return () => {
			observer.disconnect();
			for (const { drawn } of known) drawn.remove();
		};
	}, []);
	return (
		<div className={styles.letters} data-bot-chat="" ref={root}>
			{children}
			{places.map(({ id, drawn, from, text, at }) =>
				createPortal(
					<Moment about={text} bot={botNamed(hub, from)} kind="letter" words={`Message from ${from}`}>
						{Number.isNaN(at) ? null : <p className={styles.note}>{momentWords(at)}</p>}
						<Markdown breaks components={imageLinks} text={text} />
					</Moment>,
					drawn,
					id,
				),
			)}
		</div>
	);
}

/** What a drawn message says: its paragraphs, and what it quotes. */
function saidIn(message: Element): Said {
	const parts = message.querySelector("p, blockquote")?.parentElement?.children ?? [];
	const text = [...parts].map((part) => {
		const words = part.textContent ?? "";
		return part.tagName === "BLOCKQUOTE" ? words.replace(/^/gm, "> ") : words;
	});
	return {
		from: message.querySelector("[data-transcript-sender]")?.textContent?.trim() || "a bot",
		text: text.join("\n\n"),
		at: Date.parse(message.querySelector("time")?.dateTime ?? ""),
	};
}

/** The bot a chat of this name is of: its main one has the bot's, a side chat its own. */
function botNamed({ data }: HubHeld, name: string): Bot | undefined {
	const side = data.sides.rows.find(({ title }) => title === name);
	return data.bots.rows.find((bot) => bot.name === name) ?? data.bots.rows.find((bot) => bot.id === side?.bot);
}
