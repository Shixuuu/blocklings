// What a press on a row of the board opens: a task or a goal with every field to change, and what was done so far.

import { Button, ButtonLink, Input, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, SheetFrame } from "@earendil-works/pi-roam/v1/web";
import { type FormEvent, useState } from "react";
import { botsOf, isChief, useHub } from "../hub-context.tsx";
import type { Bot } from "../model.ts";
import { FormEnd, Labelled, Pick } from "../page-parts.tsx";
import parts from "../parts.module.css";
import { quoteOfTask, replyIn } from "../reply.ts";
import { useSpotHref } from "../route.ts";
import { momentWords } from "../words.ts";
import styles from "./board.module.css";
import type { Driver } from "./drivers.ts";
import { Drivers } from "./drivers-list.tsx";
import { useBoardHere } from "./hold.ts";
import {
	GOAL_ICONS,
	type Goal,
	type GoalIcon,
	type GoalKind,
	isOpen,
	logWords,
	movedWords,
	type Task,
} from "./model.ts";
import { Thing } from "./stage.tsx";

export function TaskSheet({
	task,
	bot,
	drivers,
	onClose,
	onDone,
}: {
	readonly task: Task;
	readonly bot: Bot;
	readonly drivers: readonly Driver[];
	readonly onClose: () => void;
	readonly onDone: () => void;
}) {
	const hub = useHub();
	const href = useSpotHref();
	const { action, change, held } = useBoardHere();
	const [title, setTitle] = useState(task.title);
	const [note, setNote] = useState(task.note);
	const [who, setWho] = useState(task.bot);
	const [answer, setAnswer] = useState("");
	const open = isOpen(task);
	const goal = held?.data.goals.rows.find(({ id }) => id === task.goal);
	const same = title.trim() === task.title && note === task.note && who === task.bot;
	const save = async () => {
		if (same || title.trim() === "") return true;
		const set = { id: task.id, title: title.trim(), note, ...(who === task.bot ? {} : { bot: who }) };
		return change("Changed.", (plain, ctx) => plain.editTask(set, ctx));
	};
	/** What was typed is kept before anything else is done with it. */
	const act = async (say: string, work: Parameters<typeof change>[1], stays = false) => {
		if ((await save()) && (await change(say, work)) && !stays) onClose();
	};
	const move = (active: boolean) =>
		void act(movedWords(task), (plain, ctx) => plain.moveTask({ id: task.id, active }, ctx), true);
	const reply = (event: FormEvent) => {
		event.preventDefault();
		const text = answer.trim();
		if (text !== "") void act(`Sent to ${bot.name}.`, (plain, ctx) => plain.answerTask({ id: task.id, text }, ctx));
	};
	return (
		<SheetFrame onClose={onClose} title={bot.name}>
			<div className={parts.form}>
				{task.state !== "waiting" ? null : (
					<form className={styles.asks} onSubmit={reply}>
						<p>
							<em className={styles.need}>Needs you</em> {task.did}
						</p>
						<TextArea
							aria-label="Your answer"
							maxLength={4000}
							onValueChange={(value) => setAnswer(value)}
							placeholder="Your answer"
							rows={2}
							value={answer}
						/>
						<div className={styles.ways}>
							<Button hierarchy="tertiary" onClick={() => move(true)}>
								Go on without me
							</Button>
							<Button disabled={answer.trim() === ""} hierarchy="primary" pending={action.pending} type="submit">
								Send
							</Button>
						</div>
					</form>
				)}
				<form
					className={parts.form}
					onSubmit={async (event) => {
						event.preventDefault();
						if (await save()) onClose();
					}}
				>
					<Labelled label="Task">
						<Input disabled={!open} maxLength={120} onValueChange={setTitle} value={title} />
					</Labelled>
					{task.ask === "" ? null : <p className={parts.note}>You asked: “{task.ask}”</p>}
					{goal === undefined ? null : <p className={parts.note}>For your goal: {goal.title}</p>}
					{!open ? null : (
						<div className={parts.field}>
							<fieldset className={styles.two}>
								<legend className={parts.hidden}>Where it stands</legend>
								{[true, false].map((active) => (
									<button
										aria-pressed={task.active === active}
										key={String(active)}
										onClick={() => {
											if (task.active !== active) move(active);
										}}
										type="button"
									>
										{active ? "Active" : "Inactive"}
									</button>
								))}
							</fieldset>
							<p className={parts.note}>
								{task.active
									? `${bot.name} is on it. A bot has one active task at a time.`
									: task.held === true
										? "Put down by you. It waits until you make it active."
										: `${bot.name} gets to it when it is done with its active one.`}
							</p>
						</div>
					)}
					{drivers.length === 0 ? null : (
						<div className={parts.field}>
							<span>What keeps it going</span>
							<Drivers drivers={drivers} />
						</div>
					)}
					<div className={parts.field}>
						<span>What was done</span>
						<ol className={styles.steps}>
							{[...task.steps].reverse().map(({ at, text, you }) => (
								<li key={`${at}${text}`}>
									<time dateTime={new Date(at).toISOString()}>{momentWords(at)}</time>{" "}
									{you ? `You: ${text}` : text}
								</li>
							))}
							<li>
								<time dateTime={new Date(task.createdAt).toISOString()}>{momentWords(task.createdAt)}</time>{" "}
								Started.
							</li>
						</ol>
					</div>
					{!open ? null : (
						<div className={parts.field}>
							<span>Who does it</span>
							<Pick
								label="Who does it"
								onPick={setWho}
								options={botsOf(hub).map(({ id, name }) => ({ value: id, label: name }))}
								value={who}
							/>
						</div>
					)}
					{task.note === "" ? null : (
						<details className={styles.note}>
							<summary>{bot.name}’s own notes</summary>
							<p className={parts.note}>
								It writes these for itself, to know where it was when it goes on. Nothing for you to fill in.
							</p>
							{open ? (
								<TextArea
									aria-label={`${bot.name}’s own notes`}
									maxLength={4000}
									onValueChange={(value) => setNote(value)}
									rows={4}
									value={note}
								/>
							) : (
								<p>{task.note}</p>
							)}
						</details>
					)}
					<ErrorLine text={action.error} />
					<div className={styles.ways}>
						<ButtonLink
							hierarchy="tertiary"
							href={href({ kind: "bot", bot: bot.id, tab: "chat" })}
							onClick={() => replyIn(bot.id, quoteOfTask(task))}
						>
							Open chat
						</ButtonLink>
						{open ? (
							<>
								<Button
									hierarchy="tertiary"
									onClick={() =>
										void act("Archived.", (plain, ctx) => plain.endTask({ id: task.id, done: false }, ctx))
									}
								>
									Archive
								</Button>
								<Button hierarchy="secondary" onClick={async () => void ((await save()) && onDone())}>
									Done
								</Button>
							</>
						) : (
							<Button
								hierarchy="secondary"
								onClick={() => void act("Open again.", (plain, ctx) => plain.reopenTask({ id: task.id }, ctx))}
							>
								Reopen
							</Button>
						)}
					</div>
					{open && !same ? (
						<FormEnd act="Save" disabled={title.trim() === ""} onCancel={onClose} pending={action.pending} />
					) : null}
				</form>
			</div>
		</SheetFrame>
	);
}

const KINDS: readonly { readonly value: GoalKind; readonly label: string }[] = [
	{ value: "habit", label: "So many times a week" },
	{ value: "amount", label: "A number to reach" },
	{ value: "open", label: "Just notes" },
];
const ICON_NAMES: Readonly<Record<GoalIcon, string>> = {
	heart: "Heart",
	carrot: "Carrot",
	coin: "Coin",
	star: "Star",
};
const numberOf = (text: string) => (text.trim() === "" ? Number.NaN : Number(text.replaceAll(",", "")));

/** A goal's fields; without `goal` a new one. */
export function GoalSheet({ goal, onClose }: { readonly goal?: Goal; readonly onClose: () => void }) {
	const hub = useHub();
	const chief = botsOf(hub).find(({ id }) => isChief(hub, id));
	const { action, change, held } = useBoardHere();
	const [title, setTitle] = useState(goal?.title ?? "");
	const [why, setWhy] = useState(goal?.why ?? "");
	const [icon, setIcon] = useState<GoalIcon>(goal?.icon ?? "heart");
	const [kind, setKind] = useState<GoalKind>(goal?.kind ?? "habit");
	const [target, setTarget] = useState(goal === undefined || goal.target === 0 ? "" : String(goal.target));
	const [now, setNow] = useState(String(goal?.now ?? 0));
	const [unit, setUnit] = useState(goal?.unit ?? "");
	const [by, setBy] = useState(goal?.by ?? "");
	const [bot, setBot] = useState(goal?.bot ?? "");
	const numbers = kind === "open" || (numberOf(target) > 0 && (kind === "habit" || Number.isFinite(numberOf(now))));
	const save = async (event: FormEvent) => {
		event.preventDefault();
		const set = {
			...(goal === undefined ? {} : { id: goal.id }),
			...{ title: title.trim(), why: why.trim(), icon, kind, unit: kind === "open" ? "" : unit.trim(), by, bot },
			target: kind === "open" ? 0 : numberOf(target),
			...(kind === "amount" ? { now: numberOf(now) } : {}),
		};
		if (await change(goal === undefined ? "Added." : "Changed.", (plain, ctx) => plain.setGoal(set, ctx))) onClose();
	};
	const drop = async (id: string) => {
		if (held === undefined) return;
		const gone = await action.run((ctx) => held.plain.dropGoal({ id }, ctx));
		if (gone.kind === "done") onClose();
	};
	return (
		<SheetFrame onClose={onClose} title={goal === undefined ? "New goal" : "Goal"}>
			<form className={parts.form} onSubmit={(event) => void save(event)}>
				<fieldset className={styles.icons}>
					<legend className={parts.hidden}>Its figure</legend>
					{GOAL_ICONS.map((one) => (
						<button
							aria-label={ICON_NAMES[one]}
							aria-pressed={one === icon}
							key={one}
							onClick={() => setIcon(one)}
							type="button"
						>
							<Thing glad={0} icon={one} off={false} still={one !== icon} title="" />
						</button>
					))}
				</fieldset>
				<Labelled label="Goal">
					<Input
						maxLength={120}
						onValueChange={setTitle}
						placeholder="Exercise three times a week"
						value={title}
					/>
				</Labelled>
				<Labelled label="Why it matters">
					<TextArea maxLength={500} onValueChange={(value) => setWhy(value)} rows={2} value={why} />
				</Labelled>
				<div className={parts.field}>
					<span>Counted as</span>
					<Pick label="Counted as" onPick={setKind} options={KINDS} value={kind} />
				</div>
				{kind === "open" ? null : (
					<div className={parts.fieldRow}>
						{kind === "amount" ? (
							<div className={parts.field}>
								<Labelled label="Now">
									<Input inputMode="decimal" onValueChange={setNow} value={now} />
								</Labelled>
							</div>
						) : null}
						<div className={parts.field}>
							<Labelled label={kind === "habit" ? "Times a week" : "Target"}>
								<Input inputMode="decimal" onValueChange={setTarget} value={target} />
							</Labelled>
						</div>
						{kind === "amount" ? (
							<div className={parts.field}>
								<Labelled label="Unit">
									<Input maxLength={12} onValueChange={setUnit} placeholder="S$, km" value={unit} />
								</Labelled>
							</div>
						) : null}
					</div>
				)}
				<div className={parts.fieldRow}>
					<label className={parts.field}>
						<span>By (if there is a day)</span>
						<input
							className={parts.native}
							onChange={(event) => setBy(event.target.value)}
							type="date"
							value={by}
						/>
					</label>
					<div className={parts.field}>
						<span>Looked after by</span>
						<Pick
							label="Looked after by"
							onPick={setBot}
							options={[
								{ value: "", label: chief === undefined ? "Nobody" : `${chief.name}, your Chief` },
								...botsOf(hub).map(({ id, name }) => ({ value: id, label: name })),
							]}
							value={bot}
						/>
					</div>
				</div>
				{goal === undefined || goal.log.length === 0 ? null : (
					<ol className={styles.steps}>
						{[...goal.log]
							.reverse()
							.slice(0, 30)
							.map((entry) => (
								<li key={`${entry.at}${entry.text}`}>
									<time dateTime={new Date(entry.at).toISOString()}>{momentWords(entry.at)}</time>{" "}
									{logWords(entry, goal)}
								</li>
							))}
					</ol>
				)}
				<ErrorLine text={action.error} />
				{goal?.state === "archived" ? (
					<div className={styles.ways}>
						<Button hierarchy="tertiary" onClick={() => void drop(goal.id)}>
							Delete for good
						</Button>
					</div>
				) : null}
				<FormEnd
					act={goal === undefined ? "Add goal" : "Save"}
					disabled={title.trim() === "" || !numbers}
					onCancel={onClose}
					pending={action.pending}
				/>
			</form>
		</SheetFrame>
	);
}

/** Progress that takes a number or words. */
export function LogSheet({ goal, onClose }: { readonly goal: Goal; readonly onClose: () => void }) {
	const { action, change } = useBoardHere();
	const [amount, setAmount] = useState("");
	const [text, setText] = useState("");
	const counts = goal.kind === "amount";
	const ready = counts ? Number.isFinite(numberOf(amount)) && numberOf(amount) !== 0 : text.trim() !== "";
	const save = async (event: FormEvent) => {
		event.preventDefault();
		const entry = {
			id: goal.id,
			...(counts ? { amount: numberOf(amount) } : {}),
			...(text.trim() === "" ? {} : { text: text.trim() }),
		};
		if (await change("Progress logged.", (plain, ctx) => plain.logGoal(entry, ctx))) onClose();
	};
	return (
		<SheetFrame onClose={onClose} title={goal.title}>
			<form className={parts.form} onSubmit={(event) => void save(event)}>
				{counts ? (
					<Labelled
						label={goal.unit === "" ? "How much came to it" : `How much came to it, in ${goal.unit}`}
						line="A minus takes away."
					>
						<Input autoFocus inputMode="text" onValueChange={setAmount} value={amount} />
					</Labelled>
				) : null}
				<Labelled label={counts ? "What it was (if you like)" : "What happened"}>
					<Input autoFocus={!counts} maxLength={160} onValueChange={setText} value={text} />
				</Labelled>
				<ErrorLine text={action.error} />
				<FormEnd act="Log" disabled={!ready} onCancel={onClose} pending={action.pending} />
			</form>
		</SheetFrame>
	);
}
