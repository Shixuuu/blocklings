// A bot's side chats in the roster, below its main one: each opens its chat, and is settled by its tick or by pushing
// the row aside.

import { IconButton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { AddIcon, CheckIcon, ErrorLine, navigate, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { type PointerEvent, useContext, useRef, useState } from "react";
import styles from "./app.module.css";
import { AsksContext, lineOf, sidesOf, useHub, useHubAction } from "./hub-context.tsx";
import type { Bot, Side } from "./model.ts";
import { useSpotHref } from "./route.ts";
import { Swipe } from "./swipe.ts";

const READ = ["info", "activity"] as const;

export type SideDoing = {
	/** Its name now: its session's, which the first message gives it. */
	readonly name: string;
	readonly words: string;
	/** It is being settled: nothing can be done with it. */
	readonly settling: boolean;
	/** Something in it waits for the person. */
	readonly unread: boolean;
};

export function useSide(side: Side): SideDoing {
	const hold = useWorkspace(side.state === "settled" ? undefined : (side.session as SessionId), READ);
	const asks = useContext(AsksContext);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const name = data?.info.name || side.title;
	const attention = data?.activity.attention ?? "none";
	const at = { name, settling: false, unread: false };
	if (side.state === "summing") return { ...at, words: "Summing up", settling: true };
	if (side.state === "filing") return { ...at, words: "Saving what matters", settling: true };
	if (attention === "needs-you" || asks.has(side.session)) return { ...at, words: "Waiting for you", unread: true };
	if (attention === "working") return { ...at, words: "Working" };
	if (side.trouble !== "") return { ...at, words: `Not settled. ${side.trouble}`, unread: true };
	if (attention === "failed") return { ...at, words: "Stuck, needs a look", unread: true };
	return { ...at, words: "" };
}

/** Opens a new side chat with a bot. */
export function NewSide({ bot }: { readonly bot: Bot }) {
	const { action, call } = useHubAction();
	const href = useSpotHref();
	const make = async () => {
		const made = await action.run((ctx) => call.makeSide({ bot: bot.id }, ctx));
		if (made.kind === "done") navigate(href({ kind: "side", side: made.value.id }));
	};
	return (
		<>
			<IconButton
				aria-label={`New side chat with ${bot.name}`}
				className={styles.newSide}
				density="compact"
				disabled={action.pending}
				hierarchy="tertiary"
				onClick={() => void make()}
				title="New side chat"
			>
				<AddIcon />
			</IconButton>
			<ErrorLine text={action.error} />
		</>
	);
}

export function SideRows({ bot, current }: { readonly bot: Bot; readonly current: string | undefined }) {
	const sides = sidesOf(useHub(), bot.id);
	if (sides.length === 0) return null;
	return (
		<ul aria-label={`Side chats with ${bot.name}`} className={styles.sides}>
			{sides.map((side) => (
				<li key={side.id}>
					<SideRow current={side.id === current} side={side} />
				</li>
			))}
		</ul>
	);
}

function SideRow({ side, current }: { readonly side: Side; readonly current: boolean }) {
	const href = useSpotHref();
	const hub = useHub();
	const { action, call } = useHubAction();
	const doing = useSide(side);
	// How it stands, else what was said last.
	const words = doing.words || lineOf(hub, side.session);
	const settle = async () => {
		const settled = await action.run((ctx) => call.settleSide({ id: side.id }, ctx));
		if (current && settled.kind === "done" && settled.value.gone)
			navigate(href({ kind: "bot", bot: side.bot, tab: "chat" }));
	};
	const still = doing.settling || action.pending;
	const push = usePush(still, () => void settle());
	return (
		<>
			<div className={styles.side} {...push.on}>
				<span aria-hidden="true" className={styles.sideUnder}>
					<CheckIcon />
					<CheckIcon />
				</span>
				<div className={styles.sideFace} ref={push.face}>
					<a
						aria-current={current ? "page" : undefined}
						className={styles.row}
						draggable={false}
						href={href({ kind: "side", side: side.id })}
					>
						<span className={styles.rowWords}>
							<span>{doing.name}</span>
							{words === "" ? null : (
								<small data-busy={doing.settling ? "" : undefined} title={words}>
									{words}
								</small>
							)}
						</span>
						{doing.unread ? <i aria-hidden="true" className={styles.asks} /> : null}
					</a>
					{doing.settling ? null : (
						<IconButton
							aria-label={`Settle ${doing.name}`}
							density="compact"
							disabled={still}
							hierarchy="tertiary"
							onClick={() => void settle()}
							title="Settle: sum it up, save what matters, put it away"
						>
							<CheckIcon />
						</IconButton>
					)}
				</div>
			</div>
			<ErrorLine text={action.error} />
		</>
	);
}

/** Has a finger push the row aside; `onDone` once it went far enough. A mouse has the tick. */
function usePush(still: boolean, onDone: () => void) {
	const face = useRef<HTMLDivElement>(null);
	const swipe = useRef<Swipe>(undefined);
	const [pushed] = useState(() => ({ last: false }));
	const lay = (aside: number | undefined) => {
		if (face.current === null) return;
		// Straight on the element: it moves with every step of the finger. The way back is the style's.
		face.current.style.transform = aside === undefined ? "" : `translateX(${aside}px)`;
		face.current.dataset.held = aside === undefined ? "" : "yes";
	};
	const end = (event: PointerEvent, left: boolean) => {
		const now = swipe.current;
		swipe.current = undefined;
		if (now === undefined) return;
		lay(undefined);
		pushed.last = now.pushed;
		if (left && now.done(event.timeStamp)) onDone();
	};
	return {
		face,
		on: {
			onPointerDown: (event: PointerEvent<HTMLElement>) => {
				pushed.last = false;
				// A second finger is no push.
				if (still || event.pointerType === "mouse" || !event.isPrimary) return;
				swipe.current = new Swipe(event.currentTarget.clientWidth, event.clientX, event.clientY);
			},
			onPointerMove: (event: PointerEvent<HTMLElement>) => {
				if (!event.isPrimary) return;
				const aside = swipe.current?.move(event.clientX, event.clientY, event.timeStamp);
				if (aside === undefined) return;
				if (!event.currentTarget.hasPointerCapture(event.pointerId))
					event.currentTarget.setPointerCapture(event.pointerId);
				lay(aside);
			},
			onPointerUp: (event: PointerEvent<HTMLElement>) => end(event, true),
			// The browser took it to scroll, or the phone to go back.
			onPointerCancel: (event: PointerEvent<HTMLElement>) => end(event, false),
			onClickCapture: (event: React.MouseEvent) => {
				if (!pushed.last) return;
				pushed.last = false;
				event.preventDefault();
				event.stopPropagation();
			},
		},
	};
}
