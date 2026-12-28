// A bot's computer beside its chat: its screen while it is on, and who has it. Taking over stops the bot until the
// computer is handed back, also when this page closes. Where fingers do the work, the screen gets the whole of the phone,
// with a trackpad and a keyboard under it.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { ErrorLine, KeyboardArrowDownIcon } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Block } from "./block.tsx";
import styles from "./computer.module.css";
import type { ComputerState } from "./contract.ts";
import { useLay } from "./fold/here.ts";
import { computerOf, useHub, useHubAction } from "./hub-context.tsx";
import type { Bot } from "./model.ts";
import { settingsOf } from "./model.ts";
import { Corners } from "./page-parts.tsx";
import type { ScreenLink } from "./rfb.ts";
import { Screen } from "./screen.tsx";
import { TouchControls } from "./touch-controls.tsx";
import { useAboveKeyboard, useTouch } from "./use-touch.ts";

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
	const [link, setLink] = useState<ScreenLink>();
	const [typing, setTyping] = useState(false);
	const touch = useTouch();
	const panel = useRef<HTMLDivElement>(null);
	const field = useRef<HTMLTextAreaElement>(null);
	const up = state === "awake" || state === "held";
	const held = state === "held";
	/** Over the whole phone, worked with fingers. */
	const full = touch && large && up;
	const putAway = useCallback(() => field.current?.blur(), []);
	// Above all of the page, Pi's title bar too, and still the same screen: it needn't connect anew.
	useLayoutEffect(() => {
		if (full) panel.current?.showPopover?.();
	}, [full]);
	useAboveKeyboard(panel, full, putAway);
	const lay = useLay();
	const busy = state === "installing" || state === "creating" || state === "starting" || state === "queued";
	const { overlap } = action;
	const open = useCallback(async () => {
		const opened = await overlap((ctx) => call.openScreen({ bot: bot.id }, ctx));
		return opened.kind === "done" ? opened.value : undefined;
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
			if (work === "take") {
				await call.takeOver({ bot: bot.id }, ctx);
				if (touch) setLarge(true);
			}
			if (work === "give") {
				await call.handBack({ bot: bot.id }, ctx);
				if (touch) setLarge(false);
			}
		});
	const take = (
		<Button hierarchy="secondary" onClick={run("take")} pending={action.pending}>
			Take over
		</Button>
	);
	const give = (
		<Button hierarchy="primary" onClick={run("give")} pending={action.pending}>
			Hand back
		</Button>
	);
	return (
		<div
			className={styles.panel}
			data-full={full ? "" : undefined}
			data-lay={full ? lay : undefined}
			data-large={large && up && !touch ? "" : undefined}
			data-typing={full && typing ? "" : undefined}
			popover={full ? "manual" : undefined}
			ref={panel}
		>
			{full ? (
				<header className={styles.bar}>
					<IconButton
						aria-label="Back to the chat"
						density="default"
						hierarchy="tertiary"
						onClick={() => setLarge(false)}
					>
						<KeyboardArrowDownIcon />
					</IconButton>
					<div>
						<h2>{bot.name}’s computer</h2>
						<p>{held ? `You have it, ${bot.name} waits` : `${bot.name} has it, you watch`}</p>
					</div>
					{held ? give : take}
				</header>
			) : null}
			<div className={styles.frame} data-held={held ? "" : undefined}>
				<Corners />
				{up ? (
					<Screen
						key={round}
						onLink={setLink}
						open={open}
						onLost={() => setRound((before) => before + 1)}
						reads={typing}
						writes={held}
						zooms={full}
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
			{full && held ? <TouchControls field={field} link={link} onTyping={setTyping} typing={typing} /> : null}
			{asks === "" || held ? null : (
				<p className={styles.asks}>
					{bot.name} asks you to take over: {asks}
				</p>
			)}
			<div className={styles.acts}>
				{state === "awake" ? (
					<>
						{take}
						<Button hierarchy="tertiary" onClick={run("sleep")}>
							Put to sleep
						</Button>
					</>
				) : null}
				{held ? give : null}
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
						{touch ? (held ? "Trackpad and keyboard" : "Full screen") : large ? "Smaller" : "Larger"}
					</Button>
				) : null}
			</div>
			<ErrorLine text={action.error} />
			<dl className={styles.facts}>
				<dt>In control</dt>
				<dd>{held ? "You" : bot.name}</dd>
				<dt>Sleeps after</dt>
				<dd>{settingsOf(bot.own, hub.data.settings).sleepAfter} min idle</dd>
			</dl>
			{held ? (
				<p className={styles.note}>{bot.name} is stopped and can’t see the screen until you hand it back.</p>
			) : null}
		</div>
	);
}
