// The connectors: every app a bot can use, with its own mark. Connect opens that app's own sign-in at once; then a
// person says which bots may use it. Signing in is Pi Roam's, or for Google and GitHub the person's own app there
// (`own-apps.ts`), made once.

import { Button, Collapsible, Input, Link, Popover, Search, TextArea } from "@earendil-works/elanor-react";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type AttemptId, CredentialSignIn, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import {
	AddIcon,
	ConfirmSheet,
	DeleteIcon,
	ErrorLine,
	ExpandMoreIcon,
	type Held,
	PlugConnectIcon,
	SheetFrame,
	useAction,
	useHeld,
	useThing,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { RowClear } from "./block.tsx";
import { CATALOG, type CatalogApp, COMPOSIO, catalogApp } from "./catalog.ts";
import { ComposioApps, countOf } from "./composio-apps.tsx";
import styles from "./connect.module.css";
import { useHub, useHubAction } from "./hub-context.tsx";
import { LOGOS } from "./logos.ts";
import type { App, Program } from "./model.ts";
import { FormEnd, Labelled, Page, Pick } from "./page-parts.tsx";
import parts from "./parts.module.css";
import { partOf } from "./phone/contract.ts";
import { leavePhone, PhoneConnector } from "./phone/page.tsx";
import { WakePart } from "./phone/wake-part.tsx";
import { PlansPart } from "./plans-part.tsx";
import { SecretsPart } from "./secrets-part.tsx";
import { type Tab, useTab } from "./tab.ts";
import { UsagePart } from "./usage-part.tsx";
import { Users, WhichBots } from "./which-bots.tsx";
import { momentWords } from "./words.ts";

const GROUPS = ["Everyday", "Work", "Research", "Build"] as const;

export function ConnectScreen() {
	const hub = useHub();
	const [query, setQuery] = useState("");
	const [open, setOpen] = useState<string>();
	const [custom, setCustom] = useState(false);
	const connecting = useConnecting(setOpen);
	const apps = hub.data.apps.rows.toSorted((a, b) => a.name.localeCompare(b.name));
	const words = query.trim().toLowerCase();
	const shown = CATALOG.filter(
		(app) =>
			!apps.some((row) => row.app === app.id) &&
			`${app.name} ${app.line} ${app.group}`.toLowerCase().includes(words),
	);
	const opened = apps.find((app) => app.id === open);
	return (
		<Page
			end={
				<Button hierarchy="secondary" iconStart={<AddIcon />} onClick={() => setCustom(true)}>
					Another server
				</Button>
			}
			line="Sign in once, then choose which bots may use it. A new bot gets none."
			title="Connectors"
			wide
		>
			<div className={parts.stack}>
				<ErrorLine text={connecting.error} />
				{words === "" ? <PlansPart /> : null}
				{words === "" ? <UsagePart /> : null}
				{apps.length === 0 ? null : (
					<section>
						<h2 className={styles.group}>Added</h2>
						<ul className={styles.grid}>
							{apps.map((app) => (
								<li key={app.id}>
									<Connected app={app} onOpen={() => setOpen(app.id)} />
									{app.app === COMPOSIO ? <ComposioMenu /> : null}
								</li>
							))}
						</ul>
					</section>
				)}
				<Search
					aria-label="Search connectors"
					onValueChange={(value) => setQuery(value)}
					placeholder="Search"
					value={query}
				/>
				{GROUPS.map((group) => {
					const inside = shown.filter((app) => app.group === group);
					if (inside.length === 0) return null;
					return (
						<section key={group}>
							<h2 className={styles.group}>{group}</h2>
							<ul className={styles.grid}>
								{inside.map((app) => (
									<li key={app.id}>
										<div className={styles.card}>
											<Logo app={app.id} name={app.name} />
											<div>
												<b>{app.name}</b>
												<p>{hub.data.machine[app.id] === "signedOut" ? signedOutHere(app) : app.line}</p>
											</div>
											<Button
												disabled={connecting.pending && connecting.app !== app.id}
												hierarchy="secondary"
												onClick={() => connecting.start(app)}
												pending={connecting.pending && connecting.app === app.id}
											>
												{app.way.kind === "computer" ? "Install" : "Connect"}
											</Button>
										</div>
									</li>
								))}
							</ul>
						</section>
					);
				})}
				{shown.length === 0 && words !== "" ? (
					<p className={parts.none}>
						No connector by that name. Another server takes any address or program that speaks MCP.
					</p>
				) : null}
				{words === "" ? <SecretsPart /> : null}
			</div>
			{opened === undefined ? null : (
				<Detail
					app={opened}
					fresh={connecting.made === opened.id}
					onClose={() => {
						setOpen(undefined);
						connecting.seen();
					}}
					tab={connecting.tab}
				/>
			)}
			{custom ? (
				<Custom
					onClose={() => setCustom(false)}
					onMade={(app) => {
						setCustom(false);
						setOpen(app);
					}}
				/>
			) : null}
		</Page>
	);
}

/** Connect's press: a tab at once (a later one would be blocked), then the app's server, then its details. */
function useConnecting(onMade: (app: string) => void) {
	const { action, call } = useHubAction();
	const hub = useHub();
	const [asked, setAsked] = useState<string>();
	const [newest, setNewest] = useState<string>();
	const tab = useTab();
	const start = async (app: CatalogApp) => {
		tab.close();
		setAsked(app.id);
		// Google can't be signed in to before the person's own app there exists: its steps show first.
		const waits =
			app.way.kind === "computer" ||
			app.way.kind === "phone" ||
			(app.way.kind === "google" && hub.data.ownApps.google !== true);
		if (!waits) tab.open();
		const made = await action.run((ctx) => call.connectApp({ app: app.id }, ctx));
		if (made.kind === "done") {
			setNewest(made.value.id);
			onMade(made.value.id);
		} else tab.close();
	};
	return {
		app: asked,
		/** The connector its press just added, until its sheet is closed. */
		made: newest,
		seen: () => setNewest(undefined),
		pending: action.pending,
		error: action.error,
		start: (app: CatalogApp) => void start(app),
		tab,
	};
}

/** Its program is on this computer, so once that is signed in the connector comes by itself. */
function signedOutHere(app: CatalogApp): string {
	const command = {
		github: "gh auth login",
		"hugging-face": "hf auth login",
		[COMPOSIO]: "composio login",
	}[app.id];
	return command === undefined
		? app.line
		: `${app.line}. Not signed in on this computer: connect it, or run ${command}`;
}

export function Logo({ app, name }: { readonly app: string; readonly name: string }) {
	const source = LOGOS[app];
	return (
		<span className={styles.logo}>
			{source === undefined ? <PlugConnectIcon /> : <img alt={name} height={26} src={source} width={26} />}
		</span>
	);
}

const NOTHING = [] as const;
type Server = Held<typeof McpServerKind.contract, typeof NOTHING>;

/** How a connected app stands, in words; `tone` tells a problem from a wait. */
type Standing = { readonly tone: "good" | "waits" | "bad"; readonly words: string; readonly tools: number };

const SIGN_IN = "Needs you to sign in";

function useStanding(app: App, server: Server | undefined): Standing {
	const { signedIn, onMachine, phone } = useHub().data;
	const status = useWatch(server?.can.read?.status);
	const tools = useWatch(server?.can.read?.tools)?.length ?? 0;
	const own = catalogApp(app.app)?.way.kind;
	const part = partOf(app.app);
	if (part !== undefined) return phoneStanding(phone[part].at);
	if (app.server === "")
		return {
			tone: "good",
			words: onMachine.includes(app.id) ? "On this computer, with your sign-ins" : "On each bot’s computer",
			tools: 0,
		};
	if ((own === "github" || own === "google") && !signedIn.includes(app.id))
		return { tone: "waits", words: SIGN_IN, tools };
	switch (status?.kind) {
		case undefined:
			return { tone: "waits", words: "", tools };
		case "connected":
			return { tone: "good", words: tools === 1 ? "Connected, 1 tool" : `Connected, ${tools} tools`, tools };
		case "connecting":
			return { tone: "waits", words: "Connecting", tools };
		case "signIn":
			return { tone: "waits", words: SIGN_IN, tools };
		case "failed":
			return { tone: "bad", words: "Can’t reach it", tools };
	}
}

/** What a phone sends comes when there is any: only that none ever came says something is left to do. */
function phoneStanding(at: number | null): Standing {
	return at === null
		? { tone: "waits", words: "Waiting for your phone", tools: 0 }
		: { tone: "good", words: `Your phone last sent some ${momentWords(at)}`, tools: 0 };
}

function useServer(app: App): Server | undefined {
	const { home } = useHub().data;
	const id = app.server === "" || home === "" ? undefined : (app.server as ThingId);
	const hold = useThing(McpServerKind, home as WorkspaceId, id as never, NOTHING);
	return hold.kind === "ready" ? (hold.held as Server) : undefined;
}

function Connected({ app, onOpen }: { readonly app: App; readonly onOpen: () => void }) {
	const _hub = useHub();
	const standing = useStanding(app, useServer(app));
	return (
		<button className={styles.card} data-tone={standing.tone} onClick={onOpen} type="button">
			<Logo app={app.app} name={app.name} />
			<div>
				<b>{app.name}</b>
				<p>{standing.words}</p>
			</div>
			<Users bots={app.bots} />
		</button>
	);
}

function Detail({
	app,
	fresh,
	tab,
	onClose,
}: {
	readonly app: App;
	/** Connect was pressed for it just now. */
	readonly fresh: boolean;
	readonly tab: Tab;
	readonly onClose: () => void;
}) {
	const { imported, onMachine } = useHub().data;
	const { action, call } = useHubAction();
	const [removes, setRemoves] = useState(false);
	const known = catalogApp(app.app);
	const server = useServer(app);
	const standing = useStanding(app, server);
	const way = known?.way;
	const from = imported[app.id];
	const here = onMachine.includes(app.id);
	const removing = way?.kind === "computer" || from === "pi" ? "Remove" : "Disconnect";
	const ready = standing.tone === "good";
	const set = (bot: string, on: boolean) =>
		void action.overlap((ctx) =>
			call.setAppBots(
				{ id: app.id, bots: on ? [...app.bots, bot] : app.bots.filter((other) => other !== bot) },
				ctx,
			),
		);
	return (
		<SheetFrame onClose={onClose} title={app.name}>
			<div className={parts.form}>
				<div className={styles.detailHead}>
					<Logo app={app.app} name={app.name} />
					<div>
						<b>{known?.line ?? "Your own server"}</b>
						<p data-tone={standing.tone}>{standing.words}</p>
					</div>
					{ready ? <RowClear tint="green" /> : null}
				</div>
				{from === undefined ? null : (
					<p className={parts.note}>{cameFrom(app, from, standing.words !== SIGN_IN)}</p>
				)}
				{way?.kind === "github" || way?.kind === "google" ? (
					<OwnSignIn app={app} kind={way.kind} ready={ready} tab={tab} />
				) : server === undefined || (from === "machine" && way?.kind === "mcp") ? null : (
					<NativeSignIn app={app} server={server} tab={tab} />
				)}
				{app.app === COMPOSIO ? <ComposioPart waits={standing.words === SIGN_IN} /> : null}
				{way?.kind === "phone" ? <PhoneConnector joins={fresh} part={way.part} /> : null}
				{way?.kind === "computer" && !here ? (
					<p className={parts.note}>
						It’s installed on the computer of each bot you turn it on for. When a site needs a sign-in, the bot
						asks you to take over its computer.
					</p>
				) : null}
				<WhichBots chosen={app.bots} onSet={set} />
				{way?.kind === "phone" && way.part === "notifications" ? <WakePart app={app} /> : null}
				<ErrorLine text={action.error} />
				<div className={parts.formEnd}>
					<Button
						hierarchy="tertiary"
						iconStart={<DeleteIcon />}
						onClick={() => setRemoves(true)}
						semantic="negative"
					>
						{removing}
					</Button>
					<Button hierarchy="primary" onClick={onClose}>
						Done
					</Button>
				</div>
			</div>
			{removes ? (
				<ConfirmSheet
					act={removing}
					onClose={() => setRemoves(false)}
					onConfirm={async (ctx) => {
						if (way?.kind === "phone") await leavePhone(way.part);
						await call.removeApp({ id: app.id }, ctx);
						onClose();
					}}
					text={
						way?.kind === "phone"
							? "Your phone stops sending, and everything it sent is deleted from Pi. What a bot wrote down of it stays in its memory."
							: leaving(way?.kind === "computer", from, here)
					}
					title={`${removing} ${app.name}?`}
				/>
			) : null}
		</SheetFrame>
	);
}

/** What is connected through Composio, unfolding under its card. */
function ComposioMenu() {
	const { composio } = useHub().data;
	if (composio.length === 0) return null;
	return (
		<Popover.Root>
			<Popover.Trigger className={styles.behind}>
				<span>{countOf(composio)}</span>
				<ExpandMoreIcon />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="start" sideOffset={4}>
					<Popover.Popup aria-label="Connected through Composio" className={styles.behindMenu}>
						<ComposioApps apps={composio} />
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The same in Composio's sheet, with where the list comes from. */
function ComposioPart({ waits }: { readonly waits: boolean }) {
	const { composio, machine } = useHub().data;
	return (
		<>
			{waits && machine[COMPOSIO] === "found" ? (
				<p className={parts.note}>
					This computer’s composio program is signed in, which fills the list below. Bots reach those apps at
					Composio’s own address, and that takes a sign-in in your browser, once. Use the same account.
				</p>
			) : null}
			{composio.length === 0 ? (
				<p className={parts.note}>
					{machine[COMPOSIO] === "found"
						? "No app is connected at Composio yet."
						: "To see your apps at Composio here, sign in to its program on this computer: composio login."}
				</p>
			) : (
				<Collapsible.Root defaultOpen>
					<Collapsible.Trigger className={styles.behind} data-sheet="">
						<span>{countOf(composio)}</span>
						<ExpandMoreIcon />
					</Collapsible.Trigger>
					<Collapsible.Panel>
						<ComposioApps apps={composio} />
					</Collapsible.Panel>
				</Collapsible.Root>
			)}
		</>
	);
}

/** What a person is told of a connector they didn't connect themselves. */
function cameFrom(app: App, from: "machine" | "pi", signedIn: boolean): string {
	if (from === "pi") return "It was in your Pi already, so it’s listed here too. Its settings and sign-in stay there.";
	switch (app.app) {
		case "agent-reach":
			return "Bots use the Agent Reach on this computer from their terminal, with the sites you’re signed in to there. Nothing of it is copied.";
		case "github":
			return signedIn
				? "Signed in as this computer’s gh program is. It reaches every repository you can. To choose repositories instead, disconnect it and connect it yourself."
				: "It was signed in as this computer’s gh program is. That sign-in is gone or no longer works: run gh auth login, or sign in here.";
		default:
			return signedIn
				? "Signed in as this computer is."
				: "It was signed in as this computer is. That sign-in is gone or no longer works: run hf auth login, or disconnect it and connect it yourself.";
	}
}

function leaving(program: boolean, from: "machine" | "pi" | undefined, here: boolean): string {
	if (from === "pi") return "No bot can use it any more. It stays in your Pi.";
	if (here) return "No bot is told to use it any more. It stays on this computer.";
	if (program) return "It’s taken off every bot’s computer.";
	return from === "machine"
		? "Blocklings forgets its sign-in and no bot can use it any more. This computer stays signed in."
		: "Its sign-in is forgotten and no bot can use it any more.";
}

const ATTEMPT = ["attempt"] as const;
const OAUTH = "oauth";

/** Pi Roam's own sign-in to an MCP server, started by the same press that connected it. */
function NativeSignIn({ app, server, tab }: { readonly app: App; readonly server: Server; readonly tab: Tab }) {
	const edit = server.can.edit;
	const status = useWatch(edit?.status);
	const signedIn = useWatch(edit?.signedIn);
	const action = useAction(edit);
	const attempts = useHeld(CredentialSignIn, {}, ATTEMPT);
	const current = attempts.kind === "ready" ? attempts.held.data.attempt : null;
	const attempt = current?.thing === (app.server as ThingId) ? current : null;
	const address = attempt?.notices.find((notice) => notice.type === "auth_url")?.url;
	const started = useRef(false);
	const asks = status?.kind === "signIn";
	const { overlap } = action;
	useEffect(() => {
		if (!asks || started.current || edit === undefined) return;
		started.current = true;
		if (signedIn !== true) void overlap((ctx) => edit.startSignIn({ method: OAUTH }, ctx));
	}, [asks, signedIn, edit, overlap]);
	useEffect(() => {
		if (address !== undefined) tab.go(address);
	}, [address, tab]);
	useEffect(() => {
		if (status?.kind === "connected" || status?.kind === "failed") tab.close();
	}, [status, tab]);
	const forThing = useMemo(
		() =>
			edit === undefined
				? undefined
				: {
						thing: app.server as ThingId,
						start: (method: string, ctx: Parameters<typeof edit.startSignIn>[1]) =>
							edit.startSignIn({ method }, ctx),
					},
		[edit, app.server],
	);
	if (edit === undefined || forThing === undefined) return null;
	if (status?.kind === "failed") return <ErrorLine text={problemWords(status.problem)} />;
	if (!asks) return null;
	return (
		<div className={styles.signIn}>
			<SignInForm
				flow={flowOf(McpServerKind)}
				forThing={forThing}
				label={`Sign in to ${app.name}`}
				methods={location.protocol === "https:" ? undefined : [OAUTH]}
				name={app.name}
				onDone={(done: AttemptId) => void action.overlap((ctx) => edit.signIn({ attempt: done }, ctx))}
			/>
			<ErrorLine text={action.error} />
		</div>
	);
}

/** A problem's own words, whatever it holds. */
function problemWords(problem: object): string {
	const words = "details" in problem ? problem.details : undefined;
	return typeof words === "string" && words !== "" ? words : "It didn’t answer. Pi tries again by itself.";
}

/** Signing in through the person's own app at GitHub or Google. */
function OwnSignIn({
	app,
	kind,
	ready,
	tab,
}: {
	readonly app: App;
	readonly kind: "github" | "google";
	readonly ready: boolean;
	readonly tab: Tab;
}) {
	const { ownApps, signedIn, machine } = useHub().data;
	const { action, call } = useHubAction();
	const has = ownApps[kind] === true;
	const isIn = signedIn.includes(app.id);
	const asked = useRef(false);
	const { overlap } = action;
	const sign = async (ownTab: Window | null) => {
		const begun = await overlap((ctx) => call.startSignIn({ app: app.id }, ctx));
		if (begun.kind !== "done") {
			ownTab?.close();
			tab.close();
		} else if (ownTab !== null) ownTab.location.href = begun.value.url;
		else if (!tab.go(begun.value.url)) return;
	};
	// Connect's own press goes on here, into the tab it opened.
	useEffect(() => {
		if (asked.current || isIn || (kind === "google" && !has)) return;
		asked.current = true;
		void sign(null);
	});
	if (isIn && ready) return null;
	if (kind === "google" && !has) return <GoogleSteps />;
	return (
		<div className={styles.signIn}>
			{kind === "github" && !has ? (
				<p className={parts.note}>
					GitHub asks you to make a small app of your own there, once. Press Create, then choose the repositories
					your bots may see.
				</p>
			) : null}
			<Button
				hierarchy="primary"
				onClick={() => {
					const opened = window.open("about:blank", "_blank");
					if (opened !== null) opened.opener = null;
					void sign(opened);
				}}
				pending={action.pending}
			>
				{isIn ? "Sign in again" : `Sign in to ${app.name}`}
			</Button>
			{kind === "github" && !isIn && machine.github === "found" ? (
				<Button
					hierarchy="secondary"
					onClick={() => void action.overlap((ctx) => call.signInAsMachine({ id: app.id }, ctx))}
					pending={action.pending}
				>
					Use this computer’s sign-in
				</Button>
			) : null}
			<ErrorLine text={action.error} />
		</div>
	);
}

/** Making the person's own Google client, once for every Google app. */
function GoogleSteps() {
	const { action, call } = useHubAction();
	const [id, setId] = useState("");
	const [secret, setSecret] = useState("");
	const returns = `${location.origin}/x/shixu.blocklings/signed-in`;
	const save = (event: FormEvent) => {
		event.preventDefault();
		void action.run((ctx) => call.setOwnApp({ kind: "google", id: id.trim(), secret: secret.trim() }, ctx));
	};
	return (
		<form className={styles.steps} onSubmit={save}>
			<p className={parts.note}>
				Google wants every self-hosted app to have its own key. It takes about five minutes, once, for all Google
				apps.
			</p>
			<ol>
				<Step title="Turn on the Google services">
					<Link href={ENABLE} rel="noreferrer" target="_blank">
						Open Google Cloud
					</Link>
					, make a project, and press Enable.
				</Step>
				<Step title="Name your app">
					Under{" "}
					<Link href="https://console.cloud.google.com/auth/overview" rel="noreferrer" target="_blank">
						Google Auth Platform
					</Link>
					, press Get started, choose External, then publish it under Audience. It stays yours alone.
				</Step>
				<Step title="Make its key">
					<Link href="https://console.cloud.google.com/auth/clients/create" rel="noreferrer" target="_blank">
						Create a client
					</Link>{" "}
					of the type Web application, with this redirect address:
					<code>{returns}</code>
				</Step>
				<Step title="Paste what it shows">
					<div className={parts.form}>
						<Labelled label="Client ID">
							<Input
								onValueChange={(value) => setId(value)}
								placeholder="….apps.googleusercontent.com"
								value={id}
							/>
						</Labelled>
						<Labelled label="Client secret">
							<Input onValueChange={(value) => setSecret(value)} type="password" value={secret} />
						</Labelled>
					</div>
				</Step>
			</ol>
			<ErrorLine text={action.error} />
			<FormEnd act="Save" disabled={id.trim() === "" || secret.trim() === ""} pending={action.pending} />
		</form>
	);
}

const ENABLE = `https://console.cloud.google.com/flows/enableapi?apiid=${[
	"gmail.googleapis.com",
	"calendar-json.googleapis.com",
	"drive.googleapis.com",
	"gmailmcp.googleapis.com",
	"calendarmcp.googleapis.com",
	"drivemcp.googleapis.com",
].join(",")}`;

function Step({ title, children }: { readonly title: string; readonly children: ReactNode }) {
	return (
		<li>
			<b>{title}</b>
			<div>{children}</div>
		</li>
	);
}

const REACHED = [
	{ value: "address", label: "At an address" },
	{ value: "program", label: "A program on this computer" },
] as const;

/** An MCP server of the person's own, by its address or as a program. */
function Custom({ onClose, onMade }: { readonly onClose: () => void; readonly onMade: (app: string) => void }) {
	const { action, call } = useHubAction();
	const [name, setName] = useState("");
	const [reached, setReached] = useState<(typeof REACHED)[number]["value"]>("address");
	const [url, setUrl] = useState("");
	const [command, setCommand] = useState("");
	const [args, setArgs] = useState("");
	const [folder, setFolder] = useState("");
	const runs = reached === "program";
	const save = async (event: FormEvent) => {
		event.preventDefault();
		const server = runs ? { program: programOf(command, args, folder) } : { url: url.trim() };
		const made = await action.run((ctx) => call.connectApp({ app: "custom", name: name.trim(), ...server }, ctx));
		if (made.kind === "done") onMade(made.value.id);
	};
	return (
		<SheetFrame onClose={onClose} title="Another server">
			<form className={parts.form} onSubmit={(event) => void save(event)}>
				<div className={parts.field}>
					<span>Where it is</span>
					<Pick label="Where it is" onPick={setReached} options={REACHED} value={reached} />
				</div>
				<p className={parts.note}>
					{runs
						? "Pi starts it on this computer with everything you can reach there, so add only one you trust. No bot can use it until you choose which."
						: "Any service with an MCP server works, by its address."}
				</p>
				<Labelled label="Name">
					<Input autoFocus maxLength={60} onValueChange={(value) => setName(value)} value={name} />
				</Labelled>
				{runs ? (
					<>
						<Labelled label="Program" line="Its full path, or its name.">
							<Input
								autoCapitalize="none"
								maxLength={4096}
								onValueChange={(value) => setCommand(value)}
								placeholder="/home/me/bin/my-server"
								spellCheck={false}
								value={command}
							/>
						</Labelled>
						<Labelled
							label="Arguments, if any"
							line="One on each line. No passwords or keys: they are kept as written."
						>
							<TextArea
								autoCapitalize="none"
								onValueChange={(value) => setArgs(value)}
								rows={2}
								spellCheck={false}
								value={args}
							/>
						</Labelled>
						<Labelled label="Folder, if it needs one" line="Your home folder otherwise.">
							<Input
								autoCapitalize="none"
								maxLength={4096}
								onValueChange={(value) => setFolder(value)}
								spellCheck={false}
								value={folder}
							/>
						</Labelled>
					</>
				) : (
					<Labelled label="Address">
						<Input
							onValueChange={(value) => setUrl(value)}
							placeholder="https://mcp.example.com/mcp"
							type="url"
							value={url}
						/>
					</Labelled>
				)}
				<ErrorLine text={action.error} />
				<FormEnd
					act="Connect"
					disabled={name.trim() === "" || (runs ? command : url).trim() === ""}
					onCancel={onClose}
					pending={action.pending}
				/>
			</form>
		</SheetFrame>
	);
}

function programOf(command: string, args: string, folder: string): Program {
	const lines = args.split("\n").map((line) => line.trim());
	const at = folder.trim();
	return { command: command.trim(), args: lines.filter(Boolean), ...(at === "" ? {} : { folder: at }) };
}
