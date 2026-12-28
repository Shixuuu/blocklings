// Which movement a change of the page gets, decided from where the new part stands and how the person got there. Pure:
// the page is read in `stage.ts`.

export type Box = { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
export type Window = { readonly width: number; readonly height: number };

/** How the page last moved in its history; `none`: it didn't, just now. */
export type Way = "forward" | "back" | "none";

/** A movement: where it comes from (px) and at which size, and the token its time is told by. */
export type Entrance = {
	readonly x: number;
	readonly y: number;
	readonly scale: number;
	readonly time: "navigation" | "drawer" | "popup" | "fade";
};

/** From this size on a new part is a screen or a pane, not a row or a control. */
const SCREEN = 240;
const STEP = 28;

/** Whether a part this big is a screen or a pane. */
export function isScreen({ width, height }: Box): boolean {
	return width >= SCREEN && height >= SCREEN;
}

/** A new screen's or pane's entrance. */
export function screenEntrance(box: Box, window: Window, way: Way): Entrance {
	const wide = box.width >= window.width * 0.7;
	if (!wide) {
		// A pane comes from the edge it stands at; one between others rises.
		const atEnd = box.left + box.width >= window.width - 12;
		const atStart = box.left <= 12;
		if (atEnd !== atStart) return { x: atEnd ? STEP : -STEP, y: 0, scale: 1, time: "navigation" };
	}
	if (way === "forward") return { x: STEP, y: 0, scale: 1, time: "navigation" };
	if (way === "back") return { x: -STEP, y: 0, scale: 1, time: "navigation" };
	// Its content came in: where it stands is known already.
	return { x: 0, y: 0, scale: 1, time: "fade" };
}

export type Side = "top" | "bottom" | "left" | "right" | "none";

/** A menu's, popover's, dialog's or sheet's entrance. `side`: of its button, where it has one. */
export function popupEntrance(box: Box, window: Window, side: Side): Entrance {
	const push = 6;
	switch (side) {
		case "top":
			return { x: 0, y: push, scale: 0.97, time: "popup" };
		case "bottom":
			return { x: 0, y: -push, scale: 0.97, time: "popup" };
		case "left":
			return { x: push, y: 0, scale: 0.97, time: "popup" };
		case "right":
			return { x: -push, y: 0, scale: 0.97, time: "popup" };
		case "none": {
			const atFoot = box.top > 8 && box.top + box.height >= window.height - 8;
			// A sheet comes up from the window's foot, a drawer from its side.
			if (atFoot && box.width >= window.width * 0.7)
				return { x: 0, y: Math.min(box.height, window.height * 0.5), scale: 1, time: "drawer" };
			const atStart = box.left <= 8;
			const atEnd = box.left + box.width >= window.width - 8;
			if (box.height >= window.height * 0.9 && atStart !== atEnd)
				return { x: atStart ? -box.width : box.width, y: 0, scale: 1, time: "drawer" };
			return { x: 0, y: 10, scale: 0.97, time: "popup" };
		}
	}
}
