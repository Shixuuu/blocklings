// A bot: its head with its pages, and its chat, which is Pi Roam's own transcript and composer. Beside the chat, one
// thing at a time: its computer, a helper at work, or something it made.

import { IconButton, Menu, Notice } from "@earendil-works/elanor-react";
import { type SessionId, sessionOf, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, SessionPresence } from "@earendil-works/pi-roam/v1/sessions";
import {
	CalendarMonthIcon,
	ChatBubbleIcon as ChatIcon,
	CloseIcon,
	ComputerIcon,
	ConfirmSheet,
	ErrorLine,
	HostedView,
	MemoryIcon,
	MoreHorizIcon,
	NotAvailable,
	type OnPiece,
	RestartAltIcon,
	SettingsIcon,
	type SidePartToken,
	useHeld,
	useMessageText,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { ConversationCommands, SubagentsBar } from "@earendil-works/pi-roam/v1/web/subagents";
import {
	AttachDrop,
	OpenConversationProvider,
	SessionCommands,
	SessionComposer,
	type SessionComposerHandle,
	SessionParts,
	type SessionSide,
	SessionSideProvider,
	Transcript,
	TranscriptDock,
	useMarkRead,
} from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type CSSProperties,
	type Dispatch,
	type ReactNode,
	type SetStateAction,
	useCallback,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import { Asking } from "./asking.tsx";
import { Block, TurningBlock } from "./block.tsx";
import styles from "./bot.module.css";
import { BotLetters } from "./bot-letters.tsx";
import { BotSettingsPage } from "./bot-settings.tsx";
import { ComputerPanel } from "./computer-panel.tsx";
import { computerOf, isChief, useDoing, useHub, useHubAction } from "./hub-context.tsx";
import { MemoryPage } from "./memory-page.tsx";
import type { Bot } from "./model.ts";
import { Back, ChiefMark } from "./page-parts.tsx";
import { useReply } from "./reply.ts";
import { type BotTab, useSpotHref } from "./route.ts";
import { RoutinesPage } from "./routines-page.tsx";
import { SettledSides } from "./settled-sides.tsx";

/** What stands beside the chat. */
export type Beside =
	| { readonly kind: "computer" }
	| { readonly kind: "helper"; readonly conversation: ConversationKey }
	| { readonly kind: "thing"; readonly thing: ThingId }
	/** A side view of Pi's or a plugin's (`SessionParts`): the steps of a run, an open file. */
	| {
			readonly kind: "part";
			readonly part: string;
			readonly piece: readonly string[];
			/** The helper it was opened from, there again once it is closed. */
			readonly over: Beside | undefined;
	  };

const TABS = [
	{ tab: "chat", label: "Chat", icon: ChatIcon },
	{ tab: "memory", label: "Memory", icon: MemoryIcon },
	{ tab: "routines", label: "Routines", icon: CalendarMonthIcon },
	{ tab: "settings", label: "Settings", icon: SettingsIcon },
] as const satisfies readonly { readonly tab: BotTab; readonly label: string; readonly icon: unknown }[];

export function BotScreen({ bot, tab }: { readonly bot: Bot; readonly tab: BotTab }) {
	const hub = useHub();
	const href = useSpotHref();
	const { action, call } = useHubAction();
	const [beside, setBeside] = useState<Beside>();
	const [freshens, setFreshens] = useState(false);
	const computer = computerOf(hub, bot.id);
	const doing = useDoing(bot, computer);
	const up = computer.state === "awake" || computer.state === "held";
	const asked = computer.asks !== "";
	const chatSpot = { kind: "bot", bot: bot.id, tab: "chat" } as const;
	useEffect(() => {
		if (asked) setBeside({ kind: "computer" });
	}, [asked]);
	return (
		<div className={styles.bot} data-tint={bot.tint}>
			<TitleBarTitle title="Bots" />
			<div className={styles.top}>
				<header className={styles.head}>
					{/* From one of its other pages, back is to its chat. */}
					<Back {...(tab === "chat" ? {} : { to: { label: "Chat", spot: chatSpot } })} />
					<TurningBlock cell={11} mood={doing.mood} piece={bot.piece} tint={bot.tint} />
					<div className={styles.who}>
						<h1>
							{bot.name}
							{isChief(hub, bot.id) ? <ChiefMark /> : null}
						</h1>
						<p>{tab === "chat" ? doing.words : TABS.find((one) => one.tab === tab)?.label}</p>
					</div>
					<div className={styles.acts}>
						{tab === "chat" ? (
							<IconButton
								aria-label="Computer"
								aria-pressed={beside?.kind === "computer"}
								className={styles.computerButton}
								data-up={up ? "" : undefined}
								hierarchy="tertiary"
								onClick={() => setBeside(beside?.kind === "computer" ? undefined : { kind: "computer" })}
								title={up ? "Its computer is on" : "Its computer"}
							>
								<ComputerIcon />
							</IconButton>
						) : null}
						<Menu.Root>
							<Menu.Trigger render={<IconButton aria-label="More" hierarchy="tertiary" />}>
								<MoreHorizIcon />
							</Menu.Trigger>
							<Menu.Portal>
								<Menu.Positioner align="end" sideOffset={4}>
									<Menu.Popup>
										{TABS.map((one) => (
											<Menu.LinkItem
												aria-current={one.tab === tab ? "page" : undefined}
												closeOnClick
												href={href({ kind: "bot", bot: bot.id, tab: one.tab })}
												icon={<one.icon />}
												key={one.tab}
											>
												{one.label}
											</Menu.LinkItem>
										))}
										<Menu.Item icon={<RestartAltIcon />} onClick={() => setFreshens(true)}>
											Start fresh
										</Menu.Item>
									</Menu.Popup>
								</Menu.Positioner>
							</Menu.Portal>
						</Menu.Root>
					</div>
				</header>
			</div>
			<ErrorLine text={action.error} />
			{tab === "chat" ? (
				<Chat asking={[bot.background]} beside={beside} bot={bot} onBeside={setBeside} session={bot.session} />
			) : (
				<div className={styles.scroll} data-tab>
					{tab === "memory" ? (
						<>
							<MemoryPage bot={bot} />
							<SettledSides bot={bot} />
						</>
					) : null}
					{tab === "routines" ? <RoutinesPage bot={bot} /> : null}
					{tab === "settings" ? <BotSettingsPage bot={bot} /> : null}
				</div>
			)}
			{freshens ? (
				<ConfirmSheet
					act="Start fresh"
					danger={false}
					onClose={() => setFreshens(false)}
					onConfirm={(ctx) => call.startFresh({ id: bot.id }, ctx)}
					text={`${bot.name} saves what matters to its memory, then carries on with an empty mind. The chat stays here for you to read.`}
					title="Start fresh?"
				/>
			) : null}
		</div>
	);
}

const NO_READ = [] as const;

/** A chat of a bot's, its main one or a side chat, with what stands beside it. */
export function Chat({
	bot,
	session: at,
	asking,
	instead,
	beside,
	onBeside,
}: {
	readonly bot: Bot;
	readonly session: string;
	/** Its sessions no chat shows, whose questions show here. */
	readonly asking: readonly string[];
	/** What stands in the composer's place. */
	readonly instead?: ReactNode;
	readonly beside: Beside | undefined;
	readonly onBeside: Dispatch<SetStateAction<Beside | undefined>>;
}) {
	const session = sessionOf(at as WorkspaceId);
	const area = useId();
	const composer = useRef<SessionComposerHandle>(null);
	const body = useRef<HTMLDivElement>(null);
	const hold = useMainConversation(session);
	const main = hold.kind === "ready" ? hold.main : undefined;
	const { onShown, error } = useMarkRead(session);
	useHeld(SessionPresence, { session }, NO_READ);
	const feed = useHeld(AgentConversation, main === undefined ? undefined : { session, conversation: main }, NO_READ);
	const writes = feed.kind === "ready" && feed.held.can.send !== undefined;
	useReply(bot.id, writes && instead === undefined, body, composer);
	const parts = useRegistry(SessionParts);
	const side = useMemo<SessionSide>(
		() => ({
			area,
			open: (target: SidePartToken<unknown> | ThingId, value?: unknown) => {
				if (typeof target === "string") return onBeside({ kind: "thing", thing: target });
				const entry = parts?.find((one) => one.slot === "side" && one.part === target.part);
				if (entry?.slot !== "side") return;
				const piece = entry.pieceOf(value);
				onBeside((now) => {
					const over = now?.kind === "part" ? now.over : now?.kind === "helper" ? now : undefined;
					return { kind: "part", part: entry.part, piece, over };
				});
			},
		}),
		[area, onBeside, parts],
	);
	const open = useCallback(
		(conversation: ConversationKey) => onBeside(conversation === main ? undefined : { kind: "helper", conversation }),
		[main, onBeside],
	);
	return (
		<SessionSideProvider value={side}>
			<OpenConversationProvider value={open}>
				<div className={styles.body} data-beside={beside === undefined ? undefined : ""} ref={body}>
					<div className={styles.chat} style={{ "--ask": JSON.stringify(`Message ${bot.name}`) } as CSSProperties}>
						<AttachDrop to={composer}>
							<div className={styles.column}>
								{error === undefined ? null : (
									<Notice.Root semantic="warning">
										<Notice.Icon />
										<Notice.Title>{error}</Notice.Title>
									</Notice.Root>
								)}
								{hold.kind === "failed" ? <ErrorLine text={hold.error} /> : null}
								{hold.kind === "unavailable" ? <NotAvailable /> : null}
								<BotLetters>
									<Transcript
										conversation={main}
										onPickModel={writes ? () => composer.current?.pickModel() : undefined}
										onQuote={writes ? (quote) => composer.current?.quote(quote) : undefined}
										onShown={onShown}
										session={session}
									/>
								</BotLetters>
								<TranscriptDock>
									<Asking sessions={asking} />
									<SubagentsBar session={session} />
									{instead !== undefined ? (
										instead
									) : writes && main !== undefined ? (
										<SessionComposer conversation={main} key={main} ref={composer} session={session} />
									) : null}
								</TranscriptDock>
							</div>
						</AttachDrop>
					</div>
					{beside === undefined ? null : (
						<aside aria-label="Beside the chat" className={styles.beside}>
							<BesideView
								beside={beside}
								bot={bot}
								main={main}
								onBeside={onBeside}
								onClose={() => onBeside(beside.kind === "part" ? beside.over : undefined)}
								session={session}
							/>
						</aside>
					)}
					<ConversationCommands session={session} />
					{main === undefined ? null : <SessionCommands conversation={main} session={session} />}
				</div>
			</OpenConversationProvider>
		</SessionSideProvider>
	);
}

function BesideView({
	bot,
	beside,
	main,
	session,
	onBeside,
	onClose,
}: {
	readonly bot: Bot;
	readonly beside: Beside;
	readonly main: ConversationKey | undefined;
	readonly session: SessionId;
	readonly onBeside: (beside: Beside) => void;
	readonly onClose: () => void;
}) {
	switch (beside.kind) {
		case "computer":
			return (
				<>
					<BesideHead bot={bot} onClose={onClose} title={`${bot.name}’s computer`} />
					<ComputerPanel bot={bot} />
				</>
			);
		case "helper":
			return (
				<>
					<BesideHead bot={bot} onClose={onClose} title="Helper" />
					<Transcript conversation={beside.conversation} key={beside.conversation} session={session} />
				</>
			);
		case "thing":
			return (
				<>
					<BesideHead bot={bot} onClose={onClose} title="From the chat" />
					<div className={styles.scroll}>
						<HostedView
							onPiece={() => undefined}
							piece={[]}
							target={{ kind: "thing", workspace: session, thing: beside.thing }}
						/>
					</div>
				</>
			);
		case "part":
			return main === undefined ? null : (
				<PartView
					bot={bot}
					conversation={main}
					onClose={onClose}
					onPiece={(piece) => onBeside({ ...beside, piece })}
					part={beside.part}
					piece={beside.piece}
					session={session}
				/>
			);
	}
}

/** A side view of Pi's or a plugin's, in this pane in place of the coding app's area. */
function PartView({
	bot,
	part,
	piece,
	session,
	conversation,
	onPiece,
	onClose,
}: {
	readonly bot: Bot;
	readonly part: string;
	readonly piece: readonly string[];
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly onPiece: OnPiece;
	readonly onClose: () => void;
}) {
	const text = useMessageText();
	const entry = useRegistry(SessionParts)?.find((one) => one.slot === "side" && one.part === part);
	if (entry?.slot !== "side") return <BesideHead bot={bot} onClose={onClose} title="From the chat" />;
	return (
		<>
			<BesideHead bot={bot} onClose={onClose} title={entry.tabTitle(piece) ?? text(entry.title)} />
			<div className={styles.part}>
				<entry.component conversation={conversation} onPiece={onPiece} piece={piece} session={session} />
			</div>
		</>
	);
}

function BesideHead({
	bot,
	title,
	onClose,
}: {
	readonly bot: Bot;
	readonly title: ReactNode;
	readonly onClose: () => void;
}) {
	return (
		<header className={styles.besideHead}>
			<Block cell={5} piece={bot.piece} still tint={bot.tint} />
			<h2>{title}</h2>
			<IconButton aria-label="Close" hierarchy="tertiary" onClick={onClose}>
				<CloseIcon />
			</IconButton>
		</header>
	);
}
