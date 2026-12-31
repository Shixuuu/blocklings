// The board at the top of the main page: what the bots do for the person, and what the person is after. One framed
// rectangle with two tabs. A row is pushed right for done (or progress), left for its other two acts, and pressed to
// change it. The same board, with all of it, is a page of its own.

import { Button } from "@earendil-works/elanor-react";
import { AddIcon, ErrorLine } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { computerOf, useDoing, useHub } from "../hub-context.tsx";
import type { Bot } from "../model.ts";
import { Corners } from "../page-parts.tsx";
import { useSpotHref } from "../route.ts";
import styles from "./board.module.css";
import { type Driver, driversOf } from "./drivers.ts";
import { Drivers } from "./drivers-list.tsx";
import { BoardContext, useBoard, useBoardHere } from "./hold.ts";
import {
	barOf,
	byNews,
	byTurn,
	type Goal,
	isOpen,
	logWords,
	movedWords,
	pastWords,
	progressWords,
	type Scene,
	sceneOf,
	type Task,
} from "./model.ts";
import { GoalSheet, LogSheet, TaskSheet } from "./sheets.tsx";
import { Actor, Thing } from "./stage.tsx";
import { useSwipeRow } from "./swipe-row.ts";

export type Tab = "tasks" | "goals";
/** On the main page there are so many rows: the bots are below them. */
const FEW = 3;
/** A bot whose task got done jumps so long before the row clears, and so long that takes. */
const CHEERS = 1150;
const CLEARS = 500;

const CELLS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/** The board; `whole`: as a page of its own, with what is over. */
export function Board({ tab: first = "tasks", whole = false }: { readonly tab?: Tab; readonly whole?: boolean }) {
	const board = useBoard();
	const hub = useHub();
	const href = useSpotHref();
	const [tab, setTab] = useState<Tab>(first);
	useEffect(() => setTab(first), [first]);
	const { hold, action, undo } = board;
	if (hold.kind === "unavailable") return null;
	const data = board.held?.data;
	const tasks = data?.tasks.rows.filter(isOpen) ?? [];
	const goals = data?.goals.rows.filter(({ state }) => state !== "archived") ?? [];
	const tabs = [
		{ kind: "tasks", label: "Tasks", count: tasks.length },
		{ kind: "goals", label: "Goals", count: goals.length },
	] as const;
	return (
		<BoardContext.Provider value={board}>
			<section aria-label="Tasks and goals" className={styles.board}>
				<Corners />
				<div className={styles.tabs}>
					{tabs.map(({ kind, label, count }) => (
						<button aria-pressed={tab === kind} key={kind} onClick={() => setTab(kind)} type="button">
							<i aria-hidden="true" />
							{label}
							<b>{data === undefined ? "" : count}</b>
						</button>
					))}
					{whole ? null : (
						<a className={styles.all} href={href({ kind: tab })}>
							See all
						</a>
					)}
				</div>
				{hold.kind === "failed" ? (
					<ErrorLine text={hold.error} />
				) : data === undefined ? (
					<p className={styles.nil}>Loading</p>
				) : tab === "tasks" ? (
					<TaskParts all={data.tasks.rows} bots={hub.data.bots.rows} doing={data.doing} whole={whole} />
				) : (
					<GoalParts all={data.goals.rows} whole={whole} />
				)}
				<ErrorLine text={action.error} />
				{undo === undefined ? null : (
					<output className={styles.undo}>
						<span>{undo.say}</span>
						<button onClick={() => void board.takeBack()} type="button">
							Undo
						</button>
					</output>
				)}
			</section>
		</BoardContext.Provider>
	);
}

function Part({
	name,
	count,
	children,
}: {
	readonly name: string;
	readonly count: number;
	readonly children: ReactNode;
}) {
	return (
		<div className={styles.part}>
			<h3 className={styles.name}>
				{name}
				<b>{count}</b>
			</h3>
			{children}
		</div>
	);
}

/** A task whose Done was pressed, as it stood then: its row stays until its bot has cheered. */
type Leaving = { readonly task: Task; readonly clears: boolean };

function TaskParts({
	all,
	bots,
	doing,
	whole,
}: {
	readonly all: readonly Task[];
	readonly bots: readonly Bot[];
	readonly doing: Readonly<Record<string, Scene>>;
	readonly whole: boolean;
}) {
	const hub = useHub();
	const href = useSpotHref();
	const { change, checkIns, undone } = useBoardHere();
	const [opened, setOpened] = useState<string>();
	const [leaving, setLeaving] = useState<readonly Leaving[]>([]);
	const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
	useEffect(() => () => timers.current.forEach(clearTimeout), []);
	const known = all.filter(({ bot }) => bots.some(({ id }) => id === bot));
	// Kept at once, whatever becomes of this page; only its row takes its time.
	const finish = async (task: Task) => {
		if (leaving.some((one) => one.task.id === task.id)) return;
		const without = (rows: readonly Leaving[]) => rows.filter((one) => one.task.id !== task.id);
		setLeaving((rows) => [...without(rows), { task, clears: false }]);
		timers.current.push(
			setTimeout(
				() => setLeaving((rows) => rows.map((one) => (one.task.id === task.id ? { task, clears: true } : one))),
				CHEERS,
			),
			setTimeout(() => setLeaving(without), CHEERS + CLEARS),
		);
		if (!(await change("Done.", (plain, ctx) => plain.endTask({ id: task.id, done: true }, ctx))))
			setLeaving(without);
	};
	// One that was taken back is no longer on its way.
	useEffect(() => {
		if (undone > 0) setLeaving([]);
	}, [undone]);
	const stand = (task: Task) => leaving.find((one) => one.task.id === task.id)?.task ?? task;
	const open = known.map(stand).filter(isOpen);
	const over = known.filter((task) => !isOpen(stand(task))).toSorted((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
	const active = open.filter((task) => task.active).toSorted(byNeed);
	const inactive = open.filter((task) => !task.active).toSorted(byTurn);
	const picked = known.find(({ id }) => id === opened);
	const parts = [
		{ name: "Active", rows: whole ? active : active.slice(0, FEW) },
		{ name: "Inactive", rows: whole ? inactive : inactive.slice(0, Math.max(0, FEW - active.length)) },
		{ name: "Over", rows: whole ? over : [] },
	].filter(({ rows }) => rows.length > 0);
	const counts = { Active: active.length, Inactive: inactive.length, Over: over.length } as Readonly<
		Record<string, number>
	>;
	const more = open.length - Math.min(open.length, whole ? open.length : FEW);
	const routines = hub.data.routines.rows;
	const now = Date.now();
	return (
		<>
			{open.length > 0 ? null : (
				<p className={styles.nil}>
					Nothing under way. Ask a bot for something, and it puts the work here and keeps it up to date.
				</p>
			)}
			<div className={styles.parts}>
				{parts.map(({ name, rows }) => (
					<Part count={counts[name] ?? 0} key={name} name={name}>
						{rows.map((task) => (
							<TaskRow
								bot={bots.find(({ id }) => id === task.bot)!}
								drivers={driversOf(task, { tasks: known, routines, bots }, checkIns, now)}
								key={task.id}
								leaves={leaving.find((one) => one.task.id === task.id)}
								onDone={() => void finish(task)}
								onOpen={() => setOpened(task.id)}
								scene={doing[task.bot]}
								task={task}
							/>
						))}
					</Part>
				))}
			</div>
			{more === 0 ? null : (
				<a className={styles.more} href={href({ kind: "tasks" })}>
					{more} more
				</a>
			)}
			{open.length === 0 ? null : <Hint />}
			{picked === undefined ? null : (
				<TaskSheet
					bot={bots.find(({ id }) => id === picked.bot)!}
					drivers={driversOf(picked, { tasks: known, routines, bots }, checkIns, now)}
					key={picked.id}
					onClose={() => setOpened(undefined)}
					onDone={() => {
						setOpened(undefined);
						void finish(picked);
					}}
					task={picked}
				/>
			)}
		</>
	);
}

/** What needs the person first, then what happened last. */
const byNeed = (a: Task, b: Task) => Number(b.state === "waiting") - Number(a.state === "waiting") || byNews(a, b);

const KNOWS = "shixu.blocklings.board-hint";

/** How the rows work, until the person has read it once. */
function Hint() {
	const [known, setKnown] = useState(() => localStorage.getItem(KNOWS) !== null);
	if (known) return null;
	return (
		<div className={styles.hint}>
			<span>Tap a task to see what was done, or to answer. Swipe right when it is done, left to put it down.</span>
			<button
				onClick={() => {
					localStorage.setItem(KNOWS, "yes");
					setKnown(true);
				}}
				type="button"
			>
				Got it
			</button>
		</div>
	);
}

/** In a row there is room for so many of what keeps a task going. */
const DRIVERS_FEW = 2;

function TaskRow({
	task,
	bot,
	scene,
	drivers,
	leaves,
	onOpen,
	onDone,
}: {
	readonly task: Task;
	readonly bot: Bot;
	/** What the bot was last seen to use. */
	readonly scene: Scene | undefined;
	readonly drivers: readonly Driver[];
	readonly leaves: Leaving | undefined;
	readonly onOpen: () => void;
	readonly onDone: () => void;
}) {
	const hub = useHub();
	const { change } = useBoardHere();
	const { mood } = useDoing(bot, computerOf(hub, bot.id));
	const open = isOpen(task);
	const acts = sceneOf(task, { mood, scene });
	const move = () =>
		change(movedWords(task), (plain, ctx) => plain.moveTask({ id: task.id, active: !task.active }, ctx));
	const at = task.endedAt ?? task.didAt;
	return (
		<Row
			acts={
				open
					? [
							{ label: task.active ? "Inactive" : "Active", onPress: () => void move() },
							{
								label: "Archive",
								onPress: () =>
									void change("Archived.", (plain, ctx) => plain.endTask({ id: task.id, done: false }, ctx)),
							},
						]
					: [
							{
								label: "Reopen",
								onPress: () =>
									void change("Open again.", (plain, ctx) => plain.reopenTask({ id: task.id }, ctx)),
							},
						]
			}
			clears={leaves?.clears === true}
			figure={
				<Actor bot={bot} scene={leaves === undefined ? acts : "done"} still={!open || !hub.data.settings.playful} />
			}
			low={!task.active}
			onOpen={onOpen}
			onRight={open ? onDone : undefined}
			right="Done"
			title={`${task.title}, ${bot.name}`}
		>
			<span className={styles.meta}>
				<span>{bot.name}</span>
				<time dateTime={new Date(at).toISOString()}>{pastWords(at)}</time>
			</span>
			<span className={styles.title}>
				<b>{task.title}</b>
			</span>
			<span className={styles.did}>
				{open ? <Need mood={mood} task={task} /> : null}
				{task.state === "archived" ? "Archived. " : null}
				{task.did || (task.active ? "Just started." : "Queued.")}
			</span>
			<Drivers drivers={drivers.slice(0, DRIVERS_FEW)} more={drivers.length - DRIVERS_FEW} />
		</Row>
	);
}

/** Why a task doesn't go on without the person; what its bot asks for elsewhere is said as that. */
function Need({ task, mood }: { readonly task: Task; readonly mood: string }) {
	const words =
		task.state === "waiting"
			? "Needs you"
			: !task.active || task.nextAt !== null || task.after !== undefined
				? undefined
				: mood === "waiting"
					? "Asks you something in its chat"
					: mood === "stuck"
						? "Its chat got stuck"
						: undefined;
	return words === undefined ? null : (
		<>
			<em className={styles.need}>{words}</em>{" "}
		</>
	);
}

type Act = { readonly label: string; readonly onPress: () => void };

/** A row: its figure in a cell of its own, its words, and its acts below it. */
function Row({
	figure,
	title,
	low,
	acts,
	right,
	onRight,
	onOpen,
	clears = false,
	children,
}: {
	readonly figure: ReactNode;
	/** What it is, for who can't see it. */
	readonly title: string;
	readonly low: boolean;
	readonly acts: readonly Act[];
	/** What pushing it right does; without `onRight` nothing. */
	readonly right: string;
	readonly onRight: (() => void) | undefined;
	readonly onOpen: () => void;
	readonly clears?: boolean;
	readonly children: ReactNode;
}) {
	const row = useSwipeRow(() => onRight?.());
	const press = () => (row.open ? row.close() : onOpen());
	return (
		<div className={styles.slot} data-low={low ? "" : undefined} data-only={onRight === undefined ? "" : undefined}>
			<div aria-hidden="true" className={styles.under} ref={row.under}>
				<Sign of={right === "Done" ? "tick" : "plus"} />
			</div>
			<div className={styles.acts} inert={!row.open}>
				{acts.map(({ label, onPress }) => (
					<button
						key={label}
						onClick={() => {
							row.close();
							onPress();
						}}
						type="button"
					>
						{label}
					</button>
				))}
			</div>
			{/* biome-ignore lint/a11y/useSemanticElements: it holds a button of its own */}
			<div
				aria-label={title}
				className={styles.line}
				onClick={press}
				onKeyDown={(event: KeyboardEvent) => {
					if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
					event.preventDefault();
					press();
				}}
				ref={row.face}
				role="button"
				tabIndex={0}
				{...row.on}
			>
				{figure}
				<span className={styles.words}>{children}</span>
				{onRight === undefined ? null : (
					<button
						aria-label={right}
						className={styles.quick}
						onClick={(event) => {
							event.stopPropagation();
							onRight();
						}}
						title={right}
						type="button"
					>
						<Sign of={right === "Done" ? "tick" : "plus"} />
					</button>
				)}
			</div>
			{clears ? (
				<span aria-hidden="true" className={styles.clear}>
					{CELLS.map((cell) => (
						<i key={cell} style={{ animationDelay: `${Math.abs(cell - 4.5) * 26}ms` }} />
					))}
				</span>
			) : null}
		</div>
	);
}

const SIGNS = {
	tick: ["......xx", ".....xxx", "x...xxx.", "xx.xxx..", "xxxxx...", ".xxx....", "..x....."],
	plus: ["..xx..", "..xx..", "xxxxxx", "xxxxxx", "..xx..", "..xx.."],
} as const;

function Sign({ of }: { readonly of: keyof typeof SIGNS }) {
	const rows = SIGNS[of];
	const path = rows.flatMap((row, y) => [...row].map((dot, x) => (dot === "x" ? `M${x} ${y}h1v1h-1z` : ""))).join("");
	return (
		<svg
			aria-hidden="true"
			height={rows.length * 3}
			shapeRendering="crispEdges"
			viewBox={`0 0 ${rows[0].length} ${rows.length}`}
			width={rows[0].length * 3}
		>
			<path d={path} fill="currentColor" />
		</svg>
	);
}

function GoalParts({ all, whole }: { readonly all: readonly Goal[]; readonly whole: boolean }) {
	const [opened, setOpened] = useState<string>();
	const [logs, setLogs] = useState<string>();
	const [makes, setMakes] = useState(false);
	const href = useSpotHref();
	const goals = all.filter(({ state }) => state !== "archived");
	const away = all.filter(({ state }) => state === "archived");
	const picked = all.find(({ id }) => id === opened);
	const logged = goals.find(({ id }) => id === logs);
	const row = (goal: Goal) => (
		<GoalRow goal={goal} key={goal.id} onLog={() => setLogs(goal.id)} onOpen={() => setOpened(goal.id)} />
	);
	return (
		<>
			{goals.length === 0 ? (
				<p className={styles.nil}>
					No goals yet. Tell a bot what you are after, such as exercising three times a week or saving for
					something.
				</p>
			) : (
				<div className={styles.goals}>{(whole ? goals : goals.slice(0, FEW)).map(row)}</div>
			)}
			{whole && away.length > 0 ? (
				<Part count={away.length} name="Archived">
					{away.map(row)}
				</Part>
			) : null}
			{whole || goals.length <= FEW ? null : (
				<a className={styles.more} href={href({ kind: "goals" })}>
					{goals.length - FEW} more
				</a>
			)}
			{whole || goals.length === 0 ? (
				<div className={styles.add}>
					<Button hierarchy="tertiary" iconStart={<AddIcon />} onClick={() => setMakes(true)}>
						New goal
					</Button>
				</div>
			) : null}
			{makes ? <GoalSheet onClose={() => setMakes(false)} /> : null}
			{picked === undefined ? null : (
				<GoalSheet goal={picked} key={picked.id} onClose={() => setOpened(undefined)} />
			)}
			{logged === undefined ? null : <LogSheet goal={logged} key={logged.id} onClose={() => setLogs(undefined)} />}
		</>
	);
}

/** The colour of a goal's bar. */
const HUE = { heart: "coral", carrot: "orange", coin: "yellow", star: "yellow" } as const;

function GoalRow({
	goal,
	onOpen,
	onLog,
}: {
	readonly goal: Goal;
	readonly onOpen: () => void;
	readonly onLog: () => void;
}) {
	const hub = useHub();
	const { change } = useBoardHere();
	const now = Date.now();
	const last = goal.log.at(-1);
	const paused = goal.state === "paused";
	const away = goal.state === "archived";
	const set = (say: string, state: Goal["state"]) => () =>
		void change(say, (plain, ctx) => plain.setGoal({ id: goal.id, state }, ctx));
	// A habit is a tick; how much money or what happened has to be said.
	const log =
		goal.kind === "habit"
			? () => void change("Progress logged.", (plain, ctx) => plain.logGoal({ id: goal.id }, ctx))
			: onLog;
	const { cells, lit } = barOf(goal, now);
	const style: CSSProperties & { "--cells": number } = { "--cells": cells };
	return (
		<Row
			acts={
				away
					? [{ label: "Bring back", onPress: set("Back again.", "open") }]
					: [
							paused
								? { label: "Resume", onPress: set("Going again.", "open") }
								: { label: "Pause", onPress: set("Paused.", "paused") },
							{ label: "Archive", onPress: set("Archived.", "archived") },
						]
			}
			figure={
				<Thing
					glad={goal.log.length}
					icon={goal.icon}
					off={paused || away}
					still={!hub.data.settings.playful}
					title={goal.title}
				/>
			}
			low={paused || away}
			onOpen={onOpen}
			onRight={paused || away ? undefined : log}
			right="Log progress"
			title={goal.title}
		>
			<span className={styles.title}>
				<b>{goal.title}</b>
			</span>
			{goal.kind === "open" ? null : (
				<span className={styles.progress}>
					<span aria-hidden="true" className={styles.bar} data-tint={HUE[goal.icon]} style={style}>
						{Array.from({ length: cells }, (_, at) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a cell is its place
							<i data-lit={at < lit ? "" : undefined} key={at} />
						))}
					</span>
					<span>{progressWords(goal, now)}</span>
				</span>
			)}
			<span className={styles.did}>
				{paused ? "Paused. " : null}
				{last === undefined ? goal.why || "Nothing logged yet." : logWords(last, goal)}{" "}
				{last === undefined ? null : <time dateTime={new Date(last.at).toISOString()}>{pastWords(last.at)}</time>}
			</span>
		</Row>
	);
}
