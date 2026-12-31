// A row of the board under a finger: pushed right it does the one thing (done, progress), pushed left it stays open on
// its two buttons. Told apart from a scroll and a tap as a side chat's row is (`swipe.ts`).

import { type MouseEvent, type PointerEvent, useRef, useState } from "react";
import { Swipe } from "../swipe.ts";

/** How wide the two buttons are, in pixels. */
export const ACTS_WIDTH = 152;
/** One cell of the row that clears as it is pushed. */
export const CELL = 22;
const OPENS = 60;
/** A quick push does it only from here: "Done" is easily pushed while scrolling. */
const QUICK = 96;
/** Closes the row that lies open: one does at a time. */
let closeOpen: (() => void) | undefined;

export function useSwipeRow(onRight: () => void) {
	const face = useRef<HTMLDivElement>(null);
	const under = useRef<HTMLDivElement>(null);
	const finger = useRef<{ readonly swipe: Swipe; readonly from: number }>(undefined);
	const aside = useRef(0);
	const pushed = useRef(false);
	const [open, setOpen] = useState(false);
	const shut = useRef(() => settle(false));
	// Straight on the elements: they move with every step of the finger.
	const lay = (to: number, held: boolean) => {
		aside.current = to;
		if (face.current === null || under.current === null) return;
		face.current.style.transform = to === 0 ? "" : `translateX(${to}px)`;
		face.current.dataset.held = held ? "yes" : "";
		under.current.style.inlineSize = `${Math.max(0, Math.ceil(to / CELL) * CELL)}px`;
		const slot = face.current.parentElement;
		if (slot !== null) slot.dataset.side = to > 0 ? "right" : to < 0 ? "left" : "";
	};
	const settle = (isOpen: boolean) => {
		if (isOpen && closeOpen !== shut.current) {
			closeOpen?.();
			closeOpen = shut.current;
		} else if (!isOpen && closeOpen === shut.current) closeOpen = undefined;
		lay(isOpen ? -ACTS_WIDTH : 0, false);
		setOpen(isOpen);
	};
	const end = (event: PointerEvent, left: boolean) => {
		const now = finger.current;
		finger.current = undefined;
		if (now === undefined) return;
		pushed.current = now.swipe.pushed;
		if (!now.swipe.pushed) return;
		const [to, far] = [aside.current, left && now.swipe.done(event.timeStamp)];
		if (to > 0 && far && now.from === 0) {
			settle(false);
			onRight();
		} else settle(left && to < -OPENS);
	};
	return {
		face,
		under,
		open,
		close: () => settle(false),
		on: {
			onPointerDown: (event: PointerEvent<HTMLElement>) => {
				pushed.current = false;
				if (event.pointerType === "mouse" || !event.isPrimary) return;
				const swipe = new Swipe(event.currentTarget.clientWidth, event.clientX, event.clientY, QUICK);
				finger.current = { swipe, from: open ? -ACTS_WIDTH : 0 };
			},
			onPointerMove: (event: PointerEvent<HTMLElement>) => {
				const now = finger.current;
				if (!event.isPrimary || now === undefined) return;
				const by = now.swipe.move(event.clientX, event.clientY, event.timeStamp);
				if (by === undefined) return;
				if (!event.currentTarget.hasPointerCapture(event.pointerId))
					event.currentTarget.setPointerCapture(event.pointerId);
				const to = now.from + by;
				// Past the buttons it pulls hard.
				lay(to < -ACTS_WIDTH ? -ACTS_WIDTH + (to + ACTS_WIDTH) / 4 : to, true);
			},
			onPointerUp: (event: PointerEvent<HTMLElement>) => end(event, true),
			onPointerCancel: (event: PointerEvent<HTMLElement>) => end(event, false),
			onClickCapture: (event: MouseEvent) => {
				if (!pushed.current) return;
				pushed.current = false;
				event.preventDefault();
				event.stopPropagation();
			},
		},
	};
}
