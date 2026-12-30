// A moment in a bot's chat: one quiet line over the column, as Pi Roam marks a handoff, with the bot's block at work in
// pixels. A press opens the whole of it. What it saved is `memory-card.tsx`, what another bot wrote `bot-letters.tsx`.

import { Marker } from "@earendil-works/elanor-react";
import { ChevronRightIcon, SheetFrame, useSheet } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { Block } from "./block.tsx";
import type { Bot } from "./model.ts";
import styles from "./moments.module.css";
import { Brain, Letter } from "./pixels.tsx";
import { previewOf } from "./preview.ts";

export function Moment({
	kind,
	bot,
	words,
	about,
	children,
}: {
	readonly kind: "memory" | "letter";
	/** Whose block it is; none for a bot that is gone. */
	readonly bot: Bot | undefined;
	readonly words: string;
	/** What it is about, of which the line shows the start. */
	readonly about: string;
	/** The whole of it. */
	readonly children: ReactNode;
}) {
	const sheet = useSheet();
	const line = useRef<HTMLDivElement>(null);
	const seen = useSeen(line);
	return (
		<>
			<Marker.Root className={styles.moment} data-moment={kind} data-seen={seen ? "" : undefined} ref={line}>
				<Marker.Label
					render={<button className={styles.press} onClick={() => sheet.open("whole")} type="button" />}
				>
					<span aria-hidden="true" className={styles.scene} data-tint={bot?.tint}>
						{bot === undefined ? null : <Block cell={5} piece={bot.piece} still tint={bot.tint} />}
						{kind === "memory" ? (
							<>
								<i className={styles.bit} />
								<Brain />
							</>
						) : (
							<Letter />
						)}
					</span>
					<span className={styles.words}>{words}</span> <span className={styles.about}>{previewOf(about)}</span>
					<ChevronRightIcon className={styles.chevron} />
				</Marker.Label>
			</Marker.Root>
			{sheet.isOpen("whole") ? (
				<SheetFrame onClose={sheet.close} title={words}>
					<div className={styles.whole}>{children}</div>
				</SheetFrame>
			) : null}
		</>
	);
}

/** Whether `target` has been on the screen: it plays then, not unseen. */
function useSeen(target: RefObject<HTMLElement | null>): boolean {
	const [seen, setSeen] = useState(false);
	useEffect(() => {
		const element = target.current;
		if (element === null) return;
		const watcher = new IntersectionObserver(
			(found) => {
				if (!found.some(({ isIntersecting }) => isIntersecting)) return;
				setSeen(true);
				watcher.disconnect();
			},
			{ threshold: 0.6 },
		);
		watcher.observe(element);
		return () => watcher.disconnect();
	}, [target]);
	return seen;
}
