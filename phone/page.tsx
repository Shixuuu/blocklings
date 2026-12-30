// The phone's two connectors on the page: in Pi's Android app, what Android still has to allow and how it goes;
// anywhere else, where to go on.

import { Button, Link, Search } from "@earendil-works/elanor-react";
import { invalid } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type Held, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "../connect.module.css";
import { useHub, useHubAction } from "../hub-context.tsx";
import { Pick } from "../page-parts.tsx";
import parts from "../parts.module.css";
import { Row, Toggle } from "../setting-rows.tsx";
import { ANDROID_APP } from "../tailscale/paths.ts";
import { momentWords } from "../words.ts";
import { isOldApp, PHONE_CHANGED, type PhoneAppRow, type PhoneHere, phoneHere } from "./app.ts";
import { KEEPS, Phone, type PhonePart } from "./contract.ts";

const NO_READ = [] as const;
type PhoneHeld = Held<typeof Phone, typeof NO_READ>;

function usePhoneHeld(wanted: boolean): PhoneHeld | undefined {
	const hold = useHeld(Phone, wanted ? {} : undefined, NO_READ);
	return hold.kind === "ready" ? hold.held : undefined;
}

type PageCtx = Parameters<PhoneHeld["plain"]["pair"]>[1];

/** Gives this phone a key to send with, unless it has one. */
async function pair(held: PhoneHeld, ctx: PageCtx): Promise<void> {
	const app = phoneHere();
	if (app === undefined) throw invalid("args", "Open Pi in its Android app for this.");
	const { key: was } = await app.ask("state", {});
	if (was !== "") return;
	const { key } = await held.plain.pair({ was }, ctx);
	await app.ask("keep", { key });
}

/** Gives a phone that sends something a new key where its old one ended, once a visit. */
export function PhoneHold() {
	const held = usePhoneHeld(phoneHere() !== undefined);
	const { overlap } = useAction(held);
	const done = useRef(false);
	useEffect(() => {
		const app = phoneHere();
		if (app === undefined || held === undefined || done.current) return;
		done.current = true;
		void overlap(async (ctx) => {
			const { notifications, health } = await app.ask("state", {});
			if (notifications.on || health.on) await pair(held, ctx);
		});
	}, [held, overlap]);
	return null;
}

/** Whether Connect goes on by itself on this device. */
export const isPhoneHere = () => phoneHere() !== undefined;

/** The connector is removed: this phone reads nothing more. Another phone hears of it when it next sends. */
export const leavePhone = async (part: PhonePart) => void (await phoneHere()?.ask("turn", { part, on: false }));

/** How this phone stands, read again whenever the person comes back to it. */
function usePhone() {
	const [here, setHere] = useState<PhoneHere>();
	const look = useCallback(() => void phoneHere()?.ask("state", {}).then(setHere), []);
	useEffect(() => {
		look();
		addEventListener(PHONE_CHANGED, look);
		return () => removeEventListener(PHONE_CHANGED, look);
	}, [look]);
	return { here, setHere };
}

/** `joins`: Connect was pressed just now, so this phone goes on at once. */
export function PhoneConnector({ part, joins }: { readonly part: PhonePart; readonly joins: boolean }) {
	if (phoneHere() !== undefined) return <OnPhone joins={joins} part={part} />;
	return (
		<>
			<p className={parts.note}>
				{isOldApp()
					? "This needs the newest Android app. Install it over this one, then come back here."
					: "Your phone sends this itself: open Pi’s Android app there, then this connector under Connectors."}{" "}
				<Link href={ANDROID_APP}>Get the Android app</Link>
			</p>
			<div className={parts.panel}>
				<Keep part={part} />
			</div>
		</>
	);
}

type Doing = {
	readonly here: PhoneHere;
	readonly ask: (work: (app: NonNullable<ReturnType<typeof phoneHere>>) => Promise<PhoneHere>) => void;
	readonly pending: boolean;
};

function OnPhone({ part, joins }: { readonly part: PhonePart; readonly joins: boolean }) {
	const held = usePhoneHeld(true);
	const action = useAction(held);
	const { here, setHere } = usePhone();
	const { run } = action;
	const ask: Doing["ask"] = (work) => void run(async () => setHere(await work(phoneHere()!)));
	const connect = useCallback(
		() =>
			void run(async (ctx) => {
				if (held === undefined) return;
				await pair(held, ctx);
				const app = phoneHere()!;
				const now = await app.ask("turn", { part, on: true });
				setHere(now);
				// Android's own screen comes next, where it still has to allow this.
				const waits = part === "notifications" ? !now.notifications.allowed : now.health.granted === 0;
				if (waits) setHere(await app.ask("open", { screen: part === "notifications" ? "access" : "health" }));
			}),
		[held, part, run, setHere],
	);
	const joined = useRef(false);
	useEffect(() => {
		if (!joins || joined.current || held === undefined) return;
		joined.current = true;
		connect();
	}, [joins, held, connect]);
	if (here === undefined) return null;
	const doing = { here, ask, pending: action.pending };
	return (
		<>
			<div className={parts.panel}>
				{here[part].on ? (
					part === "notifications" ? (
						<Notifications {...doing} />
					) : (
						<Health {...doing} />
					)
				) : (
					<Row label="This phone" line="It sends nothing yet.">
						<Button hierarchy="primary" onClick={connect} pending={action.pending}>
							Connect
						</Button>
					</Row>
				)}
				<Keep part={part} />
			</div>
			{here[part].trouble === "" ? null : <ErrorLine text={here[part].trouble} />}
			<ErrorLine text={action.error} />
		</>
	);
}

function Notifications({ here, ask, pending }: Doing) {
	const { allowed, all, picked, waiting } = here.notifications;
	const [choosing, setChoosing] = useState(false);
	const chosen = all
		? picked === 0
			? "All apps"
			: `All but ${picked}`
		: picked === 0
			? "None yet: nothing is sent until you choose"
			: picked === 1
				? "1 app"
				: `${picked} apps`;
	return (
		<>
			<Row
				label="Android’s OK"
				line={
					allowed
						? "Pi may read this phone’s notifications."
						: "Switch Pi on in Android’s list. Greyed out? Open App info, press the three dots, then Allow restricted settings."
				}
				{...(allowed
					? {}
					: {
							end: (
								<Button
									density="compact"
									hierarchy="tertiary"
									onClick={() => ask((app) => app.ask("open", { screen: "info" }))}
								>
									App info
								</Button>
							),
						})}
			>
				<Button
					hierarchy={allowed ? "secondary" : "primary"}
					onClick={() => ask((app) => app.ask("open", { screen: "access" }))}
				>
					{allowed ? "Change" : "Allow"}
				</Button>
			</Row>
			<Row
				label="Apps"
				line={`${chosen}.${waiting === 0 ? "" : ` ${waiting} waiting to be sent.`} One-time codes never leave the phone.`}
			>
				<Button
					aria-expanded={choosing}
					hierarchy={picked === 0 && !all ? "primary" : "secondary"}
					onClick={() => setChoosing(!choosing)}
				>
					{choosing ? "Done" : "Choose"}
				</Button>
			</Row>
			{choosing ? <Apps all={all} ask={ask} /> : null}
			<Battery ask={ask} here={here} pending={pending} />
		</>
	);
}

/** The phone's apps, each switched on or off. */
function Apps({ all, ask }: { readonly all: boolean; readonly ask: Doing["ask"] }) {
	const [apps, setApps] = useState<readonly PhoneAppRow[]>();
	const [query, setQuery] = useState("");
	const words = query.trim().toLowerCase();
	useEffect(() => {
		// Read again when that changes: what is on is the other way round then.
		void all;
		void phoneHere()
			?.ask("apps", {})
			.then((read) => setApps(read.rows));
	}, [all]);
	const set = (id: string, on: boolean) => {
		setApps((now) => now?.map((app) => (app.id === id ? { ...app, on } : app)));
		ask((app) => app.ask("pick", { app: id, on }));
	};
	return (
		<div className={styles.phoneApps}>
			<Row label="All apps, but those you switch off" line="New apps too.">
				<Toggle
					checked={all}
					label="All apps, but those you switch off"
					onChange={(on) => ask((app) => app.ask("all", { on }))}
				/>
			</Row>
			<Search
				aria-label="Search apps"
				onValueChange={(value) => setQuery(value)}
				placeholder="Search"
				value={query}
			/>
			<ul>
				{(apps ?? [])
					.filter(({ name }) => name.toLowerCase().includes(words))
					.map(({ id, name, on }) => (
						<li key={id}>
							<span>{name}</span>
							<Toggle checked={on} label={name} onChange={(next) => set(id, next)} />
						</li>
					))}
			</ul>
		</div>
	);
}

function Health({ here, ask, pending }: Doing) {
	const { there, granted, of, background, syncedAt } = here.health;
	if (there !== "ready")
		return (
			<Row
				label="Health Connect"
				line={there === "old" ? "It needs an update on this phone." : "This phone doesn’t have it."}
			>
				{there === "old" ? (
					<Button hierarchy="primary" onClick={() => ask((app) => app.ask("open", { screen: "healthSettings" }))}>
						Update
					</Button>
				) : null}
			</Row>
		);
	return (
		<>
			<Row
				label="Android’s OK"
				line={
					granted === 0
						? "Choose what Pi may read of Health Connect."
						: `Pi may read ${granted} of ${of} kinds of data.`
				}
			>
				<Button
					hierarchy={granted === 0 ? "primary" : "secondary"}
					onClick={() => ask((app) => app.ask("open", { screen: granted === of ? "healthSettings" : "health" }))}
				>
					{granted === 0 ? "Allow" : "Change"}
				</Button>
			</Row>
			{background === "yes" || granted === 0 ? null : (
				<Row
					label="While Pi is closed"
					line={
						background === "never"
							? "This phone reads it only while Pi is open."
							: "Android doesn’t allow it yet: it is read only while Pi is open."
					}
				>
					{background === "never" ? null : (
						<Button hierarchy="primary" onClick={() => ask((app) => app.ask("open", { screen: "health" }))}>
							Allow
						</Button>
					)}
				</Row>
			)}
			<Row
				label="Sync"
				line={`${syncedAt === 0 ? "Not finished yet" : `Last ${momentWords(syncedAt)}`}. By itself every 15 minutes or so${here.notifications.allowed ? ", when you open Pi and after a workout’s notification" : " and when you open Pi"}.`}
			>
				<Button
					disabled={granted === 0}
					hierarchy="secondary"
					onClick={() => ask((app) => app.ask("sync", {}))}
					pending={pending}
				>
					Sync now
				</Button>
			</Row>
			<Battery ask={ask} here={here} pending={pending} />
		</>
	);
}

function Battery({ here, ask }: Doing) {
	if (here.unrestricted) return null;
	return (
		<Row label="Battery" line="Android may stop Pi in the background. Allow it there, or things come late.">
			<Button hierarchy="secondary" onClick={() => ask((app) => app.ask("open", { screen: "battery" }))}>
				Allow
			</Button>
		</Row>
	);
}

const LASTS: Readonly<Record<(typeof KEEPS)[number], string>> = {
	7: "A week",
	30: "30 days",
	90: "90 days",
	365: "A year",
	1825: "5 years",
};
const OPTIONS = KEEPS.map((days) => ({ value: String(days), label: LASTS[days] }));

/** For how long Pi keeps what the phone sent. */
function Keep({ part }: { readonly part: PhonePart }) {
	const { phone } = useHub().data;
	const { action, call } = useHubAction();
	return (
		<Row label="Kept for" line="On your computer. What is older is deleted.">
			<Pick
				label="Kept for"
				onPick={(days) => void action.run((ctx) => call.keepPhone({ part, days: Number(days) }, ctx))}
				options={OPTIONS}
				value={String(phone[part].days)}
			/>
		</Row>
	);
}
