// The seven falling blocks as cells, and how several of them come to rest on a floor ten cells wide.

import type { Piece } from "./model.ts";

type Shape = {
	/** Filled cells, `[column, row]` from the top left. */
	readonly cells: readonly (readonly [number, number])[];
	readonly columns: number;
	readonly rows: number;
	/** The cell the eyes sit in; half a cell in for the pieces with an even middle. */
	readonly face: readonly [number, number];
};

export const SHAPES: Readonly<Record<Piece, Shape>> = {
	I: shape(["XXXX"], [1.5, 0]),
	O: shape(["XX", "XX"], [0.5, 0]),
	T: shape([".X.", "XXX"], [1, 1]),
	S: shape([".XX", "XX."], [1, 0]),
	Z: shape(["XX.", ".XX"], [1, 1]),
	J: shape(["X..", "XXX"], [1, 1]),
	L: shape(["..X", "XXX"], [1, 1]),
};

function shape(rows: readonly string[], face: readonly [number, number]): Shape {
	const cells = rows.flatMap((row, y) => [...row].flatMap((cell, x) => (cell === "X" ? [[x, y] as const] : [])));
	return { cells, columns: rows[0]!.length, rows: rows.length, face };
}

/** As wide as the original's well. */
export const WELL_COLUMNS = 10;

export type Rested = {
	readonly column: number /** Rows of the piece's lowest cell above the floor. */;
	readonly height: number;
};

/** Where each piece lands, dropped one after another to the lowest free spot, the leftmost of equals. */
export function settle(pieces: readonly Piece[]): readonly Rested[] {
	const tops: number[] = Array.from({ length: WELL_COLUMNS }, () => 0);
	return pieces.map((piece) => {
		const { cells, columns, rows } = SHAPES[piece];
		let best: Rested = { column: 0, height: Number.POSITIVE_INFINITY };
		for (let column = 0; column + columns <= WELL_COLUMNS; column++) {
			const height = Math.max(...cells.map(([x, y]) => tops[column + x]! - (rows - 1 - y)), 0);
			if (height < best.height) best = { column, height };
		}
		for (const [x, y] of cells) {
			const top = best.height + (rows - y);
			tops[best.column + x] = Math.max(tops[best.column + x]!, top);
		}
		return best;
	});
}
