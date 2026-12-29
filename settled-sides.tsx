// What a bot kept of its side chats, on its Memory page.

import styles from "./bot.module.css";
import { useHub } from "./hub-context.tsx";
import type { Bot } from "./model.ts";
import { momentWords } from "./words.ts";

/** What was kept of a bot's side chats, the last settled first. */
export function SettledSides({ bot }: { readonly bot: Bot }) {
	const hub = useHub();
	const settled = hub.data.sides.rows
		.filter((side) => side.bot === bot.id && side.state === "settled")
		.toSorted((a, b) => (b.settledAt ?? 0) - (a.settledAt ?? 0))
		.slice(0, 10);
	if (settled.length === 0) return null;
	return (
		<section className={styles.settled}>
			<h2>From side chats</h2>
			<ul>
				{settled.map((side) => (
					<li key={side.id}>
						<b>{side.title}</b>
						<small>{side.settledAt === null ? "" : momentWords(side.settledAt)}</small>
						<p>{side.outcome}</p>
					</li>
				))}
			</ul>
		</section>
	);
}
