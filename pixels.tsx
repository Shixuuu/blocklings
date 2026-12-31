// The small pixel drawings of a chat's moments (moments.tsx): a brain, a letter and what set a run off (a clock, a heart, a bolt), a sign for each pixel. As high as a bot's
// block beside them, of the same pixels. Decorative: the words say the same.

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
