// What a bot saves to its memory, as a moment in its chat (moments.tsx), in place of a step among its others. A press
// shows the whole claim or file as it was saved.

import { imageLinks, Markdown } from "@earendil-works/elanor-markdown/react";
import { ErrorLine } from "@earendil-works/pi-roam/v1/web";
import type { CardCall, ItemCall, Label, ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { useContext, useEffect, useState } from "react";
import { HubContext, useHubAction } from "./hub-context.tsx";
import { messages } from "./messages.ts";
import type { Bot } from "./model.ts";
import styles from "./moments.module.css";
import { Moment } from "./moments.tsx";
import { savedBy } from "./saved.ts";

const line = (word: "saved" | "saving" | "notSaved"): Label => ({ kind: "file", verb: messages.message(word) });
const FAILED: readonly CardCall["status"][] = ["error", "interrupted", "cancelled"];

export const MEMORY_CARD: ToolCard = {
	describe: ({ status }) => line(FAILED.includes(status) ? "notSaved" : "saved"),
	running: () => line("saving"),
	standalone: true,
	item: SavedMoment,
};

function SavedMoment({ call }: { readonly call: ItemCall }) {
	const bot = useBotOf(call.session);
	const saved = savedBy(call);
	return (
		<Moment about={saved.kind === "claim" ? saved.text : saved.path} bot={bot} kind="memory" words="Saved to memory">
			{saved.kind === "claim" ? (
				<>
					<Markdown breaks components={imageLinks} text={saved.text} />
					{saved.cut ? <p className={styles.note}>This chat kept only the start of it.</p> : null}
					{saved.source === "" ? null : <p className={styles.note}>Source: {saved.source}</p>}
				</>
			) : (
				<>
					<p className={styles.note}>
						<code>{saved.path}</code>
					</p>
					{saved.text !== undefined ? (
						<FileText path={saved.path} text={saved.text} />
					) : bot === undefined ? (
						<p className={styles.note}>This chat didn’t keep its text.</p>
					) : (
						<FileNow bot={bot} path={saved.path} />
					)}
				</>
			)}
		</Moment>
	);
}

/** The bot whose chat `session` is; none outside the Bots app, which alone knows them. */
function useBotOf(session: string): Bot | undefined {
	const data = useContext(HubContext)?.data;
	const side = data?.sides.rows.find((one) => one.session === session);
	return data?.bots.rows.find((bot) => bot.id === side?.bot || bot.session === session || bot.background === session);
}

function FileText({ path, text }: { readonly path: string; readonly text: string }) {
	return path.endsWith(".json") ? (
		<pre className={styles.data}>{text}</pre>
	) : (
		<Markdown components={imageLinks} text={text.replace(/^---\n[\s\S]*?\n---\n/, "")} />
	);
}

/** The file as it is by now: a script wrote it, and the chat kept only the start of what it wrote. */
function FileNow({ bot, path }: { readonly bot: Bot; readonly path: string }) {
	const { action, call } = useHubAction();
	const { overlap } = action;
	const [text, setText] = useState<string>();
	useEffect(() => {
		let gone = false;
		void overlap((ctx) => call.readMemory({ bot: bot.id, path }, ctx)).then((read) => {
			if (!gone && read.kind === "done") setText(read.value);
		});
		return () => {
			gone = true;
		};
	}, [overlap, call, bot.id, path]);
	if (text === undefined) return <ErrorLine text={action.error} />;
	return (
		<>
			<p className={styles.note}>As the file is now.</p>
			<FileText path={path} text={text} />
		</>
	);
}
