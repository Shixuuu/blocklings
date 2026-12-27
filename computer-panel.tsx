// A bot's computer beside its chat: its screen while it is on, and who has it. Taking over stops the bot until the
// computer is handed back, also when this page closes.

import { Button } from "@earendil-works/elanor-react";
import { ErrorLine } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useState } from "react";
import { Block } from "./block.tsx";
import styles from "./computer.module.css";
import type { ComputerState } from "./contract.ts";
import { computerOf, useHub, useHubAction } from "./hub-context.tsx";
import type { Bot } from "./model.ts";
import { settingsOf } from "./model.ts";
import { Corners } from "./page-parts.tsx";
import { Screen } from "./screen.tsx";

const STATES: Readonly<Record<ComputerState["state"], string>> = {
	none: "Not made yet",
	installing: "Getting the engine",
	creating: "Building it",
	asleep: "Asleep",
	queued: "Waiting for another computer to sleep",
	starting: "Waking up",
	awake: "On",
	held: "You have it",
	failed: "Something went wrong",
};

export function ComputerPanel({ bot }: { readonly bot: Bot }) {
	const hub = useHub();
	const { action, call } = useHubAction();
	const { ok, why } = hub.data.computerSupport;
	const { state, detail, asks } = computerOf(hub, bot.id);
	const [round, setRound] = useState(0);
	const [large, setLarge] = useState(false);
	const up = state === "awake" || state === "held";
	const busy = state === "installing" || state === "creating" || state === "starting" || state === "queued";
	const { overlap } = action;
	const address = useCallback(async () => {
		const opened = await overlap((ctx) => call.openScreen({ bot: bot.id }, ctx));
		return opened.kind === "done" ? opened.value.path : undefined;
	}, [overlap, call, bot.id]);
	if (!ok)
		return (
			<div className={styles.panel}>
				<div className={styles.off}>
					<p>{why}</p>
				</div>
			</div>
		);
	const run = (work: "wake" | "sleep" | "take" | "give") => () =>
		void overlap(async (ctx) => {
			if (work === "wake") await call.wakeComputer({ bot: bot.id }, ctx);
			if (work === "sleep") await call.sleepComputer({ bot: bot.id }, ctx);
			if (work === "take") await call.takeOver({ bot: bot.id }, ctx);
			if (work === "give") await call.handBack({ bot: bot.id }, ctx);
		});
	return (
		<div className={styles.panel} data-large={large && up ? "" : undefined}>
			<div className={styles.frame} data-held={state === "held" ? "" : undefined}>
				<Corners />
				{up ? (
					<Screen
						address={address}
						key={round}
						onLost={() => setRound((before) => before + 1)}
						writes={state === "held"}
					/>
				) : (
					<div className={styles.off} data-busy={busy ? "" : undefined}>
						<Block cell={14} mood={busy ? "working" : "asleep"} piece={bot.piece} tint={bot.tint} />
						<p>{STATES[state]}</p>
						{detail === "" ? null : <small>{detail}</small>}
						{state === "none" ? (
							<small>
								Its own Linux desktop, sealed off from yours. The first time takes about a minute and 1.5 GB of
								disk.
							</small>
						) : null}
					</div>
				)}
			</div>
			{asks === "" || state === "held" ? null : (
				<p className={styles.asks}>
					{bot.name} asks you to take over: {asks}
				</p>
			)}
			<div className={styles.acts}>
				{state === "awake" ? (
					<>
						<Button hierarchy="secondary" onClick={run("take")} pending={action.pending}>
							Take over
						</Button>
						<Button hierarchy="tertiary" onClick={run("sleep")}>
							Put to sleep
						</Button>
					</>
				) : null}
				{state === "held" ? (
					<Button hierarchy="primary" onClick={run("give")} pending={action.pending}>
						Hand back
					</Button>
				) : null}
				{state === "asleep" || state === "none" || state === "failed" ? (
					<Button
						hierarchy={state === "none" ? "primary" : "secondary"}
						onClick={run("wake")}
						pending={action.pending}
					>
						{state === "none" ? "Make it now" : state === "failed" ? "Try again" : "Wake"}
					</Button>
				) : null}
				{up ? (
					<Button className={styles.size} hierarchy="tertiary" onClick={() => setLarge((before) => !before)}>
						{large ? "Smaller" : "Larger"}
					</Button>
				) : null}
			</div>
			<ErrorLine text={action.error} />
			<dl className={styles.facts}>
				<dt>In control</dt>
				<dd>{state === "held" ? "You" : bot.name}</dd>
				<dt>Sleeps after</dt>
				<dd>{settingsOf(bot.own, hub.data.settings).sleepAfter} min idle</dd>
			</dl>
			{state === "held" ? (
				<p className={styles.note}>{bot.name} is stopped and can’t see the screen until you hand it back.</p>
			) : null}
		</div>
	);
}
