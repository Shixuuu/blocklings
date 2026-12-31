// A finger that pushes a row aside, told apart from one that scrolls the list or taps. No page in here, so the tests can
// move the finger.

/** How far a finger goes before it is told which way. */
const DECIDES = 8;
/** The part of its width a row is pushed to have it done, however slowly. */
const FAR = 0.4;
/** A push this fast, in pixels a millisecond, and this long does it too. */
const FAST = 0.5;
const SHORT = 48;
/** The time before the finger left over which its speed is taken. */
const LATELY = 100;

type Spot = { readonly x: number; readonly at: number };

export class Swipe {
	readonly #width: number;
	readonly #short: number;
	readonly #from: { readonly x: number; readonly y: number };
	#way: "unknown" | "aside" | "other" = "unknown";
	#start = 0;
	#lately: Spot[] = [];

	/** A finger landed on a row `width` pixels wide; `short`: how far a fast push goes at least. */
	constructor(width: number, x: number, y: number, short = SHORT) {
		this.#width = width;
		this.#short = short;
		this.#from = { x, y };
	}

	/** How far aside the row lies now, right or left; `undefined`: this finger doesn't push it. */
	move(x: number, y: number, at: number): number | undefined {
		if (this.#way === "unknown") {
			const [dx, dy] = [x - this.#from.x, y - this.#from.y];
			if (Math.hypot(dx, dy) < DECIDES) return undefined;
			this.#way = Math.abs(dx) > Math.abs(dy) * 1.5 ? "aside" : "other";
			// From here, so the row doesn't jump.
			this.#start = x;
		}
		if (this.#way === "other") return undefined;
		this.#lately = [...this.#lately.filter((spot) => at - spot.at <= LATELY), { x, at }];
		return x - this.#start;
	}

	/** The finger left: whether the row was pushed far or fast enough. */
	done(at: number): boolean {
		const last = this.#lately.at(-1);
		if (this.#way !== "aside" || last === undefined) return false;
		const gone = last.x - this.#start;
		if (Math.abs(gone) >= this.#width * FAR) return true;
		const first = this.#lately.find((spot) => at - spot.at <= LATELY);
		if (first === undefined || at === first.at) return false;
		const speed = (last.x - first.x) / (at - first.at);
		return Math.abs(gone) >= this.#short && speed * Math.sign(gone) >= FAST;
	}

	/** Whether it pushed the row, so that it was no tap. */
	get pushed(): boolean {
		return this.#way === "aside";
	}
}
