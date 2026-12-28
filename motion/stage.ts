// The page's own changes, watched where they land: React puts a screen, a menu or an icon in, and what it put in moves
// to its place, whichever plugin drew it. Nothing is wrapped, moved in the tree or kept waiting: the change is made at
// once, and only its look follows. A part that moves by itself (the transcript, a terminal, a canvas) is left alone,
// and with reduced motion so is everything.

import { type Box, type Entrance, isScreen, popupEntrance, type Side, screenEntrance, type Way } from "./moves.ts";

/** What moves by itself, or changes too often to be told. */
const ALONE = [
	'[class*="transcript"]',
	"[data-transcript-entry]",
	"[data-transcript-steps]",
	"[data-canvas-present]",
	"[data-terminals-item]",
	"[data-motion-ghost]",
	"[contenteditable]",
	"canvas",
	".cm-editor",
	".xterm",
].join(",");
const PORTAL = "[data-base-ui-portal]";
const POPUP = '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"],[role="tooltip"]';
const CONTROL = 'button, [role="button"], [role="tab"], a[class*="button"]';
/** A change after a move of the history belongs to it for this long. */
const FOLLOWS = 700;
/** More new parts than this at once are a list filling, not a change of state. */
const MANY = 40;

const EASE: Readonly<
	Record<Entrance["time"], { readonly token: string; readonly ms: number; readonly curve: string }>
> = {
	navigation: { token: "movement-navigation", ms: 300, curve: "cubic-bezier(0.25, 1, 0.5, 1)" },
	drawer: { token: "movement-drawer", ms: 450, curve: "cubic-bezier(0.25, 1, 0.5, 1)" },
	popup: { token: "movement-popup", ms: 150, curve: "cubic-bezier(0.33, 1, 0.68, 1)" },
	fade: { token: "fade", ms: 150, curve: "ease-out" },
};

/** Moves the page's changes until the function it returns is called. */
export function watchPage(): () => void {
	const calm = matchMedia("(prefers-reduced-motion: reduce)");
	const ending = new AbortController();
	const { signal } = ending;
	const window_ = () => ({ width: innerWidth, height: innerHeight });
	/** Screens moving in now, so what fills one meanwhile doesn't move a second time. */
	const moving = new Set<Element>();
	const ghosts = new Set<Element>();
	/** The panes that came in from an edge, and where they stand: a removed one can't be measured any more. */
	const panes = new Map<Element, { readonly box: Box; readonly x: number }>();
	const sizes = new ResizeObserver((entries) => {
		for (const { target } of entries) {
			const pane = panes.get(target);
			if (pane !== undefined && target.isConnected) panes.set(target, { ...pane, box: boxOf(target) });
			else {
				panes.delete(target);
				sizes.unobserve(target);
			}
		}
	});
	/** What was just unfolded, and when: its rows may take a moment to come. */
	const unfolding = new Map<Element, number>();
	let way: Way = "none";
	let moved = 0;
	let index = navigation.currentEntry?.index ?? 0;

	const time = (name: Entrance["time"]): KeyframeAnimationOptions => {
		const { token, ms, curve } = EASE[name];
		const given = getComputedStyle(document.documentElement);
		const text = given.getPropertyValue(`--semantic-transition-${token}-duration`).trim();
		const amount = Number.parseFloat(text);
		const duration = Number.isFinite(amount) ? (text.endsWith("ms") ? amount : amount * 1000) : ms;
		return { duration, easing: curve, fill: "backwards" };
	};

	const enter = (element: Element, { x, y, scale, time: name }: Entrance) => {
		// `translate` and `scale` leave the element's own `transform` (a popup's place) as it is.
		const from: Keyframe = { opacity: 0 };
		if (x !== 0 || y !== 0) from.translate = `${x}px ${y}px`;
		if (scale !== 1) from.scale = String(scale);
		const animation = element.animate([from, {}], time(name));
		animation.id = "motion";
		moving.add(element);
		void animation.finished.catch(() => undefined).then(() => moving.delete(element));
	};

	const boxOf = (element: Element): Box => {
		const { left, top, width, height } = element.getBoundingClientRect();
		return { left, top, width, height };
	};

	/** The elements with a box of their own at or right under `element` (a provider's wrapper has none). */
	const drawn = (element: Element): readonly Element[] =>
		getComputedStyle(element).display === "contents" ? [...element.children].flatMap(drawn) : [element];

	const isMoving = (element: Element) => {
		for (let at: Element | null = element; at !== null; at = at.parentElement) if (moving.has(at)) return true;
		return false;
	};

	const openPopup = (portal: Element) => {
		for (const popup of portal.querySelectorAll(POPUP)) {
			if (popup.parentElement?.closest(POPUP) || popup.getAnimations().length > 0) continue;
			const box = boxOf(popup);
			if (box.width === 0) continue;
			const placed = popup.closest<HTMLElement>("[data-side]")?.dataset.side;
			enter(popup, popupEntrance(box, window_(), (placed as Side | undefined) ?? "none"));
		}
		for (const back of portal.querySelectorAll('[class*="backdrop" i], [class*="overlay" i]'))
			if (back.getAnimations().length === 0 && back.querySelector(POPUP) === null)
				enter(back, { x: 0, y: 0, scale: 1, time: "fade" });
	};

	/** A closed popup, already out of the page's own tree, stays a moment as a picture of itself and fades. */
	const closePopup = (portal: Element) => {
		if (ghosts.has(portal) || !(portal.matches(POPUP) || portal.querySelector(POPUP) !== null)) return;
		// A frame or a drawing would start anew, or be empty.
		if (portal.querySelector("iframe, canvas, video, object") !== null) return;
		const ghost = portal.cloneNode(true) as HTMLElement;
		ghosts.add(ghost);
		ghost.dataset.motionGhost = "";
		ghost.removeAttribute("id");
		for (const named of ghost.querySelectorAll("[id]")) named.removeAttribute("id");
		ghost.inert = true;
		ghost.ariaHidden = "true";
		ghost.style.pointerEvents = "none";
		document.body.append(ghost);
		const end = () => {
			ghosts.delete(ghost);
			ghost.remove();
		};
		const fades = [...ghost.querySelectorAll(`${POPUP}, [class*="backdrop" i]`)].map((part) => {
			const { x, y, time: name } = popupEntrance(boxOf(part), window_(), "none");
			// A sheet or a drawer leaves the way it came.
			const leaves = part.matches(POPUP) && name === "drawer";
			const to = leaves
				? { translate: `${x}px ${y}px`, opacity: 0.4 }
				: { opacity: 0, scale: part.matches(POPUP) ? "0.98" : "1" };
			const how = leaves
				? { duration: 220, easing: "cubic-bezier(0.3, 0, 0.8, 0.15)" }
				: { duration: 110, easing: "ease-in" };
			return part.animate([{}, to], { ...how, fill: "forwards" }).finished;
		});
		void Promise.allSettled(fades).then(end);
	};

	/** The colour drawn behind `element`'s own content. */
	const solid = (element: Element): string => {
		for (let at: Element | null = element; at !== null; at = at.parentElement) {
			const colour = getComputedStyle(at).backgroundColor;
			if (colour !== "transparent" && !colour.endsWith(", 0)") && !colour.endsWith("/ 0)")) return colour;
		}
		return "Canvas";
	};

	/** A closed pane slides out to the edge it came from, over what took its place. */
	const closePane = (from: Element, pane: Element) => {
		const known = panes.get(pane);
		panes.delete(pane);
		// A pane a new screen took along leaves with it.
		if (known === undefined || !from.isConnected || !isScreen(boxOf(from))) return;
		if (pane.querySelector("iframe, canvas, video, object") !== null) return;
		const { left, top, width, height } = known.box;
		const ghost = pane.cloneNode(true) as HTMLElement;
		ghosts.add(ghost);
		ghost.dataset.motionGhost = "";
		ghost.removeAttribute("id");
		for (const named of ghost.querySelectorAll("[id]")) named.removeAttribute("id");
		ghost.inert = true;
		ghost.ariaHidden = "true";
		ghost.style.cssText += `;position:fixed;left:${left}px;top:${top}px;width:${width}px;height:${height}px;margin:0;pointer-events:none;z-index:1;background:${solid(from)}`;
		from.append(ghost);
		void ghost
			.animate([{}, { translate: `${Math.sign(known.x) * width}px 0` }], {
				duration: 220,
				easing: "cubic-bezier(0.3, 0, 0.8, 0.15)",
				fill: "forwards",
			})
			.finished.catch(() => undefined)
			.then(() => {
				ghosts.delete(ghost);
				ghost.remove();
			});
	};

	/** Whether `node` stood in a popup's portal, straight in it or as it: closing one takes either out. */
	const isPortal = (from: Node, node: Element) =>
		from instanceof Element && (from.matches(PORTAL) || (from === document.body && node.matches(PORTAL)));

	const watch = new MutationObserver((changes) => {
		if (calm.matches || document.hidden || "tourMorph" in document.documentElement.dataset) return;
		const added = new Set<Element>();
		const swapped = new Set<Element>();
		const now = performance.now();
		for (const [press, at] of unfolding) if (now - at > FOLLOWS) unfolding.delete(press);
		for (const { target, addedNodes, removedNodes, type } of changes) {
			if (type === "attributes") {
				if ((target as Element).getAttribute("aria-expanded") === "true") unfolding.set(target as Element, now);
				continue;
			}
			for (const node of removedNodes)
				if (node instanceof Element && !node.isConnected) {
					if (isPortal(target, node)) closePopup(node);
					else if (panes.has(node)) closePane(target as Element, node);
				}
			for (const node of addedNodes) {
				if (!(node instanceof Element) || !node.isConnected || node.closest("[data-motion-ghost]")) continue;
				if (node instanceof SVGElement && removedNodes.length + changes.length > 1) swapped.add(node);
				else if (!(node instanceof SVGElement)) added.add(node);
			}
		}
		for (const icon of swapped) swapIcon(icon);
		if (added.size === 0 || added.size > MANY * 5) return;
		const here = now - moved < FOLLOWS ? way : "none";
		const rows: Element[] = [];
		let entered = false;
		for (const node of added) {
			if (node.parentElement !== null && isWithin(node.parentElement, added)) continue;
			const portal = node.closest(PORTAL);
			if (portal !== null) {
				openPopup(portal);
				continue;
			}
			if (node.closest(ALONE) !== null) continue;
			for (const element of drawn(node)) {
				if (element.matches(ALONE)) continue;
				const box = boxOf(element);
				if (isScreen(box)) {
					entered = true;
					if (isMoving(element)) continue;
					const entrance = screenEntrance(box, window_(), here);
					enter(element, entrance);
					if (here === "none" && entrance.x !== 0) {
						panes.set(element, { box, x: entrance.x });
						sizes.observe(element);
					}
				} else if (box.width > 8 && box.height > 8) rows.push(element);
			}
		}
		if (rows.length === 0 || rows.length > MANY) return;
		if (here !== "none" && !entered) refill(rows, here);
		else if (unfolding.size > 0) unfold(rows, unfolding.keys());
	});

	const isWithin = (from: Element, among: ReadonlySet<Element>) => {
		for (let at: Element | null = from; at !== null; at = at.parentElement) if (among.has(at)) return true;
		return false;
	};

	/** A screen that stayed and got new parts in place of the old ones, by a move of the history: it moves as one. */
	const refill = (rows: readonly Element[], here: Way) => {
		let place = rows[0]?.parentElement ?? null;
		while (place !== null && !(isScreen(boxOf(place)) && rows.every((row) => place?.contains(row))))
			place = place.parentElement;
		if (place === null || place === document.body || isMoving(place)) return;
		const box = boxOf(place);
		const area = rows.map(boxOf).reduce((sum, { width, height }) => sum + width * height, 0);
		if (area > box.width * box.height * 0.25 || holdsOnly(place, rows))
			enter(place, screenEntrance(box, window_(), here));
	};

	/** Whether everything drawn in `place` is new: an empty page, say, has little to show and is a screen all the same. */
	const holdsOnly = (place: Element, rows: readonly Element[]): boolean =>
		[...place.children].every((part) => {
			if (rows.includes(part)) return true;
			if (rows.some((row) => part.contains(row))) return holdsOnly(part, rows);
			const { width, height } = boxOf(part);
			return width < 9 || height < 9;
		});

	/** Rows a press just unfolded come down from it, one after the other. */
	const unfold = (rows: readonly Element[], opened: Iterable<Element>) => {
		const near = [...opened].map((press) => press.closest("li, section, [role=row], div")?.parentElement ?? null);
		rows
			.filter((row) => near.some((place) => place?.contains(row)))
			.forEach((row, at) => {
				const { duration, ...rest } = time("popup");
				row.animate([{ opacity: 0, translate: "0 -6px" }, {}], {
					...rest,
					duration,
					delay: Math.min(at, 8) * 18,
				}).id = "motion";
			});
	};

	/** An icon that took another's place in a button that stays: Send that became Stop, Copy that became ✓. */
	const swapIcon = (icon: Element) => {
		const button = icon.closest(CONTROL);
		if (button === null || isMoving(button) || seen.get(button) === undefined) return;
		icon.animate([{ opacity: 0, scale: "0.5" }, {}], {
			duration: 180,
			easing: "cubic-bezier(0.34, 1.4, 0.64, 1)",
		}).id = "motion";
	};
	/** The buttons a person met (pointed at, pressed): only there is a new icon a change of state they see. */
	const seen = new WeakMap<Element, true>();
	const meet = ({ target }: Event) => {
		const button = target instanceof Element ? target.closest(CONTROL) : null;
		if (button !== null) seen.set(button, true);
	};

	/** A button gives under the finger, and comes back when it is let go. */
	const press = (event: PointerEvent) => {
		meet(event);
		const button = event.target instanceof Element ? event.target.closest<HTMLElement>(CONTROL) : null;
		if (button === null || calm.matches || event.button !== 0 || button.matches(":disabled, [aria-disabled=true]"))
			return;
		const { width, height } = boxOf(button);
		if (width > 360 || height > 72) return;
		const size = String(1 - Math.min(0.06, 5 / Math.max(width, 1)));
		const down = button.animate([{}, { scale: size }], { duration: 90, easing: "ease-out", fill: "forwards" });
		down.id = "motion";
		const letGo = new AbortController();
		const up = () => {
			letGo.abort();
			button.animate([{ scale: size }, {}], { duration: 220, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" }).id =
				"motion";
			down.cancel();
		};
		for (const end of ["pointerup", "pointercancel"] as const)
			addEventListener(end, up, { signal: letGo.signal, capture: true });
		signal.addEventListener("abort", () => down.cancel(), { signal: letGo.signal });
	};

	watch.observe(document.body, {
		childList: true,
		subtree: true,
		attributes: true,
		attributeFilter: ["aria-expanded"],
	});
	addEventListener("pointerdown", press, { capture: true, passive: true, signal });
	addEventListener("pointerover", meet, { capture: true, passive: true, signal });
	addEventListener("focusin", meet, { capture: true, passive: true, signal });
	navigation.addEventListener(
		"currententrychange",
		({ navigationType, from }) => {
			const now = navigation.currentEntry?.index ?? 0;
			if (navigationType === "traverse") way = now < index ? "back" : "forward";
			// A screen opened from a sheet takes the sheet's place in the history; the same address again is no move.
			else if (
				navigationType === "push" ||
				(navigationType === "replace" && from.url !== navigation.currentEntry?.url)
			)
				way = "forward";
			else return;
			index = now;
			moved = performance.now();
		},
		{ signal },
	);
	return () => {
		ending.abort();
		watch.disconnect();
		sizes.disconnect();
		for (const ghost of ghosts) ghost.remove();
	};
}
