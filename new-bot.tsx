// Making a bot: its piece, its colour, its name and a line of purpose. The rest it asks about itself in its first chat.

import { Input, TextArea } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, navigate } from "@earendil-works/pi-roam/v1/web";
import { firstOffered, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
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

/** The stage is eight cells square; a piece stands on its grid, as near the middle as whole cells allow. */
const STAGE_CELL = 32;
function standing(piece: Piece): CSSProperties {
	const { columns, rows } = SHAPES[piece];
	return {
		insetInlineStart: Math.floor((8 - columns) / 2) * STAGE_CELL,
		insetBlockStart: Math.ceil((8 - rows) / 2) * STAGE_CELL,
	};
}

export function NewBot() {
	const hub = useHub();
	const { action, call } = useHubAction();
	const href = useSpotHref();
	const offered = useSessionModels(hub.data.home === "" ? undefined : (hub.data.home as WorkspaceId), "new");
	const count = hub.data.bots.rows.length;
	const [piece, setPiece] = useState<Piece>(PIECES[(count + 2) % PIECES.length]!);
	const [tint, setTint] = useState<Tint>(TINTS[(count + 2) % TINTS.length]!);
	const [name, setName] = useState("");
	const [purpose, setPurpose] = useState("");
	const make = async (event: FormEvent) => {
		event.preventDefault();
		const model = offered.kind === "ready" ? firstOffered(offered.rows) : null;
		const made = await action.run(async (ctx) => {
			const bot = await call.makeBot({ name: name.trim(), piece, tint, purpose: purpose.trim(), model }, ctx);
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
				<div className={styles.stage} data-tint={tint}>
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
					<ErrorLine text={action.error} />
					<FormEnd act="Make bot" disabled={name.trim() === ""} pending={action.pending} />
				</div>
			</form>
		</Page>
	);
}
