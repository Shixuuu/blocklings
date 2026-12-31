// The bots on the Tasks board as little actors, each at what it does now: at a laptop, hammering, writing, reading,
// asking, waiting beside its alarm clock, asleep. Drawn pixel by pixel, six to a cell of its block, twelve steps a second,
// as the dictation bot of the Android app is. Goals are things with a face. No page in here: a canvas draws it on the
// board, and `svgOf` as a still picture for the phone's widget.

import { SHAPES } from "../block-shapes.ts";
import type { Piece, Tint } from "../model.ts";
import type { GoalIcon, Scene } from "./model.ts";

/** What is drawn on, as much of a canvas as this needs. */
export type Pen = {
	fillStyle: unknown;
	globalAlpha: number;
	fillRect(left: number, top: number, width: number, height: number): void;
	save(): void;
	restore(): void;
	translate(x: number, y: number): void;
	scale(x: number, y: number): void;
};

/** The size of a scene, in its own pixels. */
export const STAGE = { width: 42, height: 31 } as const;
/** How long one step lasts. */
const STEP = 83;
const FLOOR = STAGE.height - 5;

type Shades = readonly [face: string, lit: string, shade: string];
/** As `block.module.css` has them: a canvas reads no stylesheet. */
export const SHADES: Readonly<Record<Tint, Shades>> = {
	blue: ["#0082e6", "#46a9fa", "#0065b3"],
	yellow: ["#f7a600", "#ffcb52", "#c98500"],
	violet: ["#8b5cf6", "#ae8dfb", "#6b3fd6"],
	green: ["#34a270", "#62c698", "#237a53"],
	coral: ["#e85d75", "#f58c9e", "#bd4058"],
	cyan: ["#1ea3b5", "#56c8d7", "#147c8b"],
	orange: ["#ff5229", "#ff8563", "#cb3a16"],
};

const INK: Readonly<Record<string, string>> = {
	v: "#8b5cf6",
	V: "#ae8dfb",
	w: "#ffffff",
	c: "#8a5a3a",
	r: "#e85d75",
	R: "#bd4058",
	y: "#ffbe2e",
	Y: "#c98500",
	k: "#2a2117",
	h: "#b07a45",
	m: "#a9afbd",
	M: "#d9dde6",
	l: "#b9b4a8",
	g: "#44ba82",
	o: "#ff7a3c",
	O: "#cb3a16",
};

/** Things, a letter of `INK` for each pixel. */
const THINGS = {
	cap: ["..vvv....", ".vVvvvv..", ".vvvvv.ww", "vvvvvv.ww", "wwwwwww.."],
	clock: [
		"..rrr...rrr..",
		".rRRr.k.rRRr.",
		".rr..kkk..rr.",
		"...rrrrrrr...",
		"..rwwwwwwwr..",
		".rwwwwwwwwwr.",
		".rwwwwwwwwwr.",
		".rwwwwwwwwwr.",
		".rwwwwwwwwwr.",
		".rwwwwwwwwwr.",
		"..rwwwwwwwr..",
		"...rrrrrrr...",
		"..RR.....RR..",
	],
	book: [
		"ccccccccccccc",
		"cwwwwwcwwwwwc",
		"cwlllwcwlllwc",
		"cwwwwwcwwwwwc",
		"cwllwwcwllwwc",
		"cwwwwwcwwwwwc",
		"cwlllwcwlllwc",
		"ccccccccccccc",
	],
	hammerUp: ["mmmmmm", "mMMMMm", "mmmmmm", "..hh..", "..hh..", "..hh..", "..hh.."],
	hammerDown: [".....mmm", ".....mMm", "hhhhhmMm", "hhhhhmMm", ".....mMm", ".....mmm"],
	sign: [
		"yyyyyyyyy",
		"yyyykyyyy",
		"yyyykyyyy",
		"yyyykyyyy",
		"yyyyyyyyy",
		"yyyykyyyy",
		"yyyyyyyyy",
		"....h....",
		"....h....",
		"....h....",
		"....h....",
		"....h....",
		"....h....",
		"....h....",
	],
	pen: ["...yk", "..yyy", ".yyy.", "wyy..", "kw..."],
	spark: [".w.", "www", ".w."],
	heart: [
		"............",
		"..rrr..rrr..",
		".rwwrrrrrrr.",
		".rwrrrrrrrR.",
		".rrrrrrrrrR.",
		".rrrrrrrrrR.",
		".rrrrrrrrrR.",
		"..rrrrrrrR..",
		"...rrrrrR...",
		"....rrrR....",
		".....rR.....",
		"............",
	],
	carrot: [
		"...g..g.....",
		"...gg.gg.g..",
		"....gggGg...",
		"..kooooooO..",
		"..kooooooO..",
		"..kooooooO..",
		"..kooooooO..",
		"...koooOO...",
		"...kooooO...",
		"....kooO....",
		".....oO.....",
		".....O......",
	],
	coin: [
		"....yyyy....",
		"..yyccccyy..",
		".yccyyyyyyY.",
		".ycyyyyyyyY.",
		"ycyyyyyyyyyY",
		"ycyyyyyyyyyY",
		"yyyyyyyyyyyY",
		"yyyyyyyyyyyY",
		".yyyyyyyyyY.",
		".yyyyyyyyYY.",
		"..YyyyyyYY..",
		"....YYYY....",
	],
	star: [
		".....yy.....",
		".....yy.....",
		"....ycyy....",
		"....ycyY....",
		"yyyycyyyyyyY",
		".ycyyyyyyyY.",
		"..yyyyyyyY..",
		"..yyyyyyyY..",
		"..yyyyyyyY..",
		".yyyyYYyyyY.",
		".yyYY..YYyY.",
		".YY......YY.",
	],
} as const;

type Eyes = "open" | "wide" | "down" | "blink" | "shut" | "happy";

const clamp = (value: number, most: number) => Math.min(most, Math.max(0, value));

function dot(pen: Pen, colour: string, left: number, top: number, width = 1, height = 1): void {
	pen.fillStyle = colour;
	pen.fillRect(left, top, width, height);
}

function put(
	pen: Pen,
	name: keyof typeof THINGS,
	left: number,
	top: number,
	inks: Readonly<Record<string, string>> = {},
): void {
	const colours = { ...INK, ...inks };
	THINGS[name].forEach((row, y) => {
		for (let x = 0; x < row.length; ) {
			let run = 1;
			while (row[x + run] === row[x]) run++;
			const colour = colours[row[x]!];
			if (colour !== undefined) dot(pen, colour, left + x, top + y, run);
			x += run;
		}
	});
}

function cube(pen: Pen, left: number, top: number, [face, lit, shade]: Shades): void {
	dot(pen, face, left, top, 6, 6);
	dot(pen, lit, left, top, 6);
	dot(pen, lit, left, top, 1, 6);
	dot(pen, shade, left, top + 5, 6);
	dot(pen, shade, left + 5, top, 1, 6);
}

/** Something faint for as long as `draw` takes. */
function faint(pen: Pen, alpha: number, draw: () => void): void {
	pen.globalAlpha = alpha;
	draw();
	pen.globalAlpha = 1;
}

/** How wide what stands beside the bot is, so that both are in the middle together. */
const BESIDE: Readonly<Record<Scene, number>> = {
	laptop: 14,
	hammer: 14,
	write: 12,
	read: 14,
	ask: 11,
	clock: 14,
	idle: 0,
	sleep: 0,
	done: 0,
};
/** The step each scene is shown at when nothing may move. */
const STILL: Readonly<Record<Scene, number>> = {
	laptop: 9,
	hammer: 3,
	write: 9,
	read: 4,
	ask: 2,
	clock: 3,
	idle: 4,
	sleep: 14,
	done: 3,
};

/** One moment of a bot, and what a scene gives it to do. */
type Play = {
	readonly pen: Pen;
	readonly shades: Shades;
	/** Steps since the scene began. */
	readonly step: number;
	/** The edges of the bot, and its height. */
	readonly left: number;
	readonly right: number;
	readonly high: number;
	/** How far it is off the floor; negative: up. */
	rise: number;
	/** How flat it is pressed, 0 to 1. */
	flat: number;
	eyes: Eyes;
	/** Where it looks: -1, 0 or 1. */
	look: number;
	mouth: boolean;
	readonly behind: (() => void)[];
	readonly before: (() => void)[];
	readonly hand: (left: number, top: number) => void;
	/** Holds a hand up at its left (-1) or right (1) edge. */
	readonly wave: (side: -1 | 1, up?: number) => void;
	/** Where the bubble of its breath is: the right of its face. */
	readonly nose: readonly [number, number];
	/** Its highest cell. */
	readonly crown: readonly [number, number];
	/** Eyes as the scene has them, but where it blinks. */
	readonly unless: (eyes: Eyes) => Eyes;
};

/** Where the clock's long hand points, round from twelve. */
const ROUND = [
	[0, -1],
	[1, -1],
	[1, 0],
	[1, 1],
	[0, 1],
	[-1, 1],
	[-1, 0],
	[-1, -1],
] as const;

const SCENES: Readonly<Record<Scene, (play: Play) => void>> = {
	laptop: (play) => {
		const { pen, step, right, hand, wave } = play;
		const [left, top, beat] = [right + 1, FLOOR - 11, step % 36];
		const glad = beat > 30;
		play.look = glad ? 0 : 1;
		play.eyes = glad ? "happy" : play.unless(beat % 12 < 6 ? "down" : "open");
		if (glad && beat % 4 < 2) play.rise = -1;
		const typed = glad ? 99 : Math.floor(beat * 0.6);
		play.behind.push(() => {
			dot(pen, "#4b4f5c", left + 2, top, 12, 9);
			dot(pen, "#171a22", left + 3, top + 1, 10, 7);
			let rest = typed;
			for (const [line, [indent, length, colour]] of (
				[
					[0, 5, "#62c698"],
					[2, 6, "#46a9fa"],
					[2, 4, "#ffcb52"],
				] as const
			).entries()) {
				const shown = clamp(rest, length);
				if (shown > 0) dot(pen, colour, left + 4 + indent, top + 2 + line * 2, shown);
				if (!glad && step % 6 < 3 && rest >= 0 && rest < length)
					dot(pen, "#ffffff", left + 4 + indent + shown, top + 2 + line * 2);
				rest -= length;
			}
			dot(pen, "#8d93a3", left, FLOOR - 2, 15, 2);
			dot(pen, "#c6cad4", left, FLOOR - 2, 15);
		});
		play.before.push(() => {
			if (!glad) return hand(left - 1 + (step % 4 < 2 ? 0 : 2), FLOOR - 5 + (step % 2));
			wave(1, beat % 4 < 2 ? 1 : 0);
			put(pen, "spark", left + 7, top - 5 + (beat % 4 < 2 ? 0 : 1), { w: "#ffcb52" });
		});
	},

	hammer: (play) => {
		const { pen, step, right, hand, wave } = play;
		const [beat, round, left] = [step % 10, Math.floor(step / 10) % 4, right + 7];
		const glad = round === 3;
		const hit = !glad && beat >= 4 && beat < 6;
		const built = round === 0 ? 1 : 2;
		const top = FLOOR - 6 * built;
		play.look = 1;
		play.eyes = glad ? "happy" : hit ? "shut" : play.unless("open");
		play.rise = glad ? (beat % 5 < 2 ? -2 : 0) : beat > 1 && beat < 4 ? -1 : 0;
		play.behind.push(() => {
			for (let at = 0; at < built; at++)
				cube(pen, left, FLOOR - 6 * (at + 1) + (hit && at === built - 1 ? 1 : 0), SHADES.yellow);
		});
		play.before.push(() => {
			if (glad) {
				wave(-1, beat % 4 < 2 ? 1 : 0);
				wave(1, beat % 4 < 2 ? 0 : 1);
				put(pen, "spark", left - 3, top - 6 + (beat % 4 < 2 ? 0 : 1), { w: "#ffcb52" });
				put(pen, "spark", left + 5, top - 4 + (beat % 4 < 2 ? 1 : 0));
			} else if (hit) {
				put(pen, "hammerDown", left - 6, top - 5);
				hand(left - 7, top - 3);
				for (const [x, y, way] of [
					[-2, -2, -1],
					[7, -3, 1],
					[8, 1, 1],
				] as const)
					dot(pen, "#ffe09a", left + x + (beat - 4) * way, top + y - (beat - 4));
			} else {
				const up = top - 12 - (beat > 1 && beat < 4 ? 1 : 0);
				put(pen, "hammerUp", left - 6, up);
				hand(left - 6, up + 5);
			}
		});
	},

	write: (play) => {
		const { pen, step, right, hand } = play;
		const [beat, left, top] = [step % 30, right + 2, FLOOR - 13];
		const written = Math.min(24, beat);
		play.look = 1;
		play.eyes = play.unless("down");
		play.rise = step % 8 < 2 ? -1 : 0;
		play.behind.push(() => {
			dot(pen, "#fbf6ea", left, top, 10, 12);
			dot(pen, "#cfc7b4", left, top + 11, 10);
			for (let line = 0; line < 4; line++) {
				const shown = clamp(written - line * 6, 6);
				if (shown > 0) dot(pen, "#7d7a75", left + 2, top + 2 + line * 2, shown);
			}
		});
		play.before.push(() => {
			const line = Math.min(3, Math.floor(written / 6));
			const at = written >= 24 ? 6 : written % 6;
			put(pen, "pen", left + 2 + at, top - 2 + line * 2, { y: "#ffcb52" });
			hand(left + 4 + at, top - 2 + line * 2);
		});
	},

	read: (play) => {
		const { pen, step, right, hand } = play;
		const [beat, left, top] = [step % 48, right + 1, FLOOR - 9];
		const turns = beat >= 44;
		play.look = turns || beat % 24 >= 12 ? 1 : 0;
		play.eyes = play.unless(turns ? "wide" : "down");
		play.rise = beat % 16 < 8 ? 0 : -1;
		play.behind.push(() => {
			put(pen, "book", left, top, { c: SHADES.coral[2] });
			// The page on its way over.
			const page = (
				[
					[9, 1, 3],
					[6, 2, 2],
					[4, 2, 2],
					[2, 1, 3],
				] as const
			)[beat - 44];
			if (page !== undefined) dot(pen, "#ffffff", left + page[0], top - page[1], page[2], 8);
		});
		play.before.push(() => hand(left - 1, FLOOR - 5));
	},

	ask: (play) => {
		const { pen, step, right, high, hand, wave } = play;
		const beat = step % 22;
		const up = beat < 12;
		play.rise = -([0, 2, 3, 3, 2, 0, 0, 2, 3, 3, 2, 0][beat] ?? 0);
		play.flat = beat === 0 || beat === 6 || beat === 12 ? 0.6 : 0;
		play.eyes = up ? "wide" : play.unless("open");
		play.mouth = up;
		play.before.push(() => {
			const left = right - 2 + (Math.floor(step / 3) % 2);
			const top = FLOOR - (high > 6 ? 20 : 15) + play.rise;
			put(pen, "sign", left, top);
			hand(left + 3, top + 12);
			wave(-1, step % 4 < 2 ? 1 : 0);
		});
	},

	// Beside its alarm clock: it taps along, looks away, yawns; the clock rings, it jumps, and pats it quiet.
	clock: (play) => {
		const { pen, shades, step, right, hand, wave } = play;
		const beat = step % 108;
		const ticks = beat < 84;
		const rings = beat >= 84 && beat < 97;
		const yawns = beat >= 54 && beat < 66;
		const tock = ticks && beat % 6 === 0;
		if (ticks) {
			play.look = beat >= 24 && beat < 40 ? -1 : 1;
			play.eyes = yawns ? "shut" : play.unless("open");
			play.mouth = yawns && beat > 55 && beat < 64;
			if (tock) play.flat = 0.35;
			if (yawns) play.rise = -1;
		} else if (rings) {
			play.eyes = "wide";
			play.mouth = true;
			play.rise = -([3, 5, 5, 3, 1, 0, 2, 3, 2, 0, 1, 1, 0][beat - 84] ?? 0);
		} else {
			play.look = 1;
			play.eyes = "happy";
		}
		const red = shades === SHADES.coral || shades === SHADES.orange;
		const left = right + 1 + (rings ? (beat % 2 === 0 ? -1 : 1) : 0);
		const top = FLOOR - 13 - (rings && beat % 4 < 2 ? 1 : 0);
		play.behind.push(() => {
			put(pen, "clock", left, top, red ? { r: SHADES.blue[0], R: SHADES.blue[2] } : {});
			const [x, y] = [left + 6, top + 7];
			// The short hand stays; the long one goes round until it stands at twelve and rings.
			dot(pen, "#6b6966", x, y, 3);
			const [dx, dy] = ROUND[ticks ? (Math.floor(beat / 6) + 2) % 8 : 0]!;
			for (let at = 1; at <= (dx !== 0 && dy !== 0 ? 2 : 3); at++) dot(pen, "#2a2117", x + dx * at, y + dy * at);
			dot(pen, "#2a2117", x, y);
			if (!rings) return;
			for (const [a, b] of beat % 4 < 2
				? [
						[-1, -2],
						[13, -2],
						[6, -3],
					]
				: [
						[-2, 0],
						[14, 0],
						[3, -2],
						[9, -2],
					])
				dot(pen, "#ffcb52", left + a!, top + b!, 1, 2);
		});
		play.before.push(() => {
			if (rings) {
				wave(-1, beat % 4 < 2 ? 2 : 0);
				wave(1, beat % 4 < 2 ? 0 : 2);
			} else if (ticks) {
				hand(right - 2, FLOOR - (tock || beat % 6 === 1 ? 5 : 3));
			} else hand(right + 4 + (beat % 4 < 2 ? 0 : 1), top - 2 + (beat % 4 < 2 ? 0 : 1));
		});
	},

	// Nothing under way just now: it stands about, looks round and hops a little.
	idle: (play) => {
		const { pen, step, right, high, wave } = play;
		const beat = step % 90;
		play.look = beat >= 18 && beat < 32 ? -1 : beat >= 40 && beat < 54 ? 1 : 0;
		play.flat = 0.25 * Math.max(0, Math.sin((step / 16) * Math.PI));
		const hums = beat >= 64 && beat < 82;
		if (!hums) {
			play.eyes = play.unless("open");
			return;
		}
		play.eyes = "happy";
		play.flat = 0;
		play.rise = beat % 6 < 3 ? -1 : 0;
		play.before.push(() => {
			wave(beat % 12 < 6 ? -1 : 1, 1);
			const up = Math.floor((beat - 64) / 3);
			const [x, y] = [right + 3 + (up % 2), FLOOR - high - up];
			dot(pen, "#a5a29d", x + 1, y, 1, 4);
			dot(pen, "#a5a29d", x + 2, y);
			dot(pen, "#a5a29d", x, y + 3, 2);
		});
	},

	sleep: (play) => {
		const { pen, step, left, high, nose, crown } = play;
		const beat = step % 40;
		play.eyes = "shut";
		play.flat = 0.35 * Math.max(0, Math.sin((step / 20) * Math.PI));
		const sunk = Math.round(play.flat * high * 0.18);
		play.before.push(() => {
			put(pen, "cap", left + crown[0] * 6 - 1, FLOOR - high + crown[1] * 6 - 4 + sunk);
			// A bubble at its nose, as large as its breath, that pops.
			const [x, y] = [nose[0], nose[1] + sunk];
			const size = beat < 28 ? 1 + Math.round((beat / 28) * 4) : 0;
			if (size > 0) {
				faint(pen, 0.85, () => dot(pen, "#bfe6ff", x, y - size + 2, size, size));
				dot(pen, "#ffffff", x, y - size + 2);
			} else if (beat < 31)
				for (const [a, b] of [
					[1, -3],
					[4, 0],
					[0, 2],
					[4, -3],
				] as const)
					dot(pen, "#bfe6ff", x + a, y + b);
		});
	},

	done: (play) => {
		const { pen, step, left, right, high, wave } = play;
		const beat = step % 8;
		play.rise = -([0, 3, 5, 6, 5, 3, 0, 0][beat] ?? 0);
		play.flat = beat === 0 || beat === 7 ? 0.6 : 0;
		play.eyes = "happy";
		play.before.push(() => {
			wave(-1, 1);
			wave(1, 1);
			put(pen, "spark", left - 6, FLOOR - high - 8 + (step % 4 < 2 ? 0 : 1), { w: "#ffcb52" });
			put(pen, "spark", right + 3, FLOOR - high - 6 + (step % 4 < 2 ? 1 : 0));
		});
	},
};

/** The time it falls in, and then lands, in milliseconds. */
const FALLS = 430;
const LANDS = 170;

/** Draws a bot `ms` after its scene began; `still`: one moment of it, for who wants no movement. */
export function act(
	pen: Pen,
	{ piece, tint }: { readonly piece: Piece; readonly tint: Tint },
	scene: Scene,
	ms: number,
	still = false,
): void {
	const { cells, columns, rows, face } = SHAPES[piece];
	const shades = SHADES[tint];
	const [width, high] = [columns * 6, rows * 6];
	const step = still ? STILL[scene] : Math.floor(ms / STEP);
	const left = Math.round((STAGE.width - width - BESIDE[scene]) / 2);
	const right = left + width;
	const middle = left + width / 2;
	const topOf = (column: number) => Math.min(...cells.filter(([x]) => x === column).map(([, y]) => y));
	const crown = [...cells].sort((a, b) => a[1] - b[1] || a[0] - b[0])[0]!;
	const blinks = step % 46 < 2;
	const hand = (x: number, y: number) => {
		dot(pen, shades[1], x, y, 3, 2);
		dot(pen, shades[2], x, y + 2, 3);
	};
	const play: Play = {
		...{ pen, shades, step, left, right, high, hand, crown },
		rise: 0,
		flat: 0,
		eyes: "open",
		look: 0,
		mouth: false,
		behind: [],
		before: [],
		wave: (side, up = 0) =>
			hand(
				side < 0 ? left - 2 : right - 1,
				FLOOR - high + topOf(side < 0 ? 0 : columns - 1) * 6 + play.rise - 1 - up,
			),
		nose: [left + face[0] * 6 + 6, FLOOR - high + face[1] * 6 + 3],
		unless: (eyes) => (blinks ? "blink" : eyes),
	};
	SCENES[scene](play);

	// It arrives: it falls, lands flat, and dust goes to both sides.
	const since = still ? Number.POSITIVE_INFINITY : ms;
	const arrives = since < FALLS + LANDS;
	if (since < FALLS) {
		play.rise = -Math.round((1 - (since / FALLS) ** 2) * 26);
		play.flat = 0;
		play.eyes = "wide";
	} else if (arrives) play.flat = 1 - (since - FALLS) / LANDS;
	if (!arrives) for (const draw of play.behind) draw();
	const dust = (since - FALLS) / 270;
	if (dust > 0 && dust < 1)
		faint(pen, 1 - dust, () => {
			for (const side of [-1, 1])
				for (let at = 0; at < 3; at++)
					dot(
						pen,
						shades[1],
						Math.round(middle + side * (width / 2 + 1 + dust * (3 + at * 2))),
						Math.round(FLOOR - 1 - Math.sin(dust * 3.1) * (2 + at)),
					);
		});

	pen.save();
	pen.translate(middle, FLOOR + play.rise);
	pen.scale(1 + play.flat * 0.1, 1 - play.flat * 0.18);
	for (const [x, y] of cells) cube(pen, x * 6 - width / 2, y * 6 - high, shades);
	look(pen, face[0] * 6 - width / 2, face[1] * 6 - high, play);
	pen.restore();
	if (!arrives) for (const draw of play.before) draw();
}

/** For each: the left of its first eye, its top, width and height; the second is as far in from the other side. */
const EYES: Readonly<Record<Eyes, readonly [number, number, number, number]>> = {
	open: [1, 2, 1, 2],
	wide: [1, 1, 1, 3],
	down: [1, 3, 1, 2],
	blink: [1, 3, 1, 0.6],
	shut: [0, 3, 2, 0.8],
	happy: [1, 1, 1, 2],
};

function look(pen: Pen, left: number, top: number, { eyes, look: aside, mouth }: Play): void {
	const [x, y, width, height] = EYES[eyes];
	const calm = eyes === "happy" || eyes === "shut";
	const to = left + (calm ? 0 : aside);
	dot(pen, "#ffffff", to + x, top + y, width, height);
	dot(pen, "#ffffff", to + 6 - x - width, top + y, width, height);
	if (calm)
		faint(pen, 0.75, () => {
			for (const cheek of [0, 5]) dot(pen, "#ffc2cc", left + cheek, top + (eyes === "shut" ? 4 : 3));
		});
	if (eyes === "happy") {
		dot(pen, "#3a1420", left + 1, top + 3.5, 4);
		dot(pen, "#3a1420", left + 2, top + 4.5, 2);
	} else if (mouth) dot(pen, "#3a1420", left + 2, top + 4.5, 2, 1.5);
}

/** How long a goal's thing is glad of progress. */
export const GLAD = 1600;

/**
 * Draws a goal's thing `ms` after it came; `glad`: how long ago progress came in; `off`: the goal is paused. `whole`:
 * how many of the screen's pixels make one of these, so that its own stay even.
 */
export function thing(
	pen: Pen,
	icon: GoalIcon,
	ms: number,
	{
		still = false,
		glad = GLAD,
		off = false,
		whole = 1,
	}: {
		readonly still?: boolean;
		readonly glad?: number;
		readonly off?: boolean;
		readonly whole?: number;
	} = {},
): void {
	const step = still ? 4 : Math.floor(ms / STEP);
	const cheers = glad < GLAD && !off;
	let [rise, wide, tall, sway, happy] = [0, 1, 1, 0, cheers];
	if (cheers) rise = -([0, 3, 5, 6, 5, 3, 0, 0][Math.floor(glad / STEP) % 8] ?? 0);
	else if (!still && !off) {
		if (icon === "heart") {
			const beat = step % 14;
			wide = tall = beat < 2 ? 1.12 : beat >= 4 && beat < 6 ? 1.08 : 1;
			happy = step % 84 > 70;
		} else if (icon === "coin") {
			const beat = step % 44;
			wide = [0.7, 0.25, -0.25, -0.7, -0.7, -0.25, 0.25, 0.7][beat - 36] ?? 1;
			happy = beat < 8;
		} else {
			sway = [0, -0.1, -0.1, 0, 0.1, 0.1][Math.floor((step % 24) / 4)]!;
			happy = step % 24 >= 16 && step % 96 > 70;
		}
	}
	const even = (size: number) => (Math.sign(size) * Math.max(1, Math.round(Math.abs(size) * whole))) / whole;
	const middle = STAGE.width / 2;
	const shut = off || (!still && step % 50 < 2);
	const face = icon === "coin" ? 5 : icon === "star" ? 6 : 4;
	const ink = icon === "heart" ? "#4a1022" : "#3a1a08";
	const lit = icon === "coin" || icon === "star" ? { ...INK, c: "#ffe09a" } : INK;
	pen.save();
	pen.translate(middle, FLOOR + rise);
	pen.scale(even(1.5 * wide), even(1.5 * tall));
	pen.translate(-6, -12);
	faint(pen, off ? 0.5 : 1, () => {
		// It sways row by row, so its pixels stay square.
		THINGS[icon].forEach((row, y) => {
			[...row].forEach((letter, x) => {
				const colour = (lit as Readonly<Record<string, string>>)[letter];
				if (colour !== undefined) dot(pen, colour, x + Math.round(sway * (11 - y)), y);
			});
		});
		const at = Math.round(sway * 6);
		if (shut) for (const eye of [3.5, 7]) dot(pen, ink, at + eye, face + 1, 1.5, 0.7);
		else if (happy)
			for (const eye of [3, 6.5]) {
				dot(pen, ink, at + eye, face + 1);
				dot(pen, ink, at + eye + 0.8, face + 0.2);
				dot(pen, ink, at + eye + 1.6, face + 1);
			}
		else for (const eye of [3.8, 7.2]) dot(pen, ink, at + eye, face, 1, 2);
		dot(pen, ink, at + 5.2, face + 2.4, 1.6, 0.8);
	});
	pen.restore();
	if (!cheers) return;
	put(pen, "spark", middle - 14, FLOOR - 19 + (step % 4 < 2 ? 0 : 1), { w: "#ffcb52" });
	put(pen, "spark", middle + 11, FLOOR - 16 + (step % 4 < 2 ? 1 : 0));
}

/** What `draw` draws as an SVG picture, for where nothing moves. */
export function svgOf(draw: (pen: Pen) => void): string {
	const rects: string[] = [];
	let at = { x: 0, y: 0, across: 1, down: 1 };
	const kept: (typeof at)[] = [];
	const round = (value: number) => Math.round(value * 100) / 100;
	const pen: Pen = {
		fillStyle: "",
		globalAlpha: 1,
		fillRect(left, top, width, height) {
			const box = [at.x + left * at.across, at.y + top * at.down, width * at.across, height * at.down].map(round);
			const faded = pen.globalAlpha === 1 ? "" : ` opacity="${round(pen.globalAlpha)}"`;
			rects.push(
				`<rect x="${box[0]}" y="${box[1]}" width="${box[2]}" height="${box[3]}" fill="${pen.fillStyle}"${faded}/>`,
			);
		},
		save: () => void kept.push(at),
		restore: () => {
			at = kept.pop() ?? at;
		},
		translate: (x, y) => {
			at = { ...at, x: at.x + x * at.across, y: at.y + y * at.down };
		},
		scale: (x, y) => {
			at = { ...at, across: at.across * x, down: at.down * y };
		},
	};
	draw(pen);
	return (
		`<svg viewBox="0 0 ${STAGE.width} ${STAGE.height}" shape-rendering="crispEdges" aria-hidden="true">` +
		`${rects.join("")}</svg>`
	);
}
