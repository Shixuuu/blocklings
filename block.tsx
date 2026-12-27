// A bot's body: its falling block, four lit cells with two eyes, moving as it feels. Decorative; words beside it say
// the same. Drawn in one place, so a bot looks alike in the roster, its chat and its computer.

import { type CSSProperties, useState } from "react";
import styles from "./block.module.css";
import { SHAPES } from "./block-shapes.ts";
import type { Piece, Tint } from "./model.ts";

/** What a bot is up to, shown by movement. */
export type Mood = "idle" | "working" | "waiting" | "asleep" | "stuck" | "held";

/** A cell's side in the drawing's own units. */
const U = 6;

export function Block({
	piece,
	tint,
	mood = "idle",
	cell = 8,
	still = false,
}: {
	readonly piece: Piece;
	readonly tint: Tint;
	readonly mood?: Mood;
	/** A cell's side in pixels. */
	readonly cell?: number;
	/** No movement of its own (many in a list). */
	readonly still?: boolean;
}) {
	const { cells, columns, rows, face } = SHAPES[piece];
	const style: CSSProperties & { "--delay": string } = { "--delay": `${-(piece.charCodeAt(0) % 7) * 0.6}s` };
	return (
		<svg
			aria-hidden="true"
			className={styles.block}
			data-mood={mood}
			data-still={still ? "" : undefined}
			data-tint={tint}
			height={rows * cell}
			style={style}
			viewBox={`0 0 ${columns * U} ${rows * U}`}
			width={columns * cell}
		>
			<g className={styles.body}>
				{cells.map(([x, y]) => (
					<g key={`${x}:${y}`} transform={`translate(${x * U} ${y * U})`}>
						<rect className={styles.face} height={U} width={U} />
						<path className={styles.lit} d={`M0 0H${U}L${U - 1} 1H1V${U - 1}L0 ${U}Z`} />
						<path className={styles.shade} d={`M${U} ${U}H0L1 ${U - 1}H${U - 1}V1L${U} 0Z`} />
					</g>
				))}
				<g transform={`translate(${face[0] * U} ${face[1] * U})`}>
					<rect className={styles.eye} height="2" width="1" x="1" y="2" />
					<rect className={styles.eye} height="2" width="1" x="4" y="2" />
				</g>
			</g>
		</svg>
	);
}

/** A block that turns a quarter when pressed, as the falling ones do. */
export function TurningBlock(props: Parameters<typeof Block>[0]) {
	const [turns, setTurns] = useState(0);
	return (
		<button
			aria-label="Turn"
			className={styles.turning}
			onClick={() => setTurns((before) => before + 1)}
			style={{ transform: `rotate(${turns * 90}deg)` }}
			tabIndex={-1}
			type="button"
		>
			<Block {...props} />
		</button>
	);
}

/** The columns of a full row. */
const ROW = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/** A full row clearing: something just got done. Plays once when it mounts. */
export function RowClear({ tint }: { readonly tint: Tint }) {
	return (
		<span aria-hidden="true" className={styles.row} data-tint={tint}>
			{ROW.map((column) => (
				<i key={column} style={{ animationDelay: `${Math.abs(column - 4.5) * 34}ms` }} />
			))}
		</span>
	);
}

/** Something is on its way: a small block falling, turning and landing. */
export function Falling() {
	return (
		<span aria-label="Loading" className={styles.falling} role="img">
			<Block cell={7} piece="T" still tint="violet" />
		</span>
	);
}
