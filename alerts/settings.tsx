// Notifications in a person's own settings: this device's switch, what they are told about, and their other devices.

import {
	ActionRow,
	ErrorLine,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { ANDROID_APP } from "../tailscale/paths.ts";
import type { Wants } from "./contract.ts";
import { deviceHere } from "./device.ts";
import { type AlertsHeld, type Here, useAlerts, useHere } from "./here.ts";
import { PHONE_PAGE } from "./paths.ts";

const ABOUT: readonly { readonly want: keyof Wants; readonly label: string; readonly line: string }[] = [
	{ want: "bots", label: "Bots", line: "One writes to you, or gets stuck" },
	{ want: "asks", label: "Questions and approvals", line: "Something waits for your answer" },
	{ want: "sessions", label: "Coding sessions", line: "One finishes or fails" },
];

export function AlertsSection() {
	const alerts = useAlerts();
	return alerts === undefined ? null : <Rows alerts={alerts} />;
}

function Rows({ alerts }: { readonly alerts: AlertsHeld }) {
	const here = useHere(alerts);
	const action = useAction(alerts);
	const { wants, devices } = alerts.data;
	const others = devices.filter(({ id }) => id !== here.id);
	const troubled = devices.find(({ id }) => id === here.id)?.trouble ?? "";
	const set = (change: Partial<Wants>) =>
		void action.overlap((ctx) => alerts.plain.setWants({ ...wants, ...change }, ctx));
	return (
		<>
			<RowList>
				<ThisDevice here={here} />
				{here.id === undefined ? null : <Try alerts={alerts} id={here.id} troubled={troubled !== ""} />}
			</RowList>
			{troubled === "" ? null : <RowNote>The last one didn’t get here: {troubled}.</RowNote>}
			<ErrorLine text={here.error ?? action.error} />
			<RowHeading>Tell me about</RowHeading>
			<RowList>
				{ABOUT.map(({ want, label, line }) => (
					<SwitchRow
						checked={wants[want]}
						data={{ "data-alerts-want": want }}
						description={line}
						key={want}
						label={label}
						onChange={(on) => set({ [want]: on })}
					/>
				))}
			</RowList>
			{others.length === 0 ? null : (
				<>
					<RowHeading>Also on</RowHeading>
					<RowList>
						{others.map(({ id, name, trouble }) => (
							<SwitchRow
								checked
								data={{ "data-alerts-device": id }}
								key={id}
								label={name}
								onChange={() => void action.run((ctx) => alerts.plain.remove({ id }, ctx))}
								{...(trouble === "" ? {} : { description: `The last one didn’t get there: ${trouble}` })}
							/>
						))}
					</RowList>
				</>
			)}
		</>
	);
}

function ThisDevice({ here }: { readonly here: Here }) {
	const { support, on, refused, pending, turn } = here;
	if (support === "home")
		return (
			<ActionRow
				data={{ "data-alerts-home": "" }}
				href={PHONE_PAGE}
				label="Put Pi on your Home Screen to get them"
			/>
		);
	if (support === "old") return <ActionRow href={ANDROID_APP} label="Update the app to get them" />;
	const { name } = deviceHere();
	if (support === "none")
		return (
			<ValueRow description="Open Pi at its https address" label={`On this ${name}`} value="Not possible here" />
		);
	return (
		<SwitchRow
			checked={on}
			data={{ "data-alerts-here": "" }}
			disabled={pending || (refused && !on && support === "browser")}
			label={
				/^(iPhone|iPad|Android phone)$/.test(name) ? `On this ${name.replace("Android ", "")}` : "On this device"
			}
			onChange={turn}
			{...(refused ? { description: "Blocked. Allow notifications for Pi in this device’s settings." } : {})}
		/>
	);
}

type TryProps = { readonly alerts: AlertsHeld; readonly id: string; readonly troubled: boolean };

function Try({ alerts, id, troubled }: TryProps) {
	const action = useAction(alerts);
	const [sent, setSent] = useState(false);
	const send = async () => {
		setSent(false);
		const done = await action.run((ctx) => alerts.plain.test({ id }, ctx));
		setSent(done.kind === "done");
	};
	return (
		<>
			<ActionRow
				data={{ "data-alerts-test": "" }}
				disabled={action.pending}
				label={sent && !troubled ? "Sent. Send another" : "Send a test"}
				onChoose={() => void send()}
			/>
			{action.error === undefined ? null : (
				<li>
					<ErrorLine text={action.error} />
				</li>
			)}
		</>
	);
}
