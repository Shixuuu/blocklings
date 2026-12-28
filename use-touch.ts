// What a page needs of a phone: whether fingers work it, and the part of it the on-screen keyboard leaves free.

import { type RefObject, useEffect, useMemo, useSyncExternalStore } from "react";
import { type FingerActs, Fingers, type Later } from "./touch.ts";

let query: MediaQueryList | undefined;
const coarse = () => {
	query ??= matchMedia("(pointer: coarse)");
	return query;
};

/** Whether this device is worked with fingers first. */
export function useTouch(): boolean {
	return useSyncExternalStore(
		(changed) => {
			const list = coarse();
			list.addEventListener("change", changed);
			return () => list.removeEventListener("change", changed);
		},
		() => coarse().matches,
	);
}

/** Keeps `target`, which covers the page while `on`, above the on-screen keyboard; `onHidden`: the keyboard went. */
export function useAboveKeyboard(target: RefObject<HTMLElement | null>, on: boolean, onHidden: () => void): void {
	useEffect(() => {
		const seen = window.visualViewport;
		const element = target.current;
		if (!on || seen === null || element === null) return;
		let [width, height] = [seen.width, seen.height];
		const lay = () => {
			// The page itself zoomed in: its own business.
			if (seen.scale > 1.01) return;
			element.style.insetBlockStart = `${seen.offsetTop}px`;
			element.style.blockSize = `${seen.height}px`;
			// Android's back key puts the keyboard away and leaves the field its focus.
			if (seen.width === width && seen.height > height + 120) onHidden();
			[width, height] = [seen.width, seen.height];
		};
		lay();
		seen.addEventListener("resize", lay);
		seen.addEventListener("scroll", lay);
		return () => {
			seen.removeEventListener("resize", lay);
			seen.removeEventListener("scroll", lay);
			element.style.insetBlockStart = "";
			element.style.blockSize = "";
		};
	}, [target, on, onHidden]);
}

export const later: Later = (work, ms) => {
	const timer = setTimeout(work, ms);
	return () => clearTimeout(timer);
};

/** An element's handlers that tell `acts` what the fingers on it do; `also`: a mouse or a pen counts as a finger. */
export function useFingers(acts: FingerActs, also = false) {
	return useMemo(() => {
		const fingers = new Fingers(acts, later);
		return {
			onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
				if (!also && event.pointerType !== "touch") return;
				event.currentTarget.setPointerCapture(event.pointerId);
				fingers.down(event.pointerId, event.clientX, event.clientY, event.timeStamp);
			},
			onPointerMove: (event: React.PointerEvent<HTMLElement>) =>
				fingers.move(event.pointerId, event.clientX, event.clientY, event.timeStamp),
			onPointerUp: (event: React.PointerEvent<HTMLElement>) => fingers.up(event.pointerId, event.timeStamp),
			onPointerCancel: () => fingers.cancel(),
		};
	}, [acts, also]);
}
