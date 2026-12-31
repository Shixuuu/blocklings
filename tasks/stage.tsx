// Where a figure of the board acts: a canvas, redrawn twelve times a second while it is on the screen. All of a page's
// share one clock. With reduced motion, or the animations switched off, each is one still picture.

import { useEffect, useRef } from "react";
import type { Piece, Tint } from "../model.ts";
import styles from "./board.module.css";
import type { GoalIcon, Scene } from "./model.ts";
import { act, type Pen, STAGE, thing } from "./scene.ts";

const EVERY = 83;

type Player = {
	readonly canvas: HTMLCanvasElement;
	/** Draws the moment `now`; `whole`: the screen's pixels to one of the figure's. */
	readonly draw: (pen: Pen, now: number, still: boolean, whole: number) => void;
	readonly still: boolean;
	seen: boolean;
};

const players = new Set<Player>();
let last = 0;
let running = false;

function paint(player: Player, now: number, still: boolean): void {
	const { canvas, draw } = player;
	const pen = canvas.getContext("2d");
	const width = canvas.clientWidth;
	if (pen === null || width === 0) return;
	const whole = Math.max(1, Math.floor((width * (globalThis.devicePixelRatio || 1)) / STAGE.width));
	if (canvas.width !== STAGE.width * whole) {
		canvas.width = STAGE.width * whole;
		canvas.height = STAGE.height * whole;
	}
	pen.setTransform(1, 0, 0, 1, 0, 0);
	pen.clearRect(0, 0, canvas.width, canvas.height);
	pen.setTransform(whole, 0, 0, whole, 0, 0);
	draw(pen, now, still, whole);
}

function turn(now: number): void {
	const moving = [...players].some(({ still, seen }) => seen && !still);
	if (!moving) {
		running = false;
		return;
	}
	if (now - last >= EVERY - 8 && !document.hidden) {
		last = now;
		for (const player of players) if (player.seen && !player.still) paint(player, now, false);
	}
	requestAnimationFrame(turn);
}

function start(): void {
	if (running) return;
	running = true;
	requestAnimationFrame(turn);
}

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function Stage({
	draw,
	say,
	still,
	of,
}: {
	readonly draw: Player["draw"];
	readonly say: string;
	readonly still: boolean;
	/** What it shows: another one begins anew. */
	readonly of: string;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const newest = useRef(draw);
	newest.current = draw;
	// biome-ignore lint/correctness/useExhaustiveDependencies: `of` has it drawn anew where nothing moves
	useEffect(() => {
		const at = canvas.current;
		if (at === null) return;
		const quiet = still || calm();
		const player: Player = {
			canvas: at,
			draw: (pen, now, isStill, whole) => newest.current(pen, now, isStill, whole),
			still: quiet,
			seen: false,
		};
		players.add(player);
		const sizes = new ResizeObserver(() => paint(player, performance.now(), quiet));
		sizes.observe(at);
		const seen = new IntersectionObserver(([entry]) => {
			player.seen = entry?.isIntersecting === true;
			if (player.seen && !quiet) start();
		});
		seen.observe(at);
		paint(player, performance.now(), quiet);
		return () => {
			players.delete(player);
			sizes.disconnect();
			seen.disconnect();
		};
	}, [still, of]);
	return (
		<span className={styles.stage}>
			<canvas aria-label={say} ref={canvas} role="img" />
		</span>
	);
}

const SAYS: Readonly<Record<Scene, string>> = {
	laptop: "Running something",
	hammer: "Building",
	write: "Writing",
	read: "Reading",
	ask: "Needs you",
	clock: "Waiting for its time",
	idle: "Here",
	sleep: "Asleep",
	done: "Done",
};

export function Actor({
	bot,
	scene,
	still = false,
}: {
	readonly bot: { readonly piece: Piece; readonly tint: Tint };
	readonly scene: Scene;
	readonly still?: boolean;
}) {
	const began = useRef<{ readonly scene: Scene; readonly at: number }>(undefined);
	return (
		<Stage
			draw={(pen, now, isStill) => {
				// It falls in once; from then on a new scene only changes what it does.
				if (began.current?.scene !== scene)
					began.current = { scene, at: began.current === undefined ? now : now - 700 };
				act(pen, bot, scene, now - began.current.at, isStill);
			}}
			of={`${bot.piece}${bot.tint}${scene}`}
			say={SAYS[scene]}
			still={still}
		/>
	);
}

export function Thing({
	icon,
	title,
	off,
	glad,
	still = false,
}: {
	readonly icon: GoalIcon;
	readonly title: string;
	readonly off: boolean;
	/** Counts the times progress came in while it is shown. */
	readonly glad: number;
	readonly still?: boolean;
}) {
	const cheer = useRef<{ readonly glad: number; readonly at: number }>({ glad, at: Number.NEGATIVE_INFINITY });
	return (
		<Stage
			draw={(pen, now, isStill, whole) => {
				if (cheer.current.glad !== glad) cheer.current = { glad, at: now };
				thing(pen, icon, now, { still: isStill, off, whole, ...(isStill ? {} : { glad: now - cheer.current.at }) });
			}}
			of={`${icon}${off}`}
			say={title}
			still={still}
		/>
	);
}
