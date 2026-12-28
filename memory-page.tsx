// A bot's memory folder, as it is on disk: its files by the layer they belong to, read and edited in place.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, IconButton, TextArea } from "@earendil-works/elanor-react";
import { ArrowBackIcon, ConfirmSheet, ErrorLine, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useRef, useState } from "react";
import { Falling } from "./block.tsx";
import { useHubAction } from "./hub-context.tsx";
import styles from "./memory.module.css";
import type { Bot } from "./model.ts";
import { Corners } from "./page-parts.tsx";

/** What tells a bot how a folder is kept, not what it knows. */
const GUIDE = /(^|\/)(CONTEXT|_index)\.md$/;

type File = { readonly path: string; readonly title: string };

/** The files read at the start of every context, in reading order. */
const STANDING = ["AGENTS.md", "soul.md", "_shared/user.md", "memory.md"];
const NAMES: Readonly<Record<string, string>> = {
	"AGENTS.md": "How its memory works",
	"soul.md": "Who it is",
	"_shared/user.md": "About you, shared by all bots",
	"memory.md": "What it keeps in mind",
};
const LAYERS: readonly { readonly folder: string; readonly name: string }[] = [
	{ folder: "library/", name: "What it knows" },
	{ folder: "02_distil/", name: "Filed days" },
	{ folder: "01_capture/", name: "Notes by day" },
];

export function MemoryPage({ bot }: { readonly bot: Bot }) {
	const { action, call } = useHubAction();
	const [files, setFiles] = useState<readonly File[]>();
	const [open, setOpen] = useState("memory.md");
	const [text, setText] = useState<string>();
	const [draft, setDraft] = useState<string>();
	/** Another file picked, or the list (`""`), while this one has edits not saved. */
	const [leaving, setLeaving] = useState<string>();
	/** On a phone: a file is open, in place of the list. */
	const [reading, setReading] = useState(false);
	const narrow = useNarrowViewport();
	const article = useRef<HTMLElement>(null);
	const { overlap } = action;
	const list = useCallback(async () => {
		const read = await overlap((ctx) => call.memoryFiles({ bot: bot.id }, ctx));
		if (read.kind === "done") setFiles(read.value);
	}, [overlap, call, bot.id]);
	useEffect(() => void list(), [list]);
	useEffect(() => {
		let shown = true;
		setText(undefined);
		setDraft(undefined);
		void overlap((ctx) => call.readMemory({ bot: bot.id, path: open }, ctx)).then((read) => {
			if (shown && read.kind === "done") setText(read.value);
		});
		return () => {
			shown = false;
		};
	}, [overlap, call, bot.id, open]);
	const save = async () => {
		if (draft === undefined) return;
		const saved = await action.run((ctx) => call.writeMemory({ bot: bot.id, path: open, text: draft }, ctx));
		if (saved.kind !== "done") return;
		setText(draft);
		setDraft(undefined);
		void list();
	};
	const show = (path: string) => {
		setReading(path !== "");
		if (path === "") return setDraft(undefined);
		setOpen(path);
		if (narrow) return;
		// In a narrow window the file is below the list.
		const shown = article.current;
		if (shown !== null && shown.getBoundingClientRect().top > window.innerHeight / 2)
			shown.scrollIntoView({ block: "start", behavior: "smooth" });
	};
	const pick = (path: string) => (draft === undefined || draft === text ? show(path) : setLeaving(path));
	if (files === undefined) return action.error === undefined ? <Falling /> : <ErrorLine text={action.error} />;
	return (
		<div className={styles.memory} data-reading={reading ? "" : undefined}>
			<nav aria-label="Memory files" className={styles.files}>
				<Group
					files={STANDING.map((path) => ({ path, title: NAMES[path]! }))}
					name="Always read"
					onOpen={pick}
					open={open}
				/>
				{groups(files).map(({ name, files: inside }) => (
					<Group files={inside} key={name} name={name} onOpen={pick} open={open} />
				))}
			</nav>
			<article className={styles.file} ref={article}>
				<Corners />
				<header>
					{narrow ? (
						<IconButton aria-label="All files" hierarchy="tertiary" onClick={() => pick("")}>
							<ArrowBackIcon />
						</IconButton>
					) : null}
					<code>{open}</code>
					{text === undefined ? null : draft === undefined ? (
						<Button density="compact" hierarchy="tertiary" onClick={() => setDraft(text)}>
							Edit
						</Button>
					) : (
						<span>
							<Button density="compact" hierarchy="tertiary" onClick={() => setDraft(undefined)}>
								Cancel
							</Button>
							<Button density="compact" onClick={() => void save()} pending={action.pending}>
								Save
							</Button>
						</span>
					)}
				</header>
				<ErrorLine text={action.error} />
				{text === undefined ? null : draft === undefined ? (
					<div className={styles.text}>
						<Markdown text={text.replace(/^---\n[\s\S]*?\n---\n/, "")} />
					</div>
				) : (
					<TextArea
						aria-label={open}
						className={styles.editor ?? ""}
						monospace
						onValueChange={(value) => setDraft(value)}
						value={draft}
					/>
				)}
			</article>
			{leaving === undefined ? null : (
				<ConfirmSheet
					act="Throw away"
					onClose={() => setLeaving(undefined)}
					onConfirm={async () => show(leaving)}
					text={`What you changed in ${open} isn't saved.`}
					title="Throw away your changes?"
				/>
			)}
		</div>
	);
}

/** The files below the standing ones, by layer; what fits none under Everything else. */
function groups(files: readonly File[]): readonly { readonly name: string; readonly files: readonly File[] }[] {
	const deeper = files.filter((file) => !STANDING.includes(file.path));
	const guides = deeper.filter((file) => GUIDE.test(file.path));
	const notes = deeper.filter((file) => !GUIDE.test(file.path));
	const layered = LAYERS.map(({ folder, name }) => ({
		name,
		files: notes.filter((file) => file.path.startsWith(folder)).toReversed(),
	}));
	const rest = notes.filter((file) => !LAYERS.some(({ folder }) => file.path.startsWith(folder)));
	return [
		...layered,
		{ name: "Goals and the rest", files: rest },
		{ name: "How each folder works", files: guides },
	].filter((group) => group.files.length > 0);
}

function Group({
	name,
	files,
	open,
	onOpen,
}: {
	readonly name: string;
	readonly files: readonly File[];
	readonly open: string;
	readonly onOpen: (path: string) => void;
}) {
	return (
		<section>
			<h2>{name}</h2>
			<ul>
				{files.map((file) => (
					<li key={file.path}>
						<button aria-pressed={file.path === open} onClick={() => onOpen(file.path)} type="button">
							{file.title}
							<small>{file.path}</small>
						</button>
					</li>
				))}
			</ul>
		</section>
	);
}
