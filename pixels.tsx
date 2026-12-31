// The small pixel drawings of a chat's moments (moments.tsx): a brain, a letter and what set a run off (a clock, a
// heart, a bolt), a sign for each pixel, as high as a bot's block beside them and of the same pixels; and the tile that
// counts a streak of runs.

import styles from "./moments.module.css";

const BRAIN = drawn([
	"....oooooooo....",
	"..oolllpspplloo.",
	".ollppppspppplpo",
	".olpssspspsssppo",
	"olpsppppspppsppo",
	"olppppssspppppso",
	"opssspppppsssppo",
	"opppsppsppspppso",
	".osppppssppppso.",
	"..ooosssoossoo..",
	".....ooossso....",
	"........ooo.....",
]);

const LETTER = drawn([
	"oooooooooooooooo",
	"offwwwwwwwwwwffo",
	"owwffwwwwwwffwwo",
	"owwwwffwwffwwwwo",
	"owwwwwwffwwwwwwo",
	"owwwwwttttwwwwwo",
	"owwwwwttttwwwwwo",
	"owwwwwwttwwwwwwo",
	"owwwwwwwwwwwwwwo",
	"owwwwwwwwwwwwwwo",
	"owwwwwwwwwwwwwwo",
	"oooooooooooooooo",
]);

const CLOCK = drawn([
	"....oooooo....",
	"..ooffffffoo..",
	".offffhhffffo.",
	".offffhhffffo.",
	"offfffhhfffffo",
	"offfffhhfffffo",
	"offfffhhhhfffo",
	"offffffffffffo",
	".offffffffffo.",
	".offffffffffo.",
	"..ooffffffoo..",
	"....oooooo....",
]);

const HEART = drawn([
	"..ooo....ooo..",
	".orrro..orrro.",
	"orwwrroorrrrro",
	"orwrrrrrrrrrro",
	"orrrrrrrrrrrro",
	"orrrrrrrrrrrro",
	".orrrrrrrrrro.",
	"..orrrrrrrro..",
	"...orrrrrro...",
	"....orrrro....",
	".....orro.....",
	"......oo......",
]);

const BOLT = drawn([
	"......ooooo...",
	".....obbbbo...",
	"....obbbbo....",
	"...obbbbo.....",
	"..obbbbooooo..",
	".obbbbbbbbbo..",
	".ooooobbbbo...",
	".....obbbo....",
	"....obbbo.....",
	"....obbo......",
	"...obo........",
	"...oo.........",
]);

export const Clock = () => <Pixels className={styles.clock} of={CLOCK} />;
export const Heart = () => <Pixels className={styles.heart} of={HEART} />;
export const Bolt = () => <Pixels className={styles.bolt} of={BOLT} />;
export const Brain = () => <Pixels className={styles.brain} of={BRAIN} />;
export const Letter = () => <Pixels className={styles.letter} of={LETTER} />;

/** Each digit and the "×" before them, three squares wide: a square is two of the page's pixels. */
const GLYPHS: Readonly<Record<string, string>> = {
	"0": "111101101101111",
	"1": "010110010010111",
	"2": "111001111100111",
	"3": "111001111001111",
	"4": "101101111001001",
	"5": "111100111001111",
	"6": "111100111101111",
	"7": "111001001001001",
	"8": "111101111101111",
	"9": "111101111001111",
	"×": "000000101010101",
};

/** How many runs a line stands for, on a tile with stepped corners, lit from the top left as a block is. */
export function Tally({ count }: { readonly count: number }) {
	const label = `×${count}`;
	const glyphs = [...label];
	const width = glyphs.length * 8 + 6;
	const height = 16;
	const grid = Array.from({ length: height }, (_, y) =>
		Array.from({ length: width }, (_, x): string => {
			const across = Math.min(x, width - 1 - x);
			const down = Math.min(y, height - 1 - y);
			if (across + down < 2) return ".";
			if (across === 0 || down === 0 || (across === 1 && down === 1)) return "o";
			if (y === 1 || x === 1) return "l";
			if (y === height - 2 || x === width - 2) return "s";
			return "f";
		}),
	);
	for (const [at, glyph] of glyphs.entries())
		for (const [bit, on] of [...GLYPHS[glyph]!].entries())
			if (on === "1")
				for (let square = 0; square < 4; square++)
					grid[3 + Math.floor(bit / 3) * 2 + Math.floor(square / 2)]![4 + at * 8 + (bit % 3) * 2 + (square % 2)] =
						"i";
	const of = drawn(grid.map((row) => row.join("")));
	return (
		<svg
			aria-label={label}
			className={styles.tally}
			height={of.rows}
			role="img"
			viewBox={`0 0 ${of.columns} ${of.rows}`}
			width={of.columns}
		>
			{of.paths.map(([sign, path]) => (
				<path d={path} data-pixel={sign} key={sign} />
			))}
		</svg>
	);
}

type Drawn = {
	readonly columns: number;
	readonly rows: number;
	/** The squares of each sign, as one path. */
	readonly paths: readonly (readonly [string, string])[];
};

function drawn(rows: readonly string[]): Drawn {
	const paths = new Map<string, string>();
	for (const [y, row] of rows.entries())
		for (const { 0: run, index: x } of row.matchAll(/([a-z])\1*/g))
			paths.set(run[0]!, `${paths.get(run[0]!) ?? ""}M${x} ${y}h${run.length}v1h-${run.length}z`);
	return { columns: rows[0]!.length, rows: rows.length, paths: [...paths] };
}

/** One of the page's pixels for each of the drawing's, as in a block of `cell` 6. */
function Pixels({ of, className }: { readonly of: Drawn; readonly className: string | undefined }) {
	return (
		<svg
			aria-hidden="true"
			className={className}
			height={of.rows}
			viewBox={`0 0 ${of.columns} ${of.rows}`}
			width={of.columns}
		>
			{of.paths.map(([sign, path]) => (
				<path d={path} data-pixel={sign} key={sign} />
			))}
		</svg>
	);
}
