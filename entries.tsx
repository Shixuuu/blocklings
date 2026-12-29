// The plugin's own lines in a bot's chat: what a routine brought, folded, what the person said in a
// group chat, and quiet marks ("Tess landed").

import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./entries.module.css";

export function NewsLine({
	entry,
}: EntryRendererProps<{ readonly routine: string; readonly text: string; readonly at: number }>) {
	return (
		<details className={styles.news}>
			<summary>What it found</summary>
			<p>{entry.data.text}</p>
		</details>
	);
}

/** What the person said in a group chat, as it reached this bot. */
export function GroupLine({ entry }: EntryRendererProps<{ readonly name: string; readonly text: string }>) {
	return (
		<div className={styles.group}>
			<small>In {entry.data.name}</small>
			<p>{entry.data.text}</p>
		</div>
	);
}

export function MarkLine({ entry }: EntryRendererProps<{ readonly text: string }>) {
	return <span className={styles.mark}>{entry.data.text}</span>;
}
