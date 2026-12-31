// The line of a routine run in a bot's chat (moments.tsx). A press shows what the run said; a streak of runs with
// nothing between them is one line, and a press shows them all by time.

import { imageLinks, Markdown } from "@earendil-works/elanor-markdown/react";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useContext } from "react";
import { HubContext } from "./hub-context.tsx";
import styles from "./moments.module.css";
import { Moment, useBotOf } from "./moments.tsx";
import { Bolt, Clock, Heart } from "./pixels.tsx";
import type { RunItem, RunKind, RunStreak } from "./run-lines.ts";
import { momentWords } from "./words.ts";

const WORDS: Record<RunKind, string> = { cron: "Automation ran", heartbeat: "Heartbeat", hook: "Hook fired" };
const SIGNS = { cron: Clock, heartbeat: Heart, hook: Bolt };

export function RunLine({ entry, session }: EntryRendererProps<RunStreak>) {
	const bot = useBotOf(session);
	const { runs, count } = entry.data;
	const newest = runs.at(-1);
	if (newest === undefined) return null;
	const mixed = runs.some((run) => run.kind !== newest.kind);
	const failed = runs.some((run) => run.failed);
	const words = mixed ? "Ran in the background" : WORDS[newest.kind];
	return (
		<Moment
			about={runs.every((run) => run.title === newest.title) ? newest.title : ""}
			bot={bot}
			count={count}
			failed={failed}
			kind={newest.kind}
			sheetTitle={count > 1 ? `${words} ×${count}` : newest.title}
			words={failed ? `${words} · failed` : words}
		>
			{count > runs.length ? <p className={styles.note}>The newest {runs.length} are listed.</p> : null}
			<ol className={styles.timeline}>
				{runs.map((run) => (
					<Ran key={run.id} run={run} />
				))}
			</ol>
		</Moment>
	);
}

function Ran({ run }: { readonly run: RunItem }) {
	// The page holds the newest runs whole; an older one has the start of what it said, kept in its line.
	const held = useContext(HubContext)?.data.runs.rows.find((one) => one.id === run.id);
	const said = held === undefined ? run.said : [held.news, held.outcome].filter((text) => text !== "").join("\n\n");
	const Sign = SIGNS[run.kind];
	return (
		<li className={styles.run}>
			<Sign />
			<p className={styles.note}>
				{WORDS[run.kind]} · {run.title} · {momentWords(run.at)}
				{run.failed ? " · failed" : ""}
			</p>
			<Markdown breaks components={imageLinks} text={said === "" ? "It said nothing." : said} />
		</li>
	);
}
