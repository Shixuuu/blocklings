// A side chat: the bot's own chat as any (`bot-screen.tsx`), with its tick; while it is settled, how far that is, and
// then what was kept of it.

import { Button, IconButton, Link, Menu } from "@earendil-works/elanor-react";
import {
	ArchiveIcon,
	CheckIcon,
	ConfirmSheet,
	ErrorLine,
	MoreHorizIcon,
	navigate,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import { useEffect, useState } from "react";
import { Block, Falling } from "./block.tsx";
import styles from "./bot.module.css";
import { type Beside, Chat } from "./bot-screen.tsx";
import { computerOf, useHub, useHubAction } from "./hub-context.tsx";
import type { Bot, Side } from "./model.ts";
import { Back, Page, Panel } from "./page-parts.tsx";
import parts from "./parts.module.css";
import { useSpotHref } from "./route.ts";
import { useSide } from "./side-rows.tsx";
import { momentWords } from "./words.ts";

export function SideScreen({ side, bot }: { readonly side: Side; readonly bot: Bot }) {
	return side.state === "settled" ? <Settled bot={bot} side={side} /> : <Open bot={bot} side={side} />;
}

function Open({ side, bot }: { readonly side: Side; readonly bot: Bot }) {
	const hub = useHub();
	const href = useSpotHref();
	const { action, call } = useHubAction();
	const doing = useSide(side);
	const [beside, setBeside] = useState<Beside>();
	const [leaves, setLeaves] = useState(false);
	const asked = computerOf(hub, bot.id).asks !== "";
	useEffect(() => {
		if (asked) setBeside({ kind: "computer" });
	}, [asked]);
	const toBot = () => navigate(href({ kind: "bot", bot: bot.id, tab: "chat" }));
	const settle = async () => {
		const settled = await action.run((ctx) => call.settleSide({ id: side.id }, ctx));
		if (settled.kind === "done" && settled.value.gone) toBot();
	};
	return (
		<div className={styles.bot} data-tint={bot.tint}>
			<TitleBarTitle title="Bots" />
			<div className={styles.top}>
				<header className={styles.head}>
					<Back />
					<Block cell={8} piece={bot.piece} still tint={bot.tint} />
					<div className={styles.who}>
						<h1>{doing.name}</h1>
						<p>
							Side chat with {bot.name}
							{doing.words === "" || side.trouble !== "" ? "" : `. ${doing.words}`}
						</p>
					</div>
					<div className={styles.acts}>
						<Button
							disabled={doing.settling}
							hierarchy="secondary"
							iconStart={<CheckIcon />}
							onClick={() => void settle()}
							pending={action.pending}
						>
							Settle
						</Button>
						<Menu.Root>
							<Menu.Trigger render={<IconButton aria-label="More" hierarchy="tertiary" />}>
								<MoreHorizIcon />
							</Menu.Trigger>
							<Menu.Portal>
								<Menu.Positioner align="end" sideOffset={4}>
									<Menu.Popup>
										<Menu.Item
											disabled={doing.settling}
											icon={<ArchiveIcon />}
											onClick={() => setLeaves(true)}
										>
											Put away without saving
										</Menu.Item>
									</Menu.Popup>
								</Menu.Positioner>
							</Menu.Portal>
						</Menu.Root>
					</div>
				</header>
			</div>
			<ErrorLine text={action.error} />
			<ErrorLine text={side.trouble === "" ? undefined : `Not settled. ${side.trouble}`} />
			<Chat
				asking={NOBODY}
				beside={beside}
				bot={bot}
				instead={doing.settling ? <Settling words={doing.words} /> : undefined}
				onBeside={setBeside}
				session={side.session}
			/>
			{leaves ? (
				<ConfirmSheet
					act="Put away"
					danger={false}
					onClose={() => setLeaves(false)}
					onConfirm={async (ctx) => {
						await call.leaveSide({ id: side.id }, ctx);
						toBot();
					}}
					text={`${bot.name} keeps nothing of this chat in its memory. The chat goes to Pi’s archive.`}
					title="Put away without saving?"
				/>
			) : null}
		</div>
	);
}

const NOBODY: readonly string[] = [];

function Settling({ words }: { readonly words: string }) {
	return (
		<output className={styles.settling}>
			<Falling />
			<p>{words}…</p>
		</output>
	);
}

function Settled({ side, bot }: { readonly side: Side; readonly bot: Bot }) {
	const href = useSpotHref();
	return (
		<Page line={`Side chat with ${bot.name}`} title={side.title}>
			<Panel title={side.settledAt === null ? "Settled" : `Settled ${momentWords(side.settledAt)}`}>
				<p className={styles.outcome}>{side.outcome}</p>
			</Panel>
			<p className={parts.note}>
				<Link href={href({ kind: "bot", bot: bot.id, tab: "chat" })}>Open the chat with {bot.name}</Link>
			</p>
		</Page>
	);
}
