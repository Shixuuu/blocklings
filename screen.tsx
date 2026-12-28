// The live screen of a bot's computer: a canvas the server's relay draws on, taking the mouse and keyboard only while a
// person has the computer. Fingers click where they touch; where the screen has the whole phone, two of them zoom it.

import type { Static } from "@earendil-works/pi-roam/v1";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import styles from "./computer.module.css";
import type { OpenedScreen } from "./contract.ts";
import { connectScreen, type Point, type ScreenLink, spotOn } from "./rfb.ts";
import { click, type FingerActs, LEFT, RIGHT, Wheel } from "./touch.ts";
import { useFingers } from "./use-touch.ts";
import { grown, type Lies, settle, showing, whole, wholeScale } from "./zoom.ts";

/** The scale at which a phone shows text of the screen that can be read. */
const READS = 0.62;

export function Screen({
	open,
	writes,
	zooms,
	reads,
	onLink,
	onLost,
}: {
	/** A single-use address for the screen's socket, and where its mouse is; `undefined`: refused. */
	readonly open: () => Promise<Static<typeof OpenedScreen> | undefined>;
	readonly writes: boolean;
	/** It has a phone's whole width: fingers zoom it, and it follows the mouse. */
	readonly zooms: boolean;
	/** Someone types on it: large enough to read. */
	readonly reads: boolean;
	readonly onLink: (link: ScreenLink | undefined) => void;
	readonly onLost: () => void;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const room = useRef<HTMLDivElement>(null);
	const arrow = useRef<SVGSVGElement>(null);
	const lies = useRef<Lies>(undefined);
	const mouse = useRef<Point>({ x: 640, y: 400 });
	const [link, setLink] = useState<ScreenLink>();
	const [shows, setShows] = useState(false);
	const [lost, setLost] = useState(false);
	const [near, setNear] = useState(false);

	const sizes = useCallback(() => {
		const [picture, space] = [canvas.current, room.current];
		if (picture === null || space === null || space.clientWidth === 0 || space.clientHeight === 0) return undefined;
		return {
			screen: { width: picture.width, height: picture.height },
			space: { width: space.clientWidth, height: space.clientHeight },
		};
	}, []);
	/** Puts the picture where it lies now, straight on the element: it moves with every step of a finger. */
	const lay = useCallback(
		(next: Lies | undefined) => {
			lies.current = next;
			const size = sizes();
			if (canvas.current === null || size === undefined) return;
			canvas.current.style.transform =
				next === undefined ? "" : `translate(${next.x}px, ${next.y}px) scale(${next.scale})`;
			if (next === undefined) return;
			const { x, y } = mouse.current;
			if (arrow.current !== null)
				arrow.current.style.transform = `translate(${next.x + x * next.scale}px, ${next.y + y * next.scale}px)`;
			setNear(next.scale > wholeScale(size.screen, size.space) * 1.02);
		},
		[sizes],
	);
	const zoomTo = useCallback(
		(scale: number | undefined) => {
			const size = sizes();
			const now = lies.current;
			// It is small again, and lies nowhere of its own.
			if (size === undefined || now === undefined) return;
			if (scale === undefined) return lay(whole(size.screen, size.space));
			const at = { x: now.x + mouse.current.x * now.scale, y: now.y + mouse.current.y * now.scale };
			const next = grown(now, scale / now.scale, at, size.screen, size.space);
			lay(showing(next, mouse.current, size.screen, size.space));
		},
		[sizes, lay],
	);
	const onPointer = useCallback(
		(at: Point) => {
			mouse.current = at;
			const size = sizes();
			if (lies.current === undefined || size === undefined) return;
			lay(showing(lies.current, at, size.screen, size.space));
		},
		[sizes, lay],
	);

	useEffect(() => {
		let gone = false;
		let opened: ScreenLink | undefined;
		void open().then((way) => {
			const target = canvas.current;
			if (gone || way === undefined || target === null) return;
			if (way.mouse !== undefined) mouse.current = way.mouse;
			opened = connectScreen(new URL(way.path, location.origin.replace(/^http/, "ws")).href, target, {
				mouse: way.mouse,
				onReady: () => setShows(true),
				onClosed: () => {
					if (!gone) setLost(true);
				},
				onPointer,
			});
			setLink(opened);
			onLink(opened);
		});
		return () => {
			gone = true;
			opened?.close();
			onLink(undefined);
		};
	}, [open, onLink, onPointer]);
	useEffect(() => {
		if (!lost) return;
		const again = setTimeout(onLost, 1500);
		return () => clearTimeout(again);
	}, [lost, onLost]);
	useEffect(() => {
		link?.setWrites(writes);
		if (writes && !zooms) canvas.current?.focus();
	}, [writes, zooms, link]);

	useLayoutEffect(() => {
		const space = room.current;
		if (!zooms || space === null) return;
		let least = 0;
		const fit = () => {
			const size = sizes();
			if (size === undefined) return;
			const now = lies.current;
			// The whole of it stays the whole of it when the phone turns or its keyboard opens.
			if (now === undefined || now.scale <= least * 1.02) lay(whole(size.screen, size.space));
			else lay(showing(settle(now, size.screen, size.space), mouse.current, size.screen, size.space));
			least = wholeScale(size.screen, size.space);
		};
		fit();
		const watch = new ResizeObserver(fit);
		watch.observe(space);
		return () => {
			watch.disconnect();
			lay(undefined);
		};
	}, [zooms, sizes, lay]);
	// The arrow comes later than the picture: put it where the mouse is.
	useLayoutEffect(() => {
		if (zooms && writes && shows && lies.current !== undefined) lay(lies.current);
	}, [zooms, writes, shows, lay]);
	// Closer for as long as someone types, unless they had it closer already.
	useEffect(() => {
		const now = lies.current;
		if (!reads || !zooms || now === undefined || now.scale >= READS) return;
		zoomTo(READS);
		return () => zoomTo(now.scale);
	}, [reads, zooms, zoomTo]);

	const acts = useMemo<FingerActs>(() => {
		const wheel = new Wheel((button) => {
			if (link !== undefined) click(link, button);
		});
		/** The wheel turns what is under the mouse, so the mouse goes to the finger first. */
		let there = false;
		const scroll = (dx: number, dy: number, x: number, y: number) => {
			if (!there) go(x, y);
			there = true;
			wheel.slide(dx, dy);
		};
		const go = (x: number, y: number) => {
			if (canvas.current === null) return;
			const spot = spotOn(canvas.current, x, y);
			link?.moveTo(spot.x, spot.y);
		};
		const drag = (dx: number, dy: number, grow: number, x: number, y: number) => {
			const [size, now, box] = [sizes(), lies.current, room.current?.getBoundingClientRect()];
			if (size === undefined || now === undefined || box === undefined) return false;
			const moved = { ...now, x: now.x + dx, y: now.y + dy };
			lay(grown(moved, grow, { x: x - box.left, y: y - box.top }, size.screen, size.space));
			return true;
		};
		return {
			land: () => {
				there = false;
				wheel.rest();
			},
			tap: (fingers, x, y) => {
				if (link === undefined) return;
				go(x, y);
				click(link, fingers > 1 ? RIGHT : LEFT);
			},
			hold: (x, y) => {
				if (link === undefined || !writes) return;
				go(x, y);
				click(link, RIGHT);
				navigator.vibrate?.(12);
			},
			slide: (dx, dy, _speed, x, y) => {
				const [size, now] = [sizes(), lies.current];
				const closer =
					size !== undefined && now !== undefined && now.scale > wholeScale(size.screen, size.space) * 1.02;
				if (closer) return void drag(dx, dy, 1, 0, 0);
				scroll(dx, dy, x, y);
			},
			pair: (dx, dy, grow, x, y) => {
				if (!drag(dx, dy, grow, x, y)) scroll(dx, dy, x, y);
			},
		};
	}, [link, writes, lay, sizes]);
	const fingers = useFingers(acts);
	return (
		<div
			className={styles.room}
			data-hands={zooms || writes ? "" : undefined}
			data-zooms={zooms ? "" : undefined}
			ref={room}
		>
			<canvas
				aria-label="The computer’s screen"
				className={styles.screen}
				data-shows={shows ? "" : undefined}
				height={800}
				ref={canvas}
				role="img"
				tabIndex={writes ? 0 : -1}
				width={1280}
				{...fingers}
			/>
			{zooms && writes && shows ? (
				<svg aria-hidden="true" className={styles.arrow} ref={arrow} viewBox="0 0 20 24">
					<path d="M1.5 1.5v18l4.6-4.2 3 7 3.4-1.5-3-6.8h6.4z" />
				</svg>
			) : null}
			{zooms && shows ? (
				<button className={styles.zoom} onClick={() => zoomTo(near ? undefined : READS)} type="button">
					{near ? "Whole screen" : "Zoom in"}
				</button>
			) : null}
		</div>
	);
}
