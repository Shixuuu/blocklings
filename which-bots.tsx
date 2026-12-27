// Which bots may use something: as switches in its sheet, and as their blocks on its card.

import { Block } from "./block.tsx";
import styles from "./connect.module.css";
import { botsOf, useHub } from "./hub-context.tsx";
import parts from "./parts.module.css";
import { Toggle } from "./setting-rows.tsx";

/** A switch per bot: off until a person turns it on. */
export function WhichBots({
	chosen,
	onSet,
}: {
	readonly chosen: readonly string[];
	readonly onSet: (bot: string, on: boolean) => void;
}) {
	const bots = botsOf(useHub());
	return (
		<section className={styles.who}>
			<h3>Which bots may use it</h3>
			{bots.length === 0 ? <p className={parts.note}>There is no bot yet.</p> : null}
			<ul>
				{bots.map((bot) => (
					<li key={bot.id}>
						<Block cell={5} piece={bot.piece} still tint={bot.tint} />
						<span>{bot.name}</span>
						<Toggle checked={chosen.includes(bot.id)} label={bot.name} onChange={(on) => onSet(bot.id, on)} />
					</li>
				))}
			</ul>
		</section>
	);
}

export function Users({ bots }: { readonly bots: readonly string[] }) {
	const users = botsOf(useHub()).filter((bot) => bots.includes(bot.id));
	return (
		<span className={styles.users}>
			{users.slice(0, 5).map((bot) => (
				<Block cell={4} key={bot.id} piece={bot.piece} still tint={bot.tint} />
			))}
			{users.length === 0 ? "No bot yet" : null}
		</span>
	);
}
