// What another bot wrote, in a bot's chat, with its Markdown drawn. Pi Roam's transcript shows a message of another
// session's agent letter by letter, asterisks and all, and offers no way to draw it otherwise. So each paragraph of one
// is drawn again right behind itself, and the plain one is hidden by a style (entries.module.css). Without this the
// words are still there, plain.

import { imageLinks, Markdown } from "@earendil-works/elanor-markdown/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import styles from "./entries.module.css";

type Place = { readonly id: string; readonly plain: Element; readonly drawn: HTMLElement; readonly text: string };

const DRAWN = "data-bot-words";

/** Around a transcript: the messages of other bots in it. */
export function BotWords({ children }: { readonly children: ReactNode }) {
	const root = useRef<HTMLDivElement>(null);
	const [places, setPlaces] = useState<readonly Place[]>([]);
	useEffect(() => {
		const within = root.current;
		if (within === null) return;
		let known: readonly Place[] = [];
		let made = 0;
		const look = () => {
			const plain = [...within.querySelectorAll('[data-transcript-user="agent"] p')].filter(
				// A paragraph with something in it (a mention) stays as it is, and what is drawn here is no message.
				(one) => one.childElementCount === 0 && one.closest(`[${DRAWN}]`) === null,
			);
			const now = plain.map((one) => {
				const text = one.textContent ?? "";
				const before = known.find((place) => place.plain === one);
				if (before?.drawn.isConnected) return before.text === text ? before : { ...before, text };
				const drawn = document.createElement("div");
				drawn.setAttribute(DRAWN, "");
				one.after(drawn);
				return { id: String(++made), plain: one, drawn, text };
			});
			if (now.length === known.length && now.every((place, at) => place === known[at])) return false;
			known = now;
			return true;
		};
		// Before the page paints: the words never show plain first.
		const observer = new MutationObserver(() => {
			if (look()) flushSync(() => setPlaces(known));
		});
		observer.observe(within, { childList: true, subtree: true });
		if (look()) setPlaces(known);
		return () => {
			observer.disconnect();
			for (const { drawn } of known) drawn.remove();
		};
	}, []);
	return (
		<div className={styles.botWords} ref={root}>
			{children}
			{places.map(({ id, drawn, text }) =>
				createPortal(<Markdown breaks components={imageLinks} text={text} />, drawn, id),
			)}
		</div>
	);
}
