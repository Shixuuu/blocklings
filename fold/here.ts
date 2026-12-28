// The page's own fold: read where the browser or Pi's Android app tells it, kept on the root element for the styles
// (`data-fold`, `--fold-start`, `--fold-end`), and asked for by what lays itself out. Most screens have none, and an
// iPhone tells nobody: there the page goes by its size alone.

import { useEffect, useSyncExternalStore } from "react";
import { type Box, type Fold, foldOf, foldTold, type Lay, layOf, type Size, tallest } from "./fold.ts";

type Folding = {
	readonly viewport?: { readonly segments?: readonly Box[] | null };
	/** What the Android app said last (`shell.js`). */
	readonly piFold?: unknown;
};
type Posture = EventTarget & { readonly type: "continuous" | "folded" };

const posture = () => (navigator as { readonly devicePosture?: Posture }).devicePosture;
const size = (): Size => ({ width: innerWidth, height: innerHeight });

function read(): Fold | undefined {
	const { viewport, piFold } = window as Folding;
	// An open keyboard takes nothing of the fold away.
	const all = tallestNow(size());
	return foldTold(piFold, all) ?? foldOf(viewport?.segments ?? [], posture()?.type === "continuous", all);
}

let fold: Fold | undefined;
let whole: Size | undefined;
let lay: Lay = "under";
const tallestNow = (now: Size) => {
	whole = tallest(whole, now);
	return whole;
};

const asking = new Set<() => void>();
function look(): void {
	const now = read();
	if (JSON.stringify(now) !== JSON.stringify(fold)) fold = now;
	lay = layOf(whole ?? size(), fold);
	const { dataset, style } = document.documentElement;
	if (fold === undefined) {
		delete dataset.fold;
		style.removeProperty("--fold-start");
		style.removeProperty("--fold-end");
	} else {
		dataset.fold = fold.way;
		style.setProperty("--fold-start", `${fold.start}px`);
		style.setProperty("--fold-end", `${fold.end}px`);
	}
	for (const ask of asking) ask();
}

/** Edges a phone keeps for itself, for Pi's own bar and pages too; its apps give theirs over this. */
const EDGES = `
	@media (pointer: coarse) {
		:root {
			--safe-area-inset-top: env(safe-area-inset-top, 0px);
			--safe-area-inset-right: env(safe-area-inset-right, 0px);
			--safe-area-inset-bottom: env(safe-area-inset-bottom, 0px);
			--safe-area-inset-left: env(safe-area-inset-left, 0px);
			--titlebar-area-x: env(safe-area-inset-left, 0px);
			--titlebar-area-width: calc(100% - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px));
		}
	}
`;

/** Follows the fold for the page's life, on every page. */
export function FoldHold() {
	useEffect(() => {
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(EDGES);
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		const ending = new AbortController();
		const { signal } = ending;
		addEventListener("resize", look, { signal });
		addEventListener("pi-fold", look, { signal });
		posture()?.addEventListener("change", look, { signal });
		for (const query of ["(horizontal-viewport-segments: 2)", "(vertical-viewport-segments: 2)"])
			matchMedia(query).addEventListener("change", look, { signal });
		look();
		return () => {
			ending.abort();
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet);
			delete document.documentElement.dataset.fold;
		};
	}, []);
	return null;
}

const ask = (changed: () => void) => {
	asking.add(changed);
	return () => asking.delete(changed);
};

/** How a bot's computer lies on this screen while it has all of it. */
export const useLay = (): Lay => useSyncExternalStore(ask, () => lay);

/** Room for the bots beside the page: a tablet, a computer, or a phone that is opened or on its side. */
const PANES = "(width >= 37.5rem)";
let panes: MediaQueryList | undefined;
const wide = () => {
	panes ??= matchMedia(PANES);
	return panes;
};
export const usePanes = (): boolean =>
	useSyncExternalStore(
		(changed) => {
			const list = wide();
			list.addEventListener("change", changed);
			return () => list.removeEventListener("change", changed);
		},
		() => wide().matches,
	);
