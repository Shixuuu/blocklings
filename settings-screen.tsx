// The settings of the whole section: what every bot runs by unless it has its own, and what they share.

import { ErrorLine } from "@earendil-works/pi-roam/v1/web";
import { useHub, useHubAction } from "./hub-context.tsx";
import type { SharedSettings } from "./model.ts";
import { Page, Panel, Pick } from "./page-parts.tsx";
import parts from "./parts.module.css";
import { Row, SettingRows, Toggle } from "./setting-rows.tsx";
import styles from "./settings.module.css";

const upTo = (most: number, words: (count: number) => string) =>
	Array.from({ length: most }, (_, index) => ({ value: String(index + 1), label: words(index + 1) }));

export function SettingsScreen() {
	const { settings } = useHub().data;
	const { action, call } = useHubAction();
	const set = (change: Partial<SharedSettings>) =>
		void action.overlap((ctx) => call.setSettings({ ...settings, ...change }, ctx));
	return (
		<Page line="For every bot, unless a bot has its own." title="Bot settings">
			<div className={parts.stack}>
				<ErrorLine text={action.error} />
				<Panel>
					<SettingRows
						onChange={(change) => set({ defaults: { ...settings.defaults, ...change } })}
						values={settings.defaults}
					/>
				</Panel>
				<Panel title="Shared by all bots">
					<div className={styles.rows}>
						<Row
							label="Computers on at once"
							line="More wait until one goes to sleep. Each takes up to 3 GB of memory."
						>
							<Pick
								label="Computers on at once"
								onPick={(value) => set({ maxAwake: Number(value) })}
								options={upTo(8, (count) => String(count))}
								value={String(settings.maxAwake)}
							/>
						</Row>
						<Row
							label="Group chats pause after"
							line="How often bots may answer each other before you say go on."
						>
							<Pick
								label="Group chats pause after"
								onPick={(value) => set({ roomRounds: Number(value) })}
								options={upTo(10, (count) => (count === 1 ? "1 round" : `${count} rounds`))}
								value={String(settings.roomRounds)}
							/>
						</Row>
						<Row
							label="Playful animations"
							line="The blocks move, turn and clear rows. Your system’s reduced motion always wins."
						>
							<Toggle
								checked={settings.playful}
								label="Playful animations"
								onChange={(playful) => set({ playful })}
							/>
						</Row>
					</div>
				</Panel>
			</div>
		</Page>
	);
}
