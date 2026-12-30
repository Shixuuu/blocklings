// One bot's settings: its name, colour and purpose, what it runs by, the actions it may take without asking, and its
// end.

import { Button, IconButton, Input, TextArea } from "@earendil-works/elanor-react";
import { CloseIcon, ConfirmSheet, ErrorLine, navigate } from "@earendil-works/pi-roam/v1/web";
import { type FormEvent, useState } from "react";
import { toolWords } from "./actions.ts";
import { COMPOSIO } from "./catalog.ts";
import { computerOf, isChief, useHub, useHubAction } from "./hub-context.tsx";
import { type Approvals, type Bot, type BotOverrides, settingsOf, TINTS } from "./model.ts";
import { FormEnd, Labelled, Panel, Pick } from "./page-parts.tsx";
import parts from "./parts.module.css";
import { START, useSpotHref } from "./route.ts";
import { APPROVALS, Row, SettingRows, Toggle } from "./setting-rows.tsx";
import styles from "./settings.module.css";

export function BotSettingsPage({ bot }: { readonly bot: Bot }) {
	const hub = useHub();
	const href = useSpotHref();
	const { action, call } = useHubAction();
	const [asks, setAsks] = useState<"remove" | "reset">();
	const allowed = hub.data.allowed.rows.filter((one) => one.bot === bot.id);
	const setOwn = (own: BotOverrides) => void action.overlap((ctx) => call.changeBot({ id: bot.id, own }, ctx));
	return (
		<div className={parts.stack}>
			<ErrorLine text={action.error} />
			<Panel title="About">
				<About bot={bot} key={`${bot.name}\n${bot.purpose}`} />
				<div className={styles.rows}>
					<Row label="Colour">
						<fieldset className={parts.tints}>
							<legend className={parts.hidden}>Colour</legend>
							{TINTS.map((tint) => (
								<label data-tint={tint} key={tint}>
									<input
										checked={tint === bot.tint}
										name="tint"
										onChange={() => void action.overlap((ctx) => call.changeBot({ id: bot.id, tint }, ctx))}
										type="radio"
									/>
									<i />
									<span className={parts.hidden}>{tint}</span>
								</label>
							))}
						</fieldset>
					</Row>
				</div>
			</Panel>
			<Panel title="Chief">
				<div className={styles.rows}>
					<Row
						label={`${bot.name} is a Chief`}
						line="It may write to every bot, read their answers and memory, stop them, and change their name, purpose, model, routines and group chats. It asks you before it removes a bot, changes who one is or gives one a connector. Only you can switch this."
					>
						<Toggle
							checked={isChief(hub, bot.id)}
							label={`${bot.name} is a Chief`}
							onChange={(on) => void action.overlap((ctx) => call.setChief({ id: bot.id, on }, ctx))}
						/>
					</Row>
				</div>
			</Panel>
			<Panel line="Each is everyone’s until you change it here." title="How it runs">
				<SettingRows
					onChange={(change) => setOwn({ ...bot.own, ...change })}
					onReset={(keys) =>
						setOwn(
							Object.fromEntries(
								Object.entries(bot.own).filter(([key]) => !keys.some((other) => other === key)),
							) as BotOverrides,
						)
					}
					own={bot.own}
					values={settingsOf(bot.own, hub.data.settings)}
				/>
			</Panel>
			<ConnectorApprovals bot={bot} />
			{allowed.length === 0 ? null : (
				<Panel line="You said “always allow” to these." title="Does without asking">
					<ul className={styles.allowed}>
						{allowed.map((one) => (
							<li key={one.id}>
								{toolWords(one.tool)}
								<IconButton
									aria-label={`Ask again before: ${toolWords(one.tool)}`}
									onClick={() => void action.overlap((ctx) => call.disallow({ id: one.id }, ctx))}
								>
									<CloseIcon />
								</IconButton>
							</li>
						))}
					</ul>
				</Panel>
			)}
			<Panel title="Start over">
				<div className={styles.rows}>
					{computerOf(hub, bot.id).state === "none" ? null : (
						<Row
							label="Erase its computer"
							line="Every file, program and sign-in on it. It gets a new one when it next needs one."
						>
							<Button hierarchy="secondary" onClick={() => setAsks("reset")} semantic="negative">
								Erase
							</Button>
						</Row>
					)}
					<Row
						label={`Remove ${bot.name}`}
						line="Its chat, routines and computer go. Its memory is kept in the _archive folder."
					>
						<Button hierarchy="secondary" onClick={() => setAsks("remove")} semantic="negative">
							Remove
						</Button>
					</Row>
				</div>
			</Panel>
			{asks === "reset" ? (
				<ConfirmSheet
					act="Erase"
					onClose={() => setAsks(undefined)}
					onConfirm={(ctx) => call.resetComputer({ bot: bot.id }, ctx)}
					text="Every file, program and sign-in on it is gone for good. Its memory and chat stay."
					title={`Erase ${bot.name}’s computer?`}
				/>
			) : null}
			{asks === "remove" ? (
				<ConfirmSheet
					act="Remove"
					onClose={() => setAsks(undefined)}
					onConfirm={async (ctx) => {
						await call.removeBot({ id: bot.id }, ctx);
						navigate(href(START));
					}}
					text="Its chat, routines and computer are gone for good. Its memory is kept in the _archive folder."
					title={`Remove ${bot.name}?`}
				/>
			) : null}
		</div>
	);
}

/** Whether it asks first, set for one connector; an app on the bot's computer has no calls to ask about. */
function ConnectorApprovals({ bot }: { readonly bot: Bot }) {
	const { apps, connectorApprovals, settings } = useHub().data;
	const { action, call } = useHubAction();
	const has = apps.rows.filter((app) => app.server !== "" && app.bots.includes(bot.id));
	if (has.length === 0) return null;
	const usual = settingsOf(bot.own, settings).approvals;
	const options = [
		{ value: "same" as const, label: `Same as above (${APPROVALS.find(({ value }) => value === usual)!.label})` },
		...APPROVALS,
	];
	const set = (app: string, approvals: Approvals | "same") =>
		void action.overlap((ctx) =>
			call.setConnectorApproval({ bot: bot.id, app, approvals: approvals === "same" ? null : approvals }, ctx),
		);
	return (
		<Panel
			line="Before it sends, posts, shares or deletes in one of them. Paying always asks. Only you can change this."
			title="In each connector"
		>
			<div className={styles.rows}>
				{has.map((app) => (
					<Row
						key={app.id}
						label={app.name}
						{...(app.app === COMPOSIO
							? { line: "Running code there always asks too: it could do anything." }
							: {})}
					>
						<Pick
							label={`Approvals in ${app.name}`}
							onPick={(approvals) => set(app.id, approvals)}
							options={options}
							value={
								connectorApprovals.rows.find((one) => one.bot === bot.id && one.app === app.id)?.approvals ??
								"same"
							}
						/>
					</Row>
				))}
			</div>
			<ErrorLine text={action.error} />
		</Panel>
	);
}

function About({ bot }: { readonly bot: Bot }) {
	const { action, call } = useHubAction();
	const [name, setName] = useState(bot.name);
	const [purpose, setPurpose] = useState(bot.purpose);
	const changed = name.trim() !== bot.name || purpose.trim() !== bot.purpose;
	const save = (event: FormEvent) => {
		event.preventDefault();
		void action.run((ctx) => call.changeBot({ id: bot.id, name: name.trim(), purpose: purpose.trim() }, ctx));
	};
	return (
		<form className={parts.form} onSubmit={save}>
			<Labelled label="Name">
				<Input maxLength={40} onValueChange={(value) => setName(value)} value={name} />
			</Labelled>
			<Labelled label="What is it for?">
				<TextArea maxLength={2000} onValueChange={(value) => setPurpose(value)} rows={2} value={purpose} />
			</Labelled>
			<ErrorLine text={action.error} />
			{changed ? <FormEnd act="Save" disabled={name.trim() === ""} pending={action.pending} /> : null}
		</form>
	);
}
