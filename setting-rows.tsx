// The settings a bot runs by, as rows: once for every bot, and once per bot, where each row is either everyone's or
// the bot's own.

import { Button, Switch } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { type ReactNode, useId } from "react";
import { useHub } from "./hub-context.tsx";
import type { Approvals, BotSettings } from "./model.ts";
import { type Option, Pick } from "./page-parts.tsx";
import parts from "./parts.module.css";
import styles from "./settings.module.css";
import { clockOf, minutesOf } from "./words.ts";

type Key = keyof BotSettings;

export function SettingRows({
	values,
	own,
	onChange,
	onReset,
}: {
	readonly values: BotSettings;
	/** The settings this bot has for itself; left out: these are everyone's. */
	readonly own?: Partial<BotSettings>;
	readonly onChange: (change: Partial<BotSettings>) => void;
	readonly onReset?: (keys: readonly Key[]) => void;
}) {
	const { home } = useHub().data;
	const models = useSessionModels(home === "" ? undefined : (home as WorkspaceId), "new");
	const rows = models.kind === "ready" ? models.rows : undefined;
	const row = (keys: readonly Key[], label: string, line: string, control: ReactNode) => {
		const isOwn = own !== undefined && keys.some((key) => own[key] !== undefined);
		return (
			<Row
				end={
					isOwn ? (
						<Button density="compact" hierarchy="tertiary" onClick={() => onReset?.(keys)}>
							Use everyone’s
						</Button>
					) : null
				}
				label={label}
				line={line}
			>
				{control}
			</Row>
		);
	};
	return (
		<div className={styles.rows}>
			{row(
				["model"],
				"Model",
				"What it thinks with. None: the one Pi uses.",
				<ModelPicker
					models={rows}
					onChange={(model) => onChange({ model })}
					onNone={() => onChange({ model: null })}
					value={values.model}
				/>,
			)}
			{row(
				["helperModel"],
				"Helper model",
				"What its helpers think with, for long work and using the computer. None: the same as the bot.",
				<ModelPicker
					models={rows}
					onChange={(helperModel) => onChange({ helperModel })}
					onNone={() => onChange({ helperModel: null })}
					value={values.helperModel}
				/>,
			)}
			{row(
				["condenseAt"],
				"Condense the chat at",
				"It saves what matters to memory, then carries on from a short note. Never more than its model can hold.",
				<Pick
					label="Condense the chat at"
					onPick={(value) => onChange({ condenseAt: Number(value) })}
					options={withValue(
						CONDENSE,
						String(values.condenseAt),
						(value) => `${Math.round(Number(value) / 1000)}K tokens`,
					)}
					value={String(values.condenseAt)}
				/>,
			)}
			{row(
				["approvals"],
				"Before it sends, posts, shares or deletes",
				"In a connected app. Paying always asks.",
				<Pick
					label="Approvals"
					onPick={(approvals) => onChange({ approvals })}
					options={APPROVALS}
					value={values.approvals}
				/>,
			)}
			{row(
				["speaksFirst"],
				"Can write to you first",
				"Only when a routine or a goal you gave it turns something up.",
				<Toggle
					checked={values.speaksFirst}
					label="Can write to you first"
					onChange={(speaksFirst) => onChange({ speaksFirst })}
				/>,
			)}
			{row(
				["quietFrom", "quietTo"],
				"Quiet hours",
				"News waits until they end. The same time twice: none.",
				<span className={styles.hours}>
					<Clock
						label="Quiet from"
						onPick={(quietFrom) => onChange({ quietFrom, quietTo: values.quietTo })}
						value={values.quietFrom}
					/>
					to
					<Clock
						label="Quiet until"
						onPick={(quietTo) => onChange({ quietFrom: values.quietFrom, quietTo })}
						value={values.quietTo}
					/>
				</span>,
			)}
			{row(
				["sleepAfter"],
				"Its computer sleeps after",
				"Files and sign-ins stay. It wakes in a few seconds.",
				<Pick
					label="Its computer sleeps after"
					onPick={(value) => onChange({ sleepAfter: Number(value) })}
					options={withValue(SLEEP, String(values.sleepAfter), (value) => `${value} minutes`)}
					value={String(values.sleepAfter)}
				/>,
			)}
		</div>
	);
}

export const APPROVALS: readonly Option<Approvals>[] = [
	{ value: "ask", label: "Ask me first" },
	{ value: "allow", label: "Go ahead" },
];
const CONDENSE: readonly Option<string>[] = [64, 128, 200, 256, 400, 800].map((thousand) => ({
	value: String(thousand * 1000),
	label: `${thousand}K tokens`,
}));
const SLEEP: readonly Option<string>[] = [
	{ value: "10", label: "10 minutes" },
	{ value: "30", label: "30 minutes" },
	{ value: "60", label: "1 hour" },
	{ value: "240", label: "4 hours" },
	{ value: "1440", label: "A day" },
];

/** `options`, with the value in use added when it is none of them. */
function withValue(
	options: readonly Option<string>[],
	value: string,
	words: (value: string) => string,
): readonly Option<string>[] {
	return options.some((option) => option.value === value) ? options : [{ value, label: words(value) }, ...options];
}

export function Row({
	label,
	line,
	end,
	children,
}: {
	readonly label: string;
	readonly line?: string;
	readonly end?: ReactNode;
	readonly children?: ReactNode;
}) {
	return (
		<div className={styles.row}>
			<div>
				<b>{label}</b>
				{line === undefined ? null : <p>{line}</p>}
			</div>
			{children === undefined ? null : <div className={styles.control}>{children}</div>}
			{end === null || end === undefined ? null : <div className={styles.end}>{end}</div>}
		</div>
	);
}

export function Toggle({
	label,
	checked,
	onChange,
}: {
	readonly label: string;
	readonly checked: boolean;
	readonly onChange: (checked: boolean) => void;
}) {
	return (
		<Switch.Root aria-label={label} checked={checked} onCheckedChange={onChange}>
			<Switch.Thumb />
		</Switch.Root>
	);
}

function Clock({
	label,
	value,
	onPick,
}: {
	readonly label: string;
	readonly value: number;
	readonly onPick: (value: number) => void;
}) {
	const id = useId();
	return (
		<input
			aria-label={label}
			className={parts.native}
			defaultValue={clockOf(value)}
			id={id}
			key={value}
			onBlur={(event) => {
				const minutes = minutesOf(event.target.value);
				if (minutes !== undefined && minutes !== value) onPick(minutes);
			}}
			type="time"
		/>
	);
}
