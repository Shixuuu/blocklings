// The section's front page: every bot come to rest in one well, ten cells wide. Before the first bot, what a bot is.

import { ButtonLink } from "@earendil-works/elanor-react";
import { AddIcon } from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import { type CSSProperties, useState } from "react";
import { Block } from "./block.tsx";
import { SHAPES, settle, WELL_COLUMNS } from "./block-shapes.ts";
import { botsOf, computerOf, useDoing, useHub } from "./hub-context.tsx";
import type { Bot, Piece, Tint } from "./model.ts";
import { Corners } from "./page-parts.tsx";
import { useSpotHref } from "./route.ts";
import styles from "./start.module.css";
import boardStyles from "./tasks/board.module.css";
import { Board } from "./tasks/board.tsx";

/** A cell of the well, in pixels. */
const CELL = 34;
/** Rows kept free above the highest piece, for the next to fall through. */
const HEADROOM = 3;
const LEAST_ROWS = 9;

/** What falls into the well while there is no bot. */
const PREVIEW: readonly { readonly piece: Piece; readonly tint: Tint }[] = [
	{ piece: "L", tint: "orange" },
	{ piece: "S", tint: "green" },
	{ piece: "O", tint: "yellow" },
	{ piece: "T", tint: "violet" },
	{ piece: "I", tint: "blue" },
];

export function StartScreen() {
	const hub = useHub();
	const href = useSpotHref();
	const bots = botsOf(hub);
	const first = bots.length === 0;
	return (
		<div className={styles.front}>
			<TitleBarTitle title="Bots" />
			{first ? null : (
				<div className={boardStyles.atStart}>
					<Board />
				</div>
			)}
			<div className={styles.start}>
				<div className={styles.words}>
					<h1>{first ? "Make a bot that stays" : "Your bots"}</h1>
					<p>
						{first
							? "Each bot keeps one endless chat, its own memory, its own routines and its own computer. You talk to it like a person who already knows the background."
							: "Pick one to talk to, or add another."}
					</p>
					<ButtonLink hierarchy="primary" href={href({ kind: "new" })} iconStart={<AddIcon />}>
						{first ? "Make your first bot" : "New bot"}
					</ButtonLink>
					{first ? null : <Recent />}
				</div>
				<Well bots={bots} />
			</div>
		</div>
	);
}

function Well({ bots }: { readonly bots: readonly Bot[] }) {
	const [pointed, setPointed] = useState<string>();
	const shown = bots.length === 0 ? PREVIEW : bots;
	const spots = settle(shown.map(({ piece }) => piece));
	const highest = Math.max(...spots.map((spot, index) => spot.height + SHAPES[shown[index]!.piece].rows));
	const rows = Math.max(LEAST_ROWS, highest + HEADROOM);
	const name = bots.find((bot) => bot.id === pointed)?.name;
	return (
		<div className={styles.wellFrame}>
			<Corners />
			<div
				className={styles.well}
				style={{
					inlineSize: WELL_COLUMNS * CELL - 1,
					blockSize: rows * CELL - 1,
					backgroundSize: `${CELL}px ${CELL}px`,
				}}
			>
				{shown.map((one, index) => {
					const { column, height } = spots[index]!;
					const place: CSSProperties & { "--turn": string } = {
						insetInlineStart: column * CELL,
						insetBlockEnd: height * CELL,
						"--turn": `${index * 90}ms`,
					};
					return "id" in one ? (
						<LandedBot bot={one as Bot} key={(one as Bot).id} onPoint={setPointed} place={place} />
					) : (
						<span className={styles.landed} key={one.piece} style={place}>
							<Block cell={CELL} piece={one.piece} tint={one.tint} />
						</span>
					);
				})}
			</div>
			<p className={styles.pointed}>
				{name ?? (bots.length === 0 ? "" : bots.length === 1 ? "1 bot" : `${bots.length} bots`)}
			</p>
		</div>
	);
}

function LandedBot({
	bot,
	place,
	onPoint,
}: {
	readonly bot: Bot;
	readonly place: CSSProperties;
	readonly onPoint: (bot: string | undefined) => void;
}) {
	const hub = useHub();
	const href = useSpotHref();
	const doing = useDoing(bot, computerOf(hub, bot.id));
	return (
		<a
			aria-label={`${bot.name}: ${doing.words}`}
			className={styles.landed}
			href={href({ kind: "bot", bot: bot.id, tab: "chat" })}
			onBlur={() => onPoint(undefined)}
			onFocus={() => onPoint(bot.id)}
			onPointerEnter={() => onPoint(bot.id)}
			onPointerLeave={() => onPoint(undefined)}
			style={place}
		>
			<Block cell={CELL} mood={doing.mood} piece={bot.piece} tint={bot.tint} />
		</a>
	);
}

/** The latest news routines brought, each opening its bot. */
function Recent() {
	const hub = useHub();
	const href = useSpotHref();
	const news = hub.data.runs.rows.filter((run) => run.news !== "" && run.state === "told").slice(0, 4);
	if (news.length === 0) return null;
	return (
		<div className={styles.recent}>
			<h2>Lately</h2>
			<ul>
				{news.map((run) => {
					const bot = hub.data.bots.rows.find((other) => other.id === run.bot);
					if (bot === undefined) return null;
					return (
						<li key={run.id}>
							<a href={href({ kind: "bot", bot: bot.id, tab: "chat" })}>
								<Block cell={5} piece={bot.piece} still tint={bot.tint} />
								<span>
									<b>{bot.name}</b> {run.news}
								</span>
							</a>
						</li>
					);
				})}
			</ul>
		</div>
	);
}
