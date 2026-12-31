// The Bots app: the roster beside whatever the address names. A small window shows one of the two at a
// time.

import { Notice, Sidebar } from "@earendil-works/elanor-react";
import {
	AddIcon,
	type AppProps,
	AppsIcon,
	CalendarMonthIcon,
	ErrorLine,
	GroupIcon,
	HostedView,
	InboxIcon,
	NotAvailable,
	PlugConnectIcon,
	SettingsIcon,
	useAction,
	useHeld,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle, useChrome } from "@earendil-works/pi-roam/v1/web/chrome";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertsOffer } from "./alerts/offer.tsx";
import styles from "./app.module.css";
import { Block, Falling } from "./block.tsx";
import { BotScreen } from "./bot-screen.tsx";
import { ConnectScreen } from "./connect.tsx";
import { Hub } from "./contract.ts";
import { usePanes } from "./fold/here.ts";
import {
	AsksContext,
	atWorkFor,
	botsOf,
	computerOf,
	HUB_READ,
	HubContext,
	type HubHeld,
	isChief,
	lineOf,
	useAsks,
	useAtWork,
	useDoing,
	useHub,
} from "./hub-context.tsx";
import { InboxContext, useInbox, useWaiting } from "./inbox.ts";
import { InboxScreen } from "./inbox-screen.tsx";
import { useLinksOutside } from "./links-outside.ts";
import type { Bot, Room } from "./model.ts";
import { NewBot } from "./new-bot.tsx";
import { ChiefMark, Page } from "./page-parts.tsx";
import { previewOf } from "./preview.ts";
import { NewRoom, RoomScreen } from "./room-screen.tsx";
import { type Spot, START, spotOfChat, useSpotHref } from "./route.ts";
import { AutomationsScreen } from "./routines-page.tsx";
import { SettingsScreen } from "./settings-screen.tsx";
import { NewSide, SideRows } from "./side-rows.tsx";
import { SideScreen } from "./side-screen.tsx";
import { SpaceScreen, SpacesScreen } from "./spaces-screen.tsx";
import { StartScreen } from "./start-screen.tsx";
import boardStyles from "./tasks/board.module.css";
import { Board } from "./tasks/board.tsx";
import { BoardScreen } from "./tasks/pages.tsx";
import { chatAt } from "./turns.ts";

export function BotsAppView({ route, focus }: AppProps<Spot>) {
	const hold = useHeld(Hub, {}, HUB_READ);
	const asks = useAsks();
	const inbox = useInbox();
	// A phone's bot chat has its own head alone.
	const [bare, setBare] = useState(false);
	useChrome(!bare);
	switch (hold.kind) {
		case "loading":
			return (
				<div className={styles.app}>
					<div className={styles.loading}>
						<Falling />
						<p className={styles.slow}>This takes longer than it should. Restarting Pi usually helps.</p>
					</div>
				</div>
			);
		case "unavailable":
			return (
				<div className={styles.app}>
					<div className={styles.loading}>
						<p>Only this Pi's owner can see the bots.</p>
					</div>
				</div>
			);
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return (
				<HubContext.Provider value={hold.held}>
					<AsksContext.Provider value={asks}>
						<InboxContext.Provider value={inbox}>
							<Frame focus={focus} onBare={setBare} route={route} />
						</InboxContext.Provider>
					</AsksContext.Provider>
				</HubContext.Provider>
			);
	}
}

function Frame({
	route,
	focus,
	onBare,
}: Pick<AppProps<Spot>, "focus" | "route"> & { readonly onBare: (bare: boolean) => void }) {
	const hub = useHub();
	const panes = usePanes();
	const opened = useOpened(hub);
	useLinksOutside();
	const spot = spotOf(route.value, focus, hub);
	const atList = spot?.kind === "start" && !panes && hub.data.bots.rows.length > 0;
	const roster = <Roster atList={atList} spot={spot} />;
	const bare = !panes && (spot?.kind === "bot" || spot?.kind === "side");
	useLayoutEffect(() => onBare(bare), [bare, onBare]);
	return (
		<div
			className={styles.app}
			data-bare={bare ? "" : undefined}
			data-playful={hub.data.settings.playful ? "" : undefined}
		>
			{panes ? roster : null}
			<div className={styles.main}>
				{opened === undefined ? null : (
					<Notice.Root className={styles.notice} semantic="warning">
						<Notice.Icon />
						<Notice.Title>{opened}</Notice.Title>
					</Notice.Root>
				)}
				{spot?.kind === "start" ? <AlertsOffer /> : null}
				{atList ? (
					<>
						<TitleBarTitle title="Bots" />
						{roster}
					</>
				) : spot === undefined && focus !== null ? (
					<div className={styles.page}>
						<HostedView onPiece={() => undefined} piece={[]} target={focus} />
					</div>
				) : (
					<Screen spot={spot ?? START} />
				)}
			</div>
		</div>
	);
}

/** Makes what the section needs, once a visit; a refusal's words. */
function useOpened(hub: HubHeld): string | undefined {
	const action = useAction(hub);
	const asked = useRef(false);
	useEffect(() => {
		if (asked.current) return;
		asked.current = true;
		void action.run((ctx) => hub.plain.open({}, ctx));
	}, [action, hub]);
	return action.error;
}

/** What to show: the address's own words, else the bot whose place it names; `undefined`: something else's. */
function spotOf(value: Spot, focus: AppProps["focus"], hub: HubHeld): Spot | undefined {
	if (value.kind !== "start" || focus === null) return value;
	if (focus.kind !== "workspace") return undefined;
	const { workspace } = focus;
	const at = chatAt({ bots: hub.data.bots.rows, sides: hub.data.sides.rows }, workspace);
	if (at !== undefined) return spotOfChat(at);
	return workspace === hub.data.home ? START : undefined;
}

function Screen({ spot }: { readonly spot: Spot }) {
	const hub = useHub();
	switch (spot.kind) {
		case "start":
			return <StartScreen />;
		case "new":
			return <NewBot />;
		case "bot": {
			const bot = hub.data.bots.rows.find((other) => other.id === spot.bot);
			return bot === undefined ? <Gone /> : <BotScreen bot={bot} key={bot.id} tab={spot.tab} />;
		}
		case "side": {
			const side = hub.data.sides.rows.find((other) => other.id === spot.side);
			const bot = hub.data.bots.rows.find((other) => other.id === side?.bot);
			return side === undefined || bot === undefined ? <Gone /> : <SideScreen bot={bot} key={side.id} side={side} />;
		}
		case "room": {
			const room = hub.data.rooms.rows.find((other) => other.id === spot.room);
			return room === undefined ? <Gone /> : <RoomScreen key={room.id} room={room} />;
		}
		case "inbox":
			return <InboxScreen request={spot.request} />;
		case "tasks":
		case "goals":
			return <BoardScreen tab={spot.kind} />;
		case "spaces":
			return <SpacesScreen />;
		case "space": {
			const space = hub.data.spaces.rows.find((other) => other.id === spot.space);
			return space === undefined ? <Gone /> : <SpaceScreen key={space.id} space={space} />;
		}
		case "automations":
			return <AutomationsScreen />;
		case "apps":
			return <ConnectScreen />;
		case "settings":
			return <SettingsScreen />;
	}
}

function Gone() {
	return (
		<Page title="Bots">
			<NotAvailable />
		</Page>
	);
}

/** Every bot and room, with the section's pages at its foot. */
function Roster({
	spot,
	atList,
}: {
	readonly spot: Spot | undefined;
	/** It is the main page itself, as on a phone: the board is on top. */
	readonly atList: boolean;
}) {
	const hub = useHub();
	const href = useSpotHref();
	const [makesRoom, setMakesRoom] = useState(false);
	const bots = botsOf(hub);
	const rooms = hub.data.rooms.rows.toSorted((a, b) => b.last.at - a.last.at);
	const here = (...kinds: Spot["kind"][]) =>
		spot !== undefined && kinds.includes(spot.kind) ? ("page" as const) : undefined;
	const waiting = useWaiting(hub);
	return (
		<Sidebar.Root className={styles.roster} render={<aside aria-label="Bots" />}>
			<Sidebar.Content>
				<nav className={styles.rosterNav}>
					{atList ? (
						<div className={boardStyles.atList}>
							<Board />
						</div>
					) : null}
					<a aria-current={here("new")} className={styles.action} href={href({ kind: "new" })}>
						<AddIcon />
						New bot
					</a>
					{bots.length < 2 ? null : (
						<button className={styles.action} onClick={() => setMakesRoom(true)} type="button">
							<GroupIcon />
							New group chat
						</button>
					)}
					<a aria-current={here("inbox")} className={styles.action} href={href({ kind: "inbox" })}>
						<InboxIcon />
						Inbox
						{waiting === 0 ? null : <span className={styles.count}>{waiting}</span>}
					</a>
					<a aria-current={here("spaces", "space")} className={styles.action} href={href({ kind: "spaces" })}>
						<AppsIcon />
						Spaces
					</a>
					<a aria-current={here("automations")} className={styles.action} href={href({ kind: "automations" })}>
						<CalendarMonthIcon />
						Automations
					</a>
					{rooms.length === 0 ? null : <h2>Group chats</h2>}
					<ul>
						{rooms.map((room) => (
							<li key={room.id}>
								<RoomRow current={spot?.kind === "room" && spot.room === room.id} room={room} />
							</li>
						))}
					</ul>
					{bots.length === 0 ? null : <h2>Bots</h2>}
					<ul>
						{bots.map((bot) => (
							<li className={styles.withSides} key={bot.id}>
								<BotRow bot={bot} current={spot?.kind === "bot" && spot.bot === bot.id} />
								<NewSide bot={bot} />
								<SideRows bot={bot} current={spot?.kind === "side" ? spot.side : undefined} />
							</li>
						))}
					</ul>
				</nav>
			</Sidebar.Content>
			<Sidebar.Footer>
				<div className={styles.foot}>
					<a aria-current={here("apps")} className={styles.footLink} href={href({ kind: "apps" })}>
						<PlugConnectIcon />
						Connectors
					</a>
					<a
						aria-current={here("settings")}
						aria-label="Bot settings"
						className={styles.footLink}
						href={href({ kind: "settings" })}
						title="Bot settings"
					>
						<SettingsIcon />
					</a>
				</div>
			</Sidebar.Footer>
			{makesRoom ? <NewRoom onClose={() => setMakesRoom(false)} /> : null}
		</Sidebar.Root>
	);
}

function BotRow({ bot, current }: { readonly bot: Bot; readonly current: boolean }) {
	const hub = useHub();
	const href = useSpotHref();
	const doing = useDoing(bot, computerOf(hub, bot.id));
	// At rest it shows what was said last, not what the bot is for.
	const words = doing.mood === "idle" ? lineOf(hub, bot.session) || "Ready" : doing.words;
	return (
		<a
			aria-current={current ? "page" : undefined}
			className={styles.row}
			data-mood={doing.mood}
			data-tint={bot.tint}
			href={href({ kind: "bot", bot: bot.id, tab: "chat" })}
		>
			<span className={styles.rowArt}>
				<Block cell={8} mood={doing.mood} piece={bot.piece} tint={bot.tint} />
			</span>
			<span className={styles.rowWords}>
				<b>
					{bot.name}
					{isChief(hub, bot.id) ? <ChiefMark /> : null}
				</b>
				<small>{words}</small>
			</span>
			{doing.unread ? <i aria-hidden="true" className={styles.asks} /> : null}
		</a>
	);
}

function RoomRow({ room, current }: { readonly room: Room; readonly current: boolean }) {
	const hub = useHub();
	const href = useSpotHref();
	const asks = useContext(AsksContext);
	const members = room.members.flatMap(({ bot }) => hub.data.bots.rows.find((other) => other.id === bot) ?? []);
	const waiting = atWorkFor(hub, room).some(({ session }) => asks.has(session));
	const talks = [...useAtWork(room).values()].includes("working");
	const doing = waiting ? "Waiting for you" : talks ? "Talking" : room.last.text;
	return (
		<a
			aria-current={current ? "page" : undefined}
			className={styles.row}
			href={href({ kind: "room", room: room.id })}
		>
			<span className={styles.rowArt}>
				{members.slice(0, 2).map((bot) => (
					<Block cell={5} key={bot.id} piece={bot.piece} still tint={bot.tint} />
				))}
			</span>
			<span className={styles.rowWords}>
				<b>{room.name}</b>
				<small>{previewOf(doing) || members.map(({ name }) => name).join(", ")}</small>
			</span>
			{waiting ? <i aria-hidden="true" className={styles.asks} /> : null}
		</a>
	);
}
