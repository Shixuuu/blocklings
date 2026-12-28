// A screen that folds: where its crease is while it is held half open, and what that makes of a layout. Nothing here
// touches the page (`here.ts` does).

export type Box = { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };

/** `book`: the crease runs down the window. `table`: across it, the phone standing by itself. In the page's pixels. */
export type Fold = { readonly way: "book" | "table"; readonly start: number; readonly end: number };

/** A part of the window this narrow or low holds nothing of its own. */
const LEAST = { book: 256, table: 160 } as const;

/** The crease between the window's parts as the browser gives them; `flat`: it says the screen lies open. */
export function foldOf(parts: readonly Box[], flat: boolean, window: Size): Fold | undefined {
	const [one, two] = parts;
	if (one === undefined || two === undefined) return undefined;
	const fold: Fold =
		one.right <= two.left
			? { way: "book", start: one.right, end: two.left }
			: { way: "table", start: one.bottom, end: two.top };
	// Two screens with a hinge between them are two however they are held.
	return flat && fold.start === fold.end ? undefined : fitting(fold, window);
}

/** What Pi's Android app tells its page (`PiPage.kt`), if it is a crease a layout can use. */
export function foldTold(said: unknown, window: Size): Fold | undefined {
	if (typeof said !== "object" || said === null) return undefined;
	const { way, start, end } = said as Partial<Fold>;
	if ((way !== "book" && way !== "table") || typeof start !== "number" || typeof end !== "number") return undefined;
	return fitting({ way, start, end }, window);
}

function fitting(fold: Fold, { width, height }: Size): Fold | undefined {
	const whole = fold.way === "book" ? width : height;
	const least = LEAST[fold.way];
	return fold.end >= fold.start && fold.start >= least && whole - fold.end >= least ? fold : undefined;
}

export type Size = { readonly width: number; readonly height: number };

/**
 * How a bot's computer and what works it share a whole screen. `under`: the trackpad below the picture; `beside`: next
 * to it; `book`, `table`: each on its own side of the crease.
 */
export type Lay = "under" | "beside" | "book" | "table";

/** A picture narrower than this beside the crease is smaller than the same picture across it. */
const PICTURE = 400;
/** From this shape on, a picture of 16 by 10 comes out larger with the trackpad beside it. */
const WIDE = 1.25;

export function layOf({ width, height }: Size, fold: Fold | undefined): Lay {
	if (fold?.way === "table") return "table";
	if (fold?.way === "book" && fold.start >= PICTURE) return "book";
	return width / height >= WIDE ? "beside" : "under";
}

/** The window without its on-screen keyboard: at one width, it is as high as it ever was. */
export function tallest(before: Size | undefined, now: Size): Size {
	return before?.width === now.width && before.height > now.height ? before : now;
}
