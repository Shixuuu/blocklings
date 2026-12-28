// Making a bot: its piece, its colour, its name and a line of purpose. The rest it asks about itself in its first chat.

import { Button, Input, TextArea } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ErrorLine, navigate } from "@earendil-works/pi-roam/v1/web";
import { firstOffered, ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { type CSSProperties, type FormEvent, useState } from "react";
import { Block } from "./block.tsx";
import { SHAPES } from "./block-shapes.ts";
import { useHub, useHubAction } from "./hub-context.tsx";
import { PIECES, type Piece, TINTS, type Tint } from "./model.ts";
import styles from "./new-bot.module.css";
import { Corners, FormEnd, Labelled, Page } from "./page-parts.tsx";
import { useSpotHref } from "./route.ts";

const IDEAS: readonly { readonly name: string; readonly purpose: string }[] = [
	{ name: "Scout", purpose: "Finds things out for me and keeps an eye on topics I care about." },
	{ name: "Dex", purpose: "Runs my days: calendar, to-dos and the small admin I put off." },
	{ name: "Penny", purpose: "Looks after bills, receipts and renewals, and warns me early." },
	{ name: "Quill", purpose: "Writes and edits with me, in my voice." },
];

/** The stage is eight cells square. A piece stands in its middle, and the grid moves half a cell for an odd side. */
const STAGE_CELL = 32;
function standing(piece: Piece): CSSProperties {
	const { columns, rows } = SHAPES[piece];
	return {
		insetInlineStart: ((8 - columns) / 2) * STAGE_CELL,
		insetBlockStart: ((8 - rows) / 2) * STAGE_CELL,
	};
}
function gridUnder(piece: Piece): CSSProperties {
	const { columns, rows } = SHAPES[piece];
	const from = (side: number) => ((side % 2) * STAGE_CELL) / 2 - 1;
	return { backgroundPosition: `${from(columns)}px ${from(rows)}px` };
}

export function NewBot() {
	const hub = useHub();
	const { action, call } = useHubAction();
	const href = useSpotHref();
	const home = hub.data.home as WorkspaceId;
	const offered = useSessionModels(hub.data.home === "" ? undefined : home, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const nearest = useNearestDefaults(home);
	const [picked, setPicked] = useState<ModelChoice>();
	// What it thinks with unless the person picks: every bot's model, else Pi's own, else the first there is.
	const first = firstOffered(models);
	const usual =
		hub.data.settings.defaults.model ?? (nearest.kind === "ready" ? (nearest.defaults?.model ?? first) : null);
	const count = hub.data.bots.rows.length;
	const [piece, setPiece] = useState<Piece>(PIECES[(count + 2) % PIECES.length]!);
	const [tint, setTint] = useState<Tint>(TINTS[(count + 2) % TINTS.length]!);
	const [name, setName] = useState("");
	const [purpose, setPurpose] = useState("");
	const make = async (event: FormEvent) => {
		event.preventDefault();
		const own = picked === undefined ? {} : { model: picked };
		const made = await action.run(async (ctx) => {
			const bot = await call.makeBot(
				{ name: name.trim(), piece, tint, purpose: purpose.trim(), own, model: first },
				ctx,
			);
			// The bot stands whether or not it says hello; without a hello the person writes first.
			await call
				.greet({ id: bot.id }, ctx)
				.catch((error: unknown) => console.warn("blocklings: no greeting:", error));
			return bot;
		});
		if (made.kind === "done") navigate(href({ kind: "bot", bot: made.value.id, tab: "chat" }));
	};
	return (
		<Page line="Its shape stays for life. Everything else can change." title="New bot">
			<form className={styles.form} onSubmit={(event) => void make(event)}>
				<div className={styles.stage} data-tint={tint} style={gridUnder(piece)}>
					<Corners />
					<span className={styles.drop} key={piece} style={standing(piece)}>
						<Block cell={STAGE_CELL} piece={piece} tint={tint} />
					</span>
				</div>
				<div className={styles.fields}>
					<fieldset className={styles.pieces}>
						<legend>Shape</legend>
						{PIECES.map((one) => (
							<label key={one}>
								<input checked={one === piece} name="piece" onChange={() => setPiece(one)} type="radio" />
								<Block cell={SHAPES[one].columns === 4 ? 8 : 10} piece={one} still tint={tint} />
								<span className={styles.hidden}>{one}</span>
							</label>
						))}
					</fieldset>
					<fieldset className={styles.tints}>
						<legend>Colour</legend>
						{TINTS.map((one) => (
							<label data-tint={one} key={one}>
								<input checked={one === tint} name="tint" onChange={() => setTint(one)} type="radio" />
								<i />
								<span className={styles.hidden}>{one}</span>
							</label>
						))}
					</fieldset>
					<Labelled label="Name">
						<Input
							autoFocus
							maxLength={40}
							onValueChange={(value) => setName(value)}
							placeholder="Scout"
							value={name}
						/>
					</Labelled>
					<Labelled label="What is it for?" line="A line is enough. It asks the rest in your first chat.">
						<TextArea maxLength={2000} onValueChange={(value) => setPurpose(value)} rows={3} value={purpose} />
					</Labelled>
					{name === "" && purpose === "" ? (
						<div className={styles.ideas}>
							{IDEAS.map((idea) => (
								<button
									key={idea.name}
									onClick={() => {
										setName(idea.name);
										setPurpose(idea.purpose);
									}}
									type="button"
								>
									<b>{idea.name}</b>
									{idea.purpose}
								</button>
							))}
						</div>
					) : null}
					<div className={styles.thinks}>
						<b>Thinks with</b>
						<ModelPicker
							addProvidersAt={home}
							models={models}
							onChange={(model) => setPicked(model)}
							value={picked ?? usual}
						/>
						<p>
							{picked === undefined
								? "The model all your bots use, and how hard it thinks. Pick another for this one alone."
								: "For this bot alone. You can change it later, also in the middle of a chat."}
						</p>
						{picked === undefined ? null : (
							<Button density="compact" hierarchy="tertiary" onClick={() => setPicked(undefined)}>
								Use everyone’s
							</Button>
						)}
					</div>
					<ErrorLine text={action.error} />
					<FormEnd act="Make bot" disabled={name.trim() === ""} pending={action.pending} />
				</div>
			</form>
		</Page>
	);
}
