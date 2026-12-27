// A bot's routines: what starts each and when it is next due, and a quiet log of what they did. Making one is a short
// form; a bot also makes its own when asked in its chat.

import { Button, IconButton, Input, Menu, Switch, TextArea } from "@earendil-works/elanor-react";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	BoltIcon,
	ConfirmSheet,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	LinkIcon,
	MoreHorizIcon,
	SheetFrame,
} from "@earendil-works/pi-roam/v1/web";
import { type FormEvent, useState } from "react";
import { RowClear } from "./block.tsx";
import { useHub, useHubAction } from "./hub-context.tsx";
import { type Bot, DISTIL, type Routine, type Run, type Trigger } from "./model.ts";
import { FormEnd, Labelled, Panel, Pick } from "./page-parts.tsx";
import parts from "./parts.module.css";
import styles from "./routines.module.css";
import { clockOf, minutesOf, momentWords, triggerWords } from "./words.ts";

export function RoutinesPage({ bot }: { readonly bot: Bot }) {
	const hub = useHub();
	const { action, call } = useHubAction();
	const [edits, setEdits] = useState<Routine | "new">();
	const [removes, setRemoves] = useState<Routine>();
	const routines = hub.data.routines.rows.filter((routine) => routine.bot === bot.id);
	const runs = hub.data.runs.rows.filter((run) => run.bot === bot.id && run.routine !== DISTIL).slice(0, 30);
	const names = {
		bot: (id: string) => hub.data.bots.rows.find((other) => other.id === id)?.name ?? "a bot that is gone",
		app: (id: string) => hub.data.apps.rows.find((app) => app.id === id)?.name ?? "an app that is gone",
	};
	return (
		<div className={parts.stack}>
			<Panel
				end={
					<Button hierarchy="secondary" iconStart={<AddIcon />} onClick={() => setEdits("new")}>
						New routine
					</Button>
				}
				line={`${bot.name} works on these in the background and only writes to you when there is something to say.`}
				title="Routines"
			>
				<ErrorLine text={action.error} />
				{routines.length === 0 ? (
					<p className={parts.none}>None yet. You can also just ask for one in the chat.</p>
				) : (
					<ul className={styles.routines}>
						{routines.map((routine) => (
							<li data-off={routine.on ? undefined : ""} key={routine.id}>
								<Switch.Root
									aria-label={routine.title}
									checked={routine.on}
									onCheckedChange={(on) =>
										void action.overlap((ctx) => call.changeRoutine({ id: routine.id, on }, ctx))
									}
								>
									<Switch.Thumb />
								</Switch.Root>
								<div>
									<b>{routine.title}</b>
									<p>
										{triggerWords(routine.trigger, names)}
										{routine.on && routine.nextAt !== null && routine.trigger.kind !== "once"
											? ` · next ${momentWords(routine.nextAt)}`
											: ""}
									</p>
								</div>
								<Menu.Root>
									<Menu.Trigger
										render={<IconButton aria-label={`Actions for ${routine.title}`} hierarchy="tertiary" />}
									>
										<MoreHorizIcon />
									</Menu.Trigger>
									<Menu.Portal>
										<Menu.Positioner align="end" sideOffset={4}>
											<Menu.Popup>
												<Menu.Item
													icon={<BoltIcon />}
													onClick={() =>
														void action.overlap((ctx) => call.runRoutine({ id: routine.id }, ctx))
													}
												>
													Run now
												</Menu.Item>
												{routine.trigger.kind === "webhook" ? (
													<Menu.Item
														icon={<LinkIcon />}
														onClick={() =>
															void navigator.clipboard.writeText(hookAddress(routine.trigger))
														}
													>
														Copy address
													</Menu.Item>
												) : null}
												<Menu.Item icon={<EditIcon />} onClick={() => setEdits(routine)}>
													Edit
												</Menu.Item>
												<Menu.Item icon={<DeleteIcon />} onClick={() => setRemoves(routine)}>
													Delete
												</Menu.Item>
											</Menu.Popup>
										</Menu.Positioner>
									</Menu.Portal>
								</Menu.Root>
							</li>
						))}
					</ul>
				)}
			</Panel>
			{runs.length === 0 ? null : (
				<Panel line="Everything they did, also what wasn't worth telling you." title="Log">
					<ul className={styles.runs}>
						{runs.map((run) => (
							<RunRow bot={bot} key={run.id} run={run} />
						))}
					</ul>
				</Panel>
			)}
			{edits === undefined ? null : (
				<RoutineForm bot={bot} onClose={() => setEdits(undefined)} routine={edits === "new" ? undefined : edits} />
			)}
			{removes === undefined ? null : (
				<ConfirmSheet
					act="Delete"
					onClose={() => setRemoves(undefined)}
					onConfirm={(ctx) => call.removeRoutine({ id: removes.id }, ctx)}
					text={`“${removes.title}” stops for good. Its log stays for a while.`}
					title="Delete this routine?"
				/>
			)}
		</div>
	);
}

const STATES: Readonly<Record<Run["state"], string>> = {
	queued: "Waiting its turn",
	running: "Running",
	telling: "Has news, waiting for quiet hours to end",
	quiet: "Done",
	told: "Told you",
	failed: "Failed",
};

function RunRow({ run, bot }: { readonly run: Run; readonly bot: Bot }) {
	const fresh = run.endedAt !== null && Date.now() - run.endedAt < 4000 && run.state !== "failed";
	return (
		<li data-state={run.state}>
			<time>{momentWords(run.at)}</time>
			<div>
				<b>{run.title}</b> <span>{STATES[run.state]}</span>
				{fresh ? <RowClear tint={bot.tint} /> : null}
				{run.outcome === "" ? null : <p>{run.outcome}</p>}
			</div>
		</li>
	);
}

function hookAddress(trigger: Trigger): string {
	return trigger.kind === "webhook" ? `${location.origin}/x/shixu.blocklings/hook/${trigger.token}` : "";
}

type Rhythm = "hour" | "day" | "weekday" | "week" | "month" | "cron" | "once" | "webhook" | "bot" | "app";
const RHYTHMS: readonly { readonly value: Rhythm; readonly label: string }[] = [
	{ value: "day", label: "Every day" },
	{ value: "weekday", label: "Every weekday" },
	{ value: "week", label: "Every week" },
	{ value: "month", label: "Every month" },
	{ value: "hour", label: "Every hour" },
	{ value: "once", label: "Once" },
	{ value: "app", label: "When something changes in an app" },
	{ value: "bot", label: "When another bot finishes" },
	{ value: "webhook", label: "When an address is called" },
	{ value: "cron", label: "Cron expression" },
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((label, index) => ({
	value: String(index),
	label,
}));

type Draft = {
	readonly rhythm: Rhythm;
	readonly time: string;
	readonly weekday: string;
	readonly monthday: string;
	readonly cron: string;
	/** A `datetime-local` value. */
	readonly moment: string;
	readonly token: string;
	readonly bot: string;
	readonly app: string;
	readonly watch: string;
	readonly every: string;
};

function draftOf(trigger: Trigger | undefined): Draft {
	const soon = new Date(Date.now() + 3_600_000);
	const start: Draft = {
		rhythm: "day",
		time: "08:00",
		weekday: "1",
		monthday: "1",
		cron: "0 8 * * *",
		moment: localMoment(soon.getTime()),
		token: "",
		bot: "",
		app: "",
		watch: "",
		every: "15",
	};
	if (trigger === undefined) return start;
	switch (trigger.kind) {
		case "once":
			return { ...start, rhythm: "once", moment: localMoment(trigger.at) };
		case "webhook":
			return { ...start, rhythm: "webhook", token: trigger.token };
		case "bot":
			return { ...start, rhythm: "bot", bot: trigger.bot };
		case "app":
			return { ...start, rhythm: "app", app: trigger.app, watch: trigger.watch, every: String(trigger.every) };
		case "cron": {
			const { cron } = trigger;
			const own = { ...start, rhythm: "cron" as const, cron };
			const [minute, hour, day, month, weekday] = cron.split(/\s+/);
			if (month !== "*" || !/^\d+$/.test(minute ?? "")) return own;
			if (hour === "*" && day === "*" && weekday === "*" && minute === "0") return { ...own, rhythm: "hour" };
			if (!/^\d+$/.test(hour ?? "")) return own;
			const timed = { ...own, time: clockOf(Number(hour) * 60 + Number(minute)) };
			if (day === "*" && weekday === "*") return { ...timed, rhythm: "day" };
			if (day === "*" && weekday === "1-5") return { ...timed, rhythm: "weekday" };
			if (day === "*" && /^[0-6]$/.test(weekday ?? "")) return { ...timed, rhythm: "week", weekday: weekday! };
			if (/^\d+$/.test(day ?? "") && weekday === "*") return { ...timed, rhythm: "month", monthday: day! };
			return own;
		}
	}
}

function localMoment(at: number): string {
	const date = new Date(at);
	return new Date(at - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** The trigger a draft says, or what is missing. */
function triggerOf(draft: Draft): Trigger | string {
	const minutes = minutesOf(draft.time) ?? 0;
	const clock = `${minutes % 60} ${Math.floor(minutes / 60)}`;
	const cron = (text: string): Trigger => ({ kind: "cron", cron: text });
	switch (draft.rhythm) {
		case "hour":
			return cron("0 * * * *");
		case "day":
			return cron(`${clock} * * *`);
		case "weekday":
			return cron(`${clock} * * 1-5`);
		case "week":
			return cron(`${clock} * * ${draft.weekday}`);
		case "month":
			return cron(`${clock} ${draft.monthday} * *`);
		case "cron":
			return cron(draft.cron.trim());
		case "once": {
			const at = new Date(draft.moment).getTime();
			return Number.isNaN(at) ? "Choose a day and time." : { kind: "once", at: at as EpochMs };
		}
		case "webhook":
			return { kind: "webhook", token: draft.token };
		case "bot":
			return draft.bot === "" ? "Choose the bot to wait for." : { kind: "bot", bot: draft.bot };
		case "app":
			if (draft.app === "") return "Choose the app to watch.";
			if (draft.watch.trim() === "") return "Say what to watch for.";
			return { kind: "app", app: draft.app, watch: draft.watch.trim(), every: Number(draft.every) };
	}
}

function RoutineForm({
	bot,
	routine,
	onClose,
}: {
	readonly bot: Bot;
	readonly routine: Routine | undefined;
	readonly onClose: () => void;
}) {
	const hub = useHub();
	const { action, call } = useHubAction();
	const [title, setTitle] = useState(routine?.title ?? "");
	const [task, setTask] = useState(routine?.task ?? "");
	const [draft, setDraft] = useState(() => draftOf(routine?.trigger));
	const [missing, setMissing] = useState<string>();
	const set = (change: Partial<Draft>) => setDraft((before) => ({ ...before, ...change }));
	const others = hub.data.bots.rows.filter((other) => other.id !== bot.id);
	const apps = hub.data.apps.rows.filter((app) => app.server !== "" && app.bots.includes(bot.id));
	const save = async (event: FormEvent) => {
		event.preventDefault();
		const trigger = triggerOf(draft);
		setMissing(typeof trigger === "string" ? trigger : undefined);
		if (typeof trigger === "string") return;
		const input = { title: title.trim(), task: task.trim(), trigger };
		const saved = await action.run(async (ctx) => {
			if (routine === undefined) await call.makeRoutine({ bot: bot.id, ...input }, ctx);
			else await call.changeRoutine({ id: routine.id, ...input }, ctx);
		});
		if (saved.kind === "done") onClose();
	};
	const timed = ["day", "weekday", "week", "month"].includes(draft.rhythm);
	return (
		<SheetFrame onClose={onClose} title={routine === undefined ? "New routine" : "Edit routine"}>
			<form className={parts.form} onSubmit={(event) => void save(event)}>
				<Labelled label="Name">
					<Input
						autoFocus
						maxLength={120}
						onValueChange={(value) => setTitle(value)}
						placeholder="Morning brief"
						value={title}
					/>
				</Labelled>
				<Labelled label={`What should ${bot.name} do?`} line="Say what is worth telling you about, too.">
					<TextArea
						maxLength={8000}
						onValueChange={(value) => setTask(value)}
						placeholder="Check my calendar and the weather. Tell me only if something needs an early start."
						rows={4}
						value={task}
					/>
				</Labelled>
				<div className={parts.fieldRow}>
					<div className={parts.field}>
						<span>When</span>
						<Pick label="When" onPick={(rhythm) => set({ rhythm })} options={RHYTHMS} value={draft.rhythm} />
					</div>
					{draft.rhythm === "week" ? (
						<div className={parts.field}>
							<span>Day</span>
							<Pick
								label="Day"
								onPick={(weekday) => set({ weekday })}
								options={WEEKDAYS}
								value={draft.weekday}
							/>
						</div>
					) : null}
					{draft.rhythm === "month" ? (
						<label className={parts.field}>
							<span>Day of the month</span>
							<input
								className={parts.native}
								max={31}
								min={1}
								onChange={(event) => set({ monthday: event.target.value })}
								required
								type="number"
								value={draft.monthday}
							/>
						</label>
					) : null}
					{timed ? (
						<label className={parts.field}>
							<span>Time</span>
							<input
								className={parts.native}
								onChange={(event) => set({ time: event.target.value })}
								required
								type="time"
								value={draft.time}
							/>
						</label>
					) : null}
					{draft.rhythm === "once" ? (
						<label className={parts.field}>
							<span>Day and time</span>
							<input
								className={parts.native}
								onChange={(event) => set({ moment: event.target.value })}
								required
								type="datetime-local"
								value={draft.moment}
							/>
						</label>
					) : null}
				</div>
				{draft.rhythm === "cron" ? (
					<Labelled label="Cron expression" line="Minute, hour, day, month, weekday, in this Pi's time.">
						<Input onValueChange={(cron) => set({ cron })} value={draft.cron} />
					</Labelled>
				) : null}
				{draft.rhythm === "webhook" ? (
					<p className={parts.note}>
						You get the address to copy once the routine is made. Anyone who has it can start the routine.
					</p>
				) : null}
				{draft.rhythm === "bot" ? (
					others.length === 0 ? (
						<p className={parts.note}>There is no other bot yet.</p>
					) : (
						<Pick
							label="Bot"
							onPick={(other) => set({ bot: other })}
							options={[
								{ value: "", label: "Choose a bot" },
								...others.map(({ id, name }) => ({ value: id, label: name })),
							]}
							value={draft.bot}
						/>
					)
				) : null}
				{draft.rhythm === "app" ? (
					apps.length === 0 ? (
						<p className={parts.note}>{bot.name} has no connected app yet. Give it one under Connectors.</p>
					) : (
						<>
							<div className={parts.fieldRow}>
								<Pick
									label="App"
									onPick={(app) => set({ app })}
									options={[
										{ value: "", label: "Choose an app" },
										...apps.map(({ id, name }) => ({ value: id, label: name })),
									]}
									value={draft.app}
								/>
								<Pick
									label="How often it looks"
									onPick={(every) => set({ every })}
									options={["5", "15", "30", "60", "180"].map((value) => ({
										value,
										label: `Look every ${value} min`,
									}))}
									value={draft.every}
								/>
							</div>
							<Labelled label="Watch for">
								<Input
									onValueChange={(watch) => set({ watch })}
									placeholder="New issues assigned to me"
									value={draft.watch}
								/>
							</Labelled>
						</>
					)
				) : null}
				<ErrorLine text={missing ?? action.error} />
				<FormEnd
					act={routine === undefined ? "Make routine" : "Save"}
					disabled={title.trim() === "" || task.trim() === ""}
					onCancel={onClose}
					pending={action.pending}
				/>
			</form>
		</SheetFrame>
	);
}
