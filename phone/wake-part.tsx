// Which apps' notifications wake a bot at once, and which bot: in the connector's sheet, on a computer too.

import { Button, Input } from "@earendil-works/elanor-react";
import { ErrorLine } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import styles from "../connect.module.css";
import { botsOf, useHub, useHubAction } from "../hub-context.tsx";
import type { App } from "../model.ts";
import parts from "../parts.module.css";
import { Row, Toggle } from "../setting-rows.tsx";
import { phoneHere } from "./app.ts";
import { type WakeApp, wokenOf } from "./contract.ts";

const list = new Intl.ListFormat("en", { type: "conjunction" });

export function WakePart({ app: { bots: readers } }: { readonly app: App }) {
	const hub = useHub();
	const { wakes, chiefs } = hub.data;
	const { action, call } = useHubAction();
	const [choosing, setChoosing] = useState(false);
	const woken = wokenOf(wakes, readers, chiefs);
	const bots = botsOf(hub).filter(({ id }) => readers.includes(id));
	const on = wakes.apps.filter((app) => app.on);
	const names = bots.filter(({ id }) => woken.includes(id)).map(({ name }) => name);
	const line =
		readers.length === 0
			? "Switch on a bot above first."
			: on.length === 0
				? "Choose the apps that can’t wait."
				: names.length === 0
					? "No bot is chosen."
					: `${list.format(on.map(({ name, id }) => name || id))} ${on.length === 1 ? "wakes" : "wake"} ${list.format(names)}.`;
	const set = (app: WakeApp) => void action.overlap((ctx) => call.setWake(app, ctx));
	return (
		<div className={parts.panel}>
			<Row label="Wake a bot at once" line={line}>
				<Button
					aria-expanded={choosing}
					disabled={readers.length === 0 && !choosing}
					hierarchy="secondary"
					onClick={() => setChoosing(!choosing)}
				>
					{choosing ? "Done" : "Choose"}
				</Button>
			</Row>
			{choosing ? (
				<>
					<WakeApps onSet={set} />
					{on.length === 0 ? null : (
						<div className={styles.phoneApps}>
							<Row label="Which bot looks" line="It writes to you if it matters. In quiet hours that waits." />
							<ul>
								{bots.map(({ id, name }) => (
									<li key={id}>
										<span>{name}</span>
										<Toggle
											checked={woken.includes(id)}
											label={`Wake ${name}`}
											onChange={(next) =>
												void action.overlap((ctx) =>
													call.setWakeBots(
														{ bots: next ? [...woken, id] : woken.filter((bot) => bot !== id) },
														ctx,
													),
												)
											}
										/>
									</li>
								))}
							</ul>
						</div>
					)}
				</>
			) : null}
			<ErrorLine text={action.error} />
		</div>
	);
}

/** The apps that sent something, and on the phone also those it is told to send. */
function WakeApps({ onSet }: { readonly onSet: (app: WakeApp) => void }) {
	const { wakes } = useHub().data;
	const [picked, setPicked] = useState<readonly WakeApp[]>([]);
	useEffect(() => {
		const phone = phoneHere();
		if (phone === undefined) return;
		void (async () => {
			// With all of them sent, it would be every app there is.
			if ((await phone.ask("state", {})).notifications.all) return;
			const { rows } = await phone.ask("apps", {});
			setPicked(rows.filter((app) => app.on).map(({ id, name }) => ({ id, name, on: false, words: "" })));
		})();
	}, []);
	const apps = [...wakes.apps, ...picked.filter(({ id }) => !wakes.apps.some((app) => app.id === id))].toSorted(
		(a, b) => (a.name || a.id).localeCompare(b.name || b.id),
	);
	if (apps.length === 0)
		return <p className={styles.wakeNone}>An app shows here once your phone sent something of it.</p>;
	return (
		<div className={styles.phoneApps}>
			<ul>
				{apps.map((app) => (
					<li key={app.id}>
						<span>{app.name || app.id}</span>
						<Toggle
							checked={app.on}
							label={`${app.name || app.id} wakes a bot`}
							onChange={(on) => onSet({ ...app, on })}
						/>
						{app.on ? <Words app={app} key={app.words} onSet={onSet} /> : null}
					</li>
				))}
			</ul>
		</div>
	);
}

function Words({ app, onSet }: { readonly app: WakeApp; readonly onSet: (app: WakeApp) => void }) {
	const [words, setWords] = useState(app.words);
	const save = () => {
		if (words.trim() !== app.words) onSet({ ...app, words: words.trim() });
	};
	return (
		<div className={styles.wakeWords}>
			<Input
				aria-label={`Only with these words, for ${app.name || app.id}`}
				maxLength={200}
				onBlur={save}
				onKeyDown={(event) => {
					if (event.key === "Enter") save();
				}}
				onValueChange={(value) => setWords(value)}
				placeholder="Any words. Or only with: paid, received"
				value={words}
			/>
		</div>
	);
}
