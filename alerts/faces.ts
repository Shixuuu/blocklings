// A bot's block as a picture, for the notifications of a computer; and the small PNG writer behind it, which also
// draws what an iPhone shows while Pi starts. Flat rectangles are all either needs.

import { crc32, deflateSync } from "node:zlib";
import { SHAPES } from "../block-shapes.ts";
import type { Bot, Piece, Tint } from "../model.ts";
import type { Face } from "./contract.ts";

/** The blocks' own colours, as in `block.module.css`. */
const TINTS: Readonly<Record<Tint, string>> = {
	blue: "#0082e6",
	yellow: "#f7a600",
	violet: "#8b5cf6",
	green: "#34a270",
	coral: "#e85d75",
	cyan: "#1ea3b5",
	orange: "#ff5229",
};

type Look = Pick<Bot, "piece" | "tint">;

export function faceOf({ piece, tint }: Look): Face {
	const { cells, face } = SHAPES[piece];
	return { name: `${piece}-${tint}`, tint: TINTS[tint], cells, eyes: face };
}

/** `[left, top, width, height, colour]`, in pixels. */
export type Rect = readonly [number, number, number, number, string];

/** Rectangles over a colour (none: see-through), the later over the earlier, as a PNG. */
export function draw(width: number, height: number, rects: readonly Rect[], ground?: string): Buffer {
	const row = width * 4 + 1;
	const pixels = Buffer.alloc(row * height);
	const paint = ([left, top, wide, high, colour]: Rect) => {
		const pixel = Buffer.from(`${colour.slice(1)}ff`, "hex");
		const from = Math.max(0, Math.round(left));
		const to = Math.min(width, Math.round(left + wide));
		const until = Math.min(height, Math.round(top + high));
		for (let y = Math.max(0, Math.round(top)); y < until; y++)
			pixels.fill(pixel, y * row + 1 + from * 4, y * row + 1 + to * 4);
	};
	if (ground !== undefined) paint([0, 0, width, height, ground]);
	for (const rect of rects) paint(rect);
	const head = Buffer.alloc(13);
	head.writeUInt32BE(width, 0);
	head.writeUInt32BE(height, 4);
	// Eight bits each of red, green, blue and alpha.
	head.set([8, 6], 8);
	return Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk("IHDR", head),
		chunk("IDAT", deflateSync(pixels)),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

function chunk(name: string, data: Buffer): Buffer {
	const body = Buffer.concat([Buffer.from(name, "latin1"), data]);
	const size = Buffer.alloc(4);
	size.writeUInt32BE(data.length);
	const sum = Buffer.alloc(4);
	sum.writeUInt32BE(crc32(body));
	return Buffer.concat([size, body, sum]);
}

const SIDE = 192;

/** The picture of `<piece>-<tint>`; `undefined`: there is no such block. */
export function facePicture(name: string): Buffer | undefined {
	const [piece = "", tint = ""] = name.split("-");
	if (!Object.hasOwn(SHAPES, piece) || !Object.hasOwn(TINTS, tint)) return undefined;
	const { cells, eyes, tint: colour } = faceOf({ piece: piece as Piece, tint: tint as Tint });
	const { columns, rows } = SHAPES[piece as Piece];
	const cell = Math.floor(SIDE / Math.max(columns, rows, 3));
	const left = (SIDE - columns * cell) / 2;
	const top = (SIDE - rows * cell) / 2;
	const eye = (at: number): Rect => [
		left + (eyes[0] + at / 6) * cell,
		top + (eyes[1] + 2 / 6) * cell,
		cell / 6,
		cell / 3,
		"#ffffff",
	];
	const body = cells.map(([x, y]): Rect => [left + x * cell, top + y * cell, cell, cell, colour]);
	return draw(SIDE, SIDE, [...body, eye(1), eye(4)]);
}

/** Pi's mark: its cells, four wide and high. */
const MARK: readonly Rect[] = [
	[0, 0, 3, 1, "#e48a7a"],
	[2, 1, 1, 1, "#e48a7a"],
	[0, 1, 1, 3, "#4f8eb3"],
	[1, 2, 1, 1, "#4f8eb3"],
	[3, 2, 1, 2, "#eab65d"],
];
const GROUNDS = { light: "#fcfcfc", dark: "#1b1b1b" } as const;
/** No screen of a phone or tablet is larger, and nobody has this computer draw one that is. */
const MOST = 3200;

/** Pi's mark in the middle of a screen, `<width>x<height>-<light|dark>`; `undefined`: no such screen. */
export function launchPicture(name: string): Buffer | undefined {
	const match = /^(\d{3,4})x(\d{3,4})-(light|dark)$/.exec(name);
	if (match === null) return undefined;
	const [width, height] = [Number(match[1]), Number(match[2])];
	if (width > MOST || height > MOST) return undefined;
	const cell = Math.round(Math.min(width, height) / 18);
	const left = Math.round(width / 2 - 2 * cell);
	const top = Math.round(height / 2 - 2 * cell);
	const mark = MARK.map(
		([x, y, wide, high, colour]): Rect => [left + x * cell, top + y * cell, wide * cell, high * cell, colour],
	);
	return draw(width, height, mark, GROUNDS[match[3] as keyof typeof GROUNDS]);
}
