// The subscriptions a person already pays for, as something their bots think with. ChatGPT and Grok sign in through
// Pi itself. Claude and Google run in their maker's own program on Pi's machine (`plans.ts`): the same press installs
// it if need be and opens the maker's sign-in, and the code its page shows comes back here.

import { Button, Input, Link } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import {
	ConfirmSheet,
	DeleteIcon,
	ErrorLine,
	SheetFrame,
	type ThingSettingsProps,
	useAction,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { SignInPress } from "@earendil-works/pi-roam/v1/web/auth";
import {
	ModelPicker,
	ModelsRefreshedRow,
	ModelsRow,
	ProviderMark,
	useSessionModels,
} from "@earendil-works/pi-roam/v1/web/providers";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { RowClear } from "./block.tsx";
import styles from "./connect.module.css";
import { PLAN_KINDS } from "./contract.ts";
import { useHub, useHubAction } from "./hub-context.tsx";
import { LOGINS, type LoginId, type PLANS, type PlanId, type PlanState } from "./model.ts";
import { Labelled } from "./page-parts.tsx";
import parts from "./parts.module.css";
import { useTab } from "./tab.ts";

type Words = {
	readonly name: string;
	/** Whose logo it wears: pi-ai's name for the maker. */
	readonly mark: string;
	readonly line: string;
	readonly about: string;
};
const ONE = "A plan is for one person. Don’t let others use bots that run on yours.";
const PLAN_WORDS: Readonly<Record<PlanId, Words & { readonly program: string; readonly from: string }>> = {
	claude: {
		name: "Claude",
		mark: "anthropic",
		line: "Your Pro, Max or Team plan",
		program: "Claude Code",
		from: "claude.ai",
		about: `Runs Claude Code on the machine Pi is on, signed in as you. ${ONE}`,
	},
	antigravity: {
		name: "Google",
		mark: "google",
		line: "Gemini, on your Google plan",
		program: "Antigravity",
		from: "antigravity.google",
		about: `Runs the Antigravity CLI on the machine Pi is on, signed in as you. ${ONE}`,
	},
};
const LOGIN_WORDS: Readonly<Record<LoginId, Words>> = {
	"openai-codex": {
		name: LOGINS["openai-codex"],
		mark: "openai",
		line: "Your Plus, Pro or Team plan",
		about: `Pi signs in to OpenAI itself. ${ONE}`,
	},
	xai: { name: LOGINS.xai, mark: "xai", line: "Your SuperGrok or X plan", about: `Pi signs in to xAI itself. ${ONE}` },
};
const LOGIN_IDS = ["openai-codex", "xai"] as const;
const OAUTH = ["oauth"] as const;

function Mark({ words }: { readonly words: Words }) {
	const Kind = builtInKindOf(words.mark);
	return (
		<span className={styles.logo}>
			{Kind === undefined ? null : <ProviderMark kind={Kind.name} name={words.name} size="26px" />}
		</span>
	);
}

/** A thing kind's icon where Pi lists it. */
export const planIcon = (plan: PlanId) =>
	function PlanIcon() {
		return <ProviderMark kind={builtInKindOf(PLAN_WORDS[plan].mark)!.name} />;
	};

export function PlansPart() {
	const { call, action } = useHubAction();
	const [open, setOpen] = useState<PlanId | LoginId>();
	const { overlap } = action;
	const looked = useRef(false);
	useEffect(() => {
		if (looked.current) return;
		looked.current = true;
		void overlap((ctx) => call.lookAtPlans({}, ctx));
	}, [call, overlap]);
	return (
		<section>
			<h2 className={styles.group}>Your subscriptions</h2>
			<p className={styles.groupLine}>Let your bots think with a plan you already pay for.</p>
			<ul className={styles.grid} data-pairs="">
				<li>
					<PlanCard onClose={() => setOpen(undefined)} onOpen={setOpen} open={open === "claude"} plan="claude" />
				</li>
				<li>
					<LoginCard onOpen={setOpen} provider="openai-codex" />
				</li>
				<li>
					<PlanCard
						onClose={() => setOpen(undefined)}
						onOpen={setOpen}
						open={open === "antigravity"}
						plan="antigravity"
					/>
				</li>
				<li>
					<LoginCard onOpen={setOpen} provider="xai" />
				</li>
			</ul>
			{LOGIN_IDS.map((provider) =>
				open === provider ? (
					<LoginSheet key={provider} onClose={() => setOpen(undefined)} provider={provider} />
				) : null,
			)}
		</section>
	);
}

/** A subscription's card; a press on a connected one opens it. */
function Card({
	words,
	line,
	tone,
	onOpen,
	children,
}: {
	readonly words: Words;
	readonly line: string;
	readonly tone?: "waits" | "bad";
	readonly onOpen?: () => void;
	readonly children?: ReactNode;
}) {
	const inside = (
		<>
			<Mark words={words} />
			<div>
				<b>{words.name}</b>
				<p>{line}</p>
			</div>
			{children ?? <span />}
		</>
	);
	return onOpen === undefined ? (
		<div className={styles.card} data-tone={tone}>
			{inside}
		</div>
	) : (
		<button className={styles.card} data-tone={tone} onClick={onOpen} type="button">
			{inside}
		</button>
	);
}

const DOING: Readonly<Record<PlanState["doing"], string>> = {
	nothing: "",
	installing: "Installing",
	signingIn: "Waiting for you to sign in",
	finishing: "Connecting",
};

function PlanCard({
	plan,
	open,
	onOpen,
	onClose,
}: {
	readonly plan: PlanId;
	readonly open: boolean;
	readonly onOpen: (plan: PlanId) => void;
	readonly onClose: () => void;
}) {
	const words = PLAN_WORDS[plan];
	const state = useHub().data.plans[plan];
	const { action, call } = useHubAction();
	const tab = useTab();
	const link = state?.link ?? "";
	useEffect(() => {
		if (link !== "") tab.go(link);
	}, [link, tab]);
	const doing = state?.doing ?? "nothing";
	// A sign-in that isn't needed leaves an empty tab behind otherwise.
	useEffect(() => {
		if (doing === "finishing") return;
		if (doing === "nothing") tab.close();
	}, [doing, tab]);
	const connect = (way: "plan" | "key", again: boolean) => {
		// A tab opened later than the press is blocked; one that waits through an install is only in the way.
		if (again || state?.program === "signedOut") tab.open();
		onOpen(plan);
		void action
			.run((ctx) => call.connectPlan({ plan, way, again }, ctx))
			.then(({ kind }) => {
				if (kind !== "done") tab.close();
			});
	};
	const needs = state?.on === true && (state.program === "signedOut" || state.program === "missing");
	const busy = doing !== "nothing";
	const line = busy ? DOING[doing] : needs ? "Needs you to sign in again" : state?.on ? "Connected" : words.line;
	return (
		<>
			{state?.on === true || busy ? (
				<Card
					line={state?.on === true && !busy && !needs && state.detail !== "" ? `Connected, ${state.detail}` : line}
					onOpen={() => onOpen(plan)}
					tone={busy || needs ? "waits" : undefined}
					words={words}
				/>
			) : (
				<Card line={line} words={words}>
					<Button hierarchy="secondary" onClick={() => connect("plan", false)} pending={action.pending}>
						Connect
					</Button>
				</Card>
			)}
			{open && state !== undefined ? (
				<PlanSheet onClose={onClose} onConnect={connect} plan={plan} refused={action.error} state={state} />
			) : null}
		</>
	);
}

function PlanSheet({
	plan,
	state,
	refused,
	onConnect,
	onClose,
}: {
	readonly plan: PlanId;
	readonly state: PlanState;
	readonly refused: string | undefined;
	readonly onConnect: (way: "plan" | "key", again: boolean) => void;
	readonly onClose: () => void;
}) {
	const words = PLAN_WORDS[plan];
	const { call } = useHubAction();
	const { home } = useHub().data;
	const things = useThings(home as WorkspaceId, { kind: PLAN_KINDS[plan], from: "here" });
	const provider = things.kind === "ready" ? things.rows[0]?.thing : undefined;
	const idle = state.doing === "nothing";
	const signedIn = state.program !== "signedOut" && state.program !== "missing";
	const ready = state.on && idle && signedIn;
	return (
		<Sheet
			line={ready ? state.detail : idle ? "Not connected" : DOING[state.doing]}
			onClose={onClose}
			ready={ready}
			remove={state.on ? (ctx) => call.disconnectPlan({ plan }, ctx) : undefined}
			removed={`Your bots stop thinking with it. ${words.program} stays on the machine, signed in.`}
			words={words}
		>
			{state.doing === "installing" ? (
				<p className={parts.note}>
					Getting {words.program} from {words.from}, once. This can take a minute.
				</p>
			) : null}
			{state.doing === "signingIn" ? <Code link={state.link} plan={plan} words={words} /> : null}
			<ErrorLine text={refused ?? (state.problem === "" ? undefined : state.problem)} />
			{ready && provider !== undefined ? <Everyone provider={provider} /> : null}
			{idle && !ready ? (
				<div className={styles.signIn}>
					<Button hierarchy="primary" onClick={() => onConnect("plan", state.on)}>
						Sign in to {words.name}
					</Button>
				</div>
			) : null}
			{idle && (plan === "claude" || ready) ? (
				<div className={styles.ways}>
					{ready ? (
						<Button density="compact" hierarchy="tertiary" onClick={() => onConnect("plan", true)}>
							Use another account
						</Button>
					) : null}
					{plan === "claude" ? (
						<Button density="compact" hierarchy="tertiary" onClick={() => onConnect("key", true)}>
							Pay by use with an Anthropic Console account
						</Button>
					) : null}
				</div>
			) : null}
		</Sheet>
	);
}

/** The maker's page is open in another tab; the code it ends with comes back here. */
function Code({ plan, link, words }: { readonly plan: PlanId; readonly link: string; readonly words: Words }) {
	const { action, call } = useHubAction();
	const [code, setCode] = useState("");
	const [sent, setSent] = useState(false);
	const { problem } = useHub().data.plans[plan] ?? { problem: "" };
	const send = async (event: FormEvent) => {
		event.preventDefault();
		const done = await action.run((ctx) => call.finishPlan({ plan, code: code.trim() }, ctx));
		setSent(done.kind === "done");
	};
	if (link === "") return <p className={parts.note}>Asking {words.name} for its sign-in page.</p>;
	return (
		<form className={parts.form} onSubmit={(event) => void send(event)}>
			<p className={parts.note}>
				Sign in on the page that opened, then paste the code it shows you.{" "}
				<Link href={link} rel="noreferrer" target="_blank">
					Open the page
				</Link>
			</p>
			<Labelled label="Code">
				<Input
					autoComplete="off"
					autoFocus
					onValueChange={(value) => {
						setCode(value);
						setSent(false);
					}}
					value={code}
				/>
			</Labelled>
			<ErrorLine text={action.error} />
			<div className={parts.formEnd}>
				<Button hierarchy="secondary" onClick={() => void action.overlap((ctx) => call.cancelPlan({ plan }, ctx))}>
					Cancel
				</Button>
				<Button
					disabled={code.trim() === ""}
					hierarchy="primary"
					pending={action.pending || (sent && problem === "")}
					type="submit"
				>
					Finish
				</Button>
			</div>
		</form>
	);
}

/** The sign-in Pi holds for a maker, wherever above the bots it was made. */
function useLogin(provider: LoginId) {
	const { home } = useHub().data;
	const things = useThings(home as WorkspaceId, { kind: builtInKindOf(provider)! });
	const rows = things.kind === "ready" ? things.rows : [];
	const own = rows.find((row) => row.from === null || row.from === home);
	return { ready: things.kind === "ready", thing: (own ?? rows[0])?.thing, own: own !== undefined };
}

function LoginCard({ provider, onOpen }: { readonly provider: LoginId; readonly onOpen: (provider: LoginId) => void }) {
	const words = LOGIN_WORDS[provider];
	const { ready, thing } = useLogin(provider);
	const { action, call } = useHubAction();
	if (thing !== undefined) return <Card line="Connected" onOpen={() => onOpen(provider)} words={words} />;
	if (!ready) return <Card line={words.line} words={words} />;
	return (
		<div className={styles.press}>
			<SignInPress
				flow={flowOf(builtInKindOf(provider)!)}
				methods={OAUTH}
				name={words.name}
				onDone={(attempt) => {
					void action
						.run((ctx) => call.connectLogin({ provider, attempt }, ctx))
						.then(({ kind }) => {
							if (kind === "done") onOpen(provider);
						});
				}}
			>
				{(press) => {
					switch (press.kind) {
						case "none":
							return <Card line={press.why} tone="bad" words={words} />;
						case "waiting":
							return (
								<Card line="Waiting for you to sign in" tone="waits" words={words}>
									<Button hierarchy="secondary" onClick={press.cancel}>
										Cancel
									</Button>
								</Card>
							);
						case "loading":
						case "done":
							return <Card line={press.kind === "done" ? "Connecting" : words.line} words={words} />;
						case "rest":
						case "choosing":
							return (
								<Card line={words.line} words={words}>
									<Button
										hierarchy="secondary"
										onClick={press.kind === "rest" ? press.start : press.cancel}
										pending={press.kind === "rest" && press.pending}
									>
										Connect
									</Button>
								</Card>
							);
					}
				}}
			</SignInPress>
			<ErrorLine text={action.error} />
		</div>
	);
}

function LoginSheet({ provider, onClose }: { readonly provider: LoginId; readonly onClose: () => void }) {
	const { call } = useHubAction();
	const { thing, own } = useLogin(provider);
	return (
		<Sheet
			line={LOGIN_WORDS[provider].line}
			onClose={onClose}
			ready
			remove={own ? (ctx) => call.disconnectLogin({ provider }, ctx) : undefined}
			removed="Its sign-in is forgotten and your bots stop thinking with it."
			words={LOGIN_WORDS[provider]}
		>
			{own ? null : <p className={parts.note}>Signed in for all of Pi, under Pi’s own settings.</p>}
			{thing === undefined ? null : <Everyone provider={thing} />}
		</Sheet>
	);
}

type Remove = Parameters<typeof ConfirmSheet>[0]["onConfirm"];

function Sheet({
	words,
	line,
	ready,
	remove,
	removed,
	onClose,
	children,
}: {
	readonly words: Words;
	readonly line: string;
	readonly ready: boolean;
	readonly remove: ((ctx: Parameters<Remove>[0]) => Promise<unknown>) | undefined;
	readonly removed: string;
	readonly onClose: () => void;
	readonly children: ReactNode;
}) {
	const [removes, setRemoves] = useState(false);
	return (
		<SheetFrame onClose={onClose} title={words.name}>
			<div className={parts.form}>
				<div className={styles.detailHead}>
					<Mark words={words} />
					<div>
						<b>{ready ? "Connected" : words.line}</b>
						{line === "" ? null : <p data-tone={ready ? "good" : "waits"}>{line}</p>}
					</div>
					{ready ? <RowClear tint="green" /> : null}
				</div>
				{children}
				<p className={parts.note}>{words.about}</p>
				<div className={parts.formEnd}>
					{remove === undefined ? null : (
						<Button
							hierarchy="tertiary"
							iconStart={<DeleteIcon />}
							onClick={() => setRemoves(true)}
							semantic="negative"
						>
							Disconnect
						</Button>
					)}
					<Button hierarchy={ready ? "primary" : "secondary"} onClick={onClose}>
						{ready ? "Done" : "Close"}
					</Button>
				</div>
			</div>
			{removes && remove !== undefined ? (
				<ConfirmSheet
					act="Disconnect"
					onClose={() => setRemoves(false)}
					onConfirm={async (ctx) => {
						await remove(ctx);
						onClose();
					}}
					text={removed}
					title={`Disconnect ${words.name}?`}
				/>
			) : null}
		</SheetFrame>
	);
}

/** Has every bot think with one of a provider's models, but those with a model of their own. */
function Everyone({ provider }: { readonly provider: string }) {
	const { home, settings } = useHub().data;
	const { action, call } = useHubAction();
	const models = useSessionModels(home as WorkspaceId, "new");
	const rows = models.kind === "ready" ? models.rows.filter((row) => row.provider === provider) : undefined;
	const { model } = settings.defaults;
	return (
		<div className={styles.everyone}>
			<div>
				<b>What your bots think with</b>
				<p className={parts.note}>
					{model !== null && model.provider !== provider
						? "They use another model now. Pick one to switch them all."
						: "A bot can have a model of its own, under its settings."}
				</p>
			</div>
			<ModelPicker
				models={rows}
				onChange={(chosen) =>
					void action.overlap((ctx) =>
						call.setSettings({ ...settings, defaults: { ...settings.defaults, model: chosen } }, ctx),
					)
				}
				value={model?.provider === provider ? model : null}
			/>
			<ErrorLine text={action.error} />
		</div>
	);
}

/** What a plan's settings read in Pi's own Settings. */
export const PLAN_READ = ["info", "models", "modelsRefreshedAt"] as const;

export function PlanSettings({
	held,
	readOnly,
}: ThingSettingsProps<(typeof PLAN_KINDS)[(typeof PLANS)[number]], typeof PLAN_READ>) {
	const { info, models, modelsRefreshedAt } = held.data;
	const refresh = readOnly ? undefined : held.can.manage?.refreshModels;
	const refreshing = useAction(held.can.manage);
	return (
		<>
			<ModelsRow models={models.rows} providerName={info.providerName} />
			<ModelsRefreshedRow
				refresh={
					refresh === undefined
						? undefined
						: { run: () => void refreshing.run((ctx) => refresh({}, ctx)), pending: refreshing.pending }
				}
				refreshedAt={modelsRefreshedAt}
			/>
			<ErrorLine text={refreshing.error} />
		</>
	);
}
