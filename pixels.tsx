// The small pixel drawings of a chat's moments (moments.tsx): a brain and a letter, a sign for each pixel. Decorative:
// the words beside them say the same.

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
	"ooooooooooooooo",
	"offwwwwwwwwwffo",
	"owwffwwwwwffwwo",
	"owwwwffwffwwwwo",
	"owwwwwtttwwwwwo",
	"owwwwwtttwwwwwo",
	"owwwwwwwwwwwwwo",
	"owwwwwwwwwwwwwo",
	"ooooooooooooooo",
]);

export const Brain = () => <Pixels className={styles.brain} of={BRAIN} />;
export const Letter = () => <Pixels className={styles.letter} of={LETTER} />;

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

/** Two of the page's pixels for each of the drawing's. */
function Pixels({ of, className }: { readonly of: Drawn; readonly className: string | undefined }) {
	return (
		<svg
			aria-hidden="true"
			className={className}
			height={of.rows * 2}
			viewBox={`0 0 ${of.columns} ${of.rows}`}
			width={of.columns * 2}
		>
			{of.paths.map(([sign, path]) => (
				<path d={path} data-pixel={sign} key={sign} />
			))}
		</svg>
	);
}
