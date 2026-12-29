// The Inbox within Bots: everything that waits for the person, from bots and from the rest of Pi, and one question with
// its form. The forms and answers are Pi Roam's own, so what is answered here is answered everywhere.

import { Button, Link } from "@earendil-works/elanor-react";
import type { RequestId, RequestView } from "@earendil-works/pi-roam/v1";
import { AddIcon, ErrorLine, InboxIcon, RequestSheet, useRequest } from "@earendil-works/pi-roam/v1/web";
import { useContext } from "react";
import { Block } from "./block.tsx";
import { useHub } from "./hub-context.tsx";
import styles from "./inbox.module.css";
import { askingBots, InboxContext } from "./inbox.ts";
import type { Bot } from "./model.ts";
import { Page } from "./page-parts.tsx";
import parts from "./parts.module.css";
import { spotOfChat, useSpotHref } from "./route.ts";
import { chatAt } from "./turns.ts";
import { canPin, pinWidget } from "./widgets/phone.ts";
import { momentWords } from "./words.ts";

export function InboxScreen({ request }: { readonly request: string | undefined }) {
	return request === undefined ? <Waiting /> : <One key={request} request={request as RequestId} />;
}

function Waiting() {
	const hub = useHub();
	const href = useSpotHref();
	const inbox = useContext(InboxContext);
	const asking = askingBots(hub);
	const none = inbox.waiting.length === 0 && asking.length === 0;
	return (
		<Page
			end={
				canPin() ? (
					<Button hierarchy="secondary" iconStart={<AddIcon />} onClick={() => pinWidget({ kind: "inbox" })}>
						Add widget
					</Button>
				) : undefined
			}
			line="What your bots and your other conversations need from you."
			title="Inbox"
		>
			<div className={parts.stack}>
				{inbox.state === "failed" ? <ErrorLine text="Your Inbox didn’t load. It tries again by itself." /> : null}
				{none ? (
					inbox.state === "ready" ? (
						<p className={styles.clear}>Nothing waits for you.</p>
					) : null
				) : (
					<ul className={styles.list}>
						{asking.map((bot) => (
							<li key={bot.id}>
								<a className={styles.row} href={href({ kind: "bot", bot: bot.id, tab: "chat" })}>
									<Who bot={bot} />
									<span className={styles.words}>
										<b>{bot.name}</b>
										<span>{hub.data.computers[bot.id]?.asks}</span>
										<small>Asks you to take over its computer</small>
									</span>
								</a>
							</li>
						))}
						{inbox.waiting.map((row) => (
							<Row key={row.request} row={row} />
						))}
					</ul>
				)}
				{inbox.earlier.length === 0 ? null : (
					<section>
						<h2 className={styles.heading}>Earlier</h2>
						<ul className={styles.list} data-past="">
							{inbox.earlier.map((row) => (
								<Row key={row.request} row={row} />
							))}
						</ul>
					</section>
				)}
			</div>
		</Page>
	);
}

const OUTCOMES: Readonly<Record<NonNullable<RequestView["outcome"]>["kind"], string>> = {
	resolved: "Answered",
	declined: "Declined",
	expired: "Ran out of time",
	closed: "Closed",
};

function Row({ row }: { readonly row: RequestView }) {
	const href = useSpotHref();
	const bot = useAsker(row)?.bot;
	const { outcome } = row;
	return (
		<li>
			<a className={styles.row} href={href({ kind: "inbox", request: row.request })}>
				<Who bot={bot} />
				<span className={styles.words}>
					<b>{nameOf(row, bot)}</b>
					<span>{askedIn(row)}</span>
					<small>
						{outcome === null
							? momentWords(row.raisedAt)
							: `${OUTCOMES[outcome.kind]} ${momentWords(outcome.at)}`}
					</small>
				</span>
			</a>
		</li>
	);
}

const TO_INBOX = { label: "Inbox", spot: { kind: "inbox" } } as const;

function One({ request }: { readonly request: RequestId }) {
	const href = useSpotHref();
	const state = useRequest(request);
	const view = state.shown;
	const from = useAsker(view);
	const bot = from?.bot;
	if (state.unavailable)
		return (
			<Page back={TO_INBOX} title="Inbox">
				<p className={parts.none}>This question is gone, or isn’t yours to see.</p>
			</Page>
		);
	return (
		<Page
			back={TO_INBOX}
			{...(view === undefined ? {} : { line: `Asked ${momentWords(view.raisedAt)}` })}
			title={view === undefined ? "Inbox" : nameOf(view, bot)}
		>
			<div className={parts.stack}>
				{state.failed ? <ErrorLine text="This question didn’t load. Go back and open it again." /> : null}
				<RequestSheet state={state} />
				{from === undefined ? null : (
					<p className={parts.note}>
						<Link href={href(spotOfChat(from))}>
							Open the {from.side === undefined ? "chat" : "side chat"} with {from.bot.name}
						</Link>
					</p>
				)}
			</div>
		</Page>
	);
}

/** The bot a request came from, and the side chat it is in; `undefined`: another conversation, or a plugin. */
function useAsker(row: Pick<RequestView, "workspace"> | undefined) {
	const hub = useHub();
	const from: string | undefined = row?.workspace;
	if (from === undefined) return undefined;
	return chatAt({ bots: hub.data.bots.rows, sides: hub.data.sides.rows }, from);
}

const nameOf = ({ place, asker }: RequestView, bot: Bot | undefined): string =>
	bot?.name ?? (place.split(" › ").at(-1) || asker);

/** The question itself, where the request is one; else what its kind says of it. */
function askedIn({ input, description, why }: RequestView): string {
	const { question } = (typeof input === "object" && input !== null ? input : {}) as { readonly question?: unknown };
	return typeof question === "string" ? question : description || why;
}

function Who({ bot }: { readonly bot: Bot | undefined }) {
	return (
		<span aria-hidden="true" className={styles.who}>
			{bot === undefined ? <InboxIcon /> : <Block cell={8} piece={bot.piece} still tint={bot.tint} />}
		</span>
	);
}
