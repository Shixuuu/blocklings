// Dictation on the page: in Pi's Android app a button in each bot's chat that starts it, and the way to its settings,
// which are the app's own screen. The recording, the words and the sending are all the app's (`contract.ts`).

import { Button, IconButton, Stack } from "@earendil-works/elanor-react";
import { sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { RowHeading, RowNote, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useContext, useEffect, useRef, useState } from "react";
import { HubContext } from "../hub-context.tsx";
import { Panel } from "../page-parts.tsx";
import { phoneHere } from "../phone/app.ts";
import { Row } from "../setting-rows.tsx";
import { Talk } from "./contract.ts";

const NO_READ = [] as const;

/** Whether the app this page is in can dictate; not known at first, and never in a browser or an older app. */
function useCanDictate(): boolean {
	const [can, setCan] = useState(false);
	useEffect(() => {
		let gone = false;
		void phoneHere()
			?.ask("state", {})
			.then(({ talk }) => gone || setCan(talk !== undefined));
		return () => {
			gone = true;
		};
	}, []);
	return can;
}

/** Gives the app its key for dictation where it has none, once a visit. */
export function TalkHold() {
	const can = useCanDictate();
	const hold = useHeld(Talk, can ? {} : undefined, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const done = useRef(false);
	useEffect(() => {
		const app = phoneHere();
		if (app === undefined || held === undefined || done.current) return;
		done.current = true;
		void overlap(async (ctx) => {
			const { talk } = await app.ask("state", {});
			if (talk?.key !== "") return;
			const { key } = await held.plain.pair({ was: "" }, ctx);
			await app.ask("talkKeep", { key });
		});
	}, [held, overlap]);
	return null;
}

export function DictateButton({ bot }: { readonly bot: string }) {
	if (!useCanDictate()) return null;
	return (
		<IconButton
			aria-label="Dictate"
			density="default"
			hierarchy="tertiary"
			onClick={() => void phoneHere()?.ask("talk", { bot })}
			title="Dictate"
		>
			<MicIcon />
		</IconButton>
	);
}

/** The same beside Send, in the composer of a bot's main chat: what is dictated goes there. */
export function ComposerMic({ where }: ComposerButtonProps) {
	const bot = useContext(HubContext)?.data.bots.rows.find(
		(one) => sessionOf(one.session as WorkspaceId) === where.session,
	);
	return bot === undefined ? null : <DictateButton bot={bot.id} />;
}

export function DictationPanel() {
	if (!useCanDictate()) return null;
	return (
		<Panel title="This phone">
			<Row label="Dictation" line="Which bot it goes to, how it looks, the speech model and the power button.">
				<Button hierarchy="secondary" onClick={() => void phoneHere()?.ask("talkSettings", {})}>
					Open
				</Button>
			</Row>
		</Panel>
	);
}

/** The same in a person's own settings under Phone, in the look of the rows there. */
export function DictationSection() {
	if (!useCanDictate()) return null;
	return (
		<Stack align="stretch" gap="small">
			<RowHeading>Dictation</RowHeading>
			<RowNote>Which bot it goes to, how it looks, the speech model and the power button.</RowNote>
			<div>
				<Button hierarchy="secondary" onClick={() => void phoneHere()?.ask("talkSettings", {})}>
					Dictation settings
				</Button>
			</div>
		</Stack>
	);
}

/** A plain grey microphone in the blocks' own squares. */
function MicIcon() {
	return (
		// The room around it keeps it as large as Send's arrow, which fills the same part of its own box.
		<svg
			aria-hidden="true"
			fill="var(--semantic-color-text-secondary)"
			shapeRendering="crispEdges"
			viewBox="-2.5 -2 12 12"
		>
			<path d="M2 0h3v4H2zM0 2h1v2h1v1h3V4h1V2h1v2H6v1H5v1H2V5H1V4H0zM3 6h1v1H3zM2 7h3v1H2z" />
		</svg>
	);
}
