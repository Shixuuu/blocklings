// The plugin's own lines in a bot's chat: what a routine brought, folded, and quiet marks ("Tess landed").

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

export function MarkLine({ entry }: EntryRendererProps<{ readonly text: string }>) {
	return <span className={styles.mark}>{entry.data.text}</span>;
}
