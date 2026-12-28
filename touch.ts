// Fingers on a bot's screen, told apart: a slide, a tap, a long press, two fingers together. And a trackpad made of
// them. No page in here, so the tests can move the fingers.

/** What the fingers did; positions and distances in the page's pixels, times in milliseconds. */
export type FingerActs = {
	/** The first finger landed. */
	readonly land?: () => void;
	/** One finger slid to `x`, `y`, at `speed` pixels a millisecond. */
	readonly slide?: (dx: number, dy: number, speed: number, x: number, y: number) => void;
	/** Two fingers moved: how far their middle went, how much further apart they are, and where the middle is. */
	readonly pair?: (dx: number, dy: number, grow: number, x: number, y: number) => void;
	readonly tap?: (fingers: number, x: number, y: number) => void;
	/** One finger stayed where it landed. */
	readonly hold?: (x: number, y: number) => void;
	/** The last finger left, and it was no tap. */
	readonly lift?: () => void;
};

/** Runs `work` in `ms`; what it returns calls that off. */
export type Later = (work: () => void, ms: number) => () => void;

const TAP_LASTS = 280;
const HOLD_AFTER = 480;
/** A finger that moves less than this hasn't moved. */
const SLOP = 6;

type Finger = { x: number; y: number; at: number };

export class Fingers {
	readonly #acts: FingerActs;
	readonly #later: Later;
	readonly #down = new Map<number, Finger>();
	/** The most fingers down at once since the first landed. */
	#most = 0;
	#from = { x: 0, y: 0, at: 0 };
	/** How far the fingers went before it counted as moving. */
	#wander = 0;
	#moved = false;
	#spent = false;
	#stopHold: () => void = () => undefined;

	constructor(acts: FingerActs, later: Later) {
		this.#acts = acts;
		this.#later = later;
	}

	down(id: number, x: number, y: number, at: number): void {
		// A third finger is a palm.
		if (this.#down.size >= 2) return;
		this.#down.set(id, { x, y, at });
		this.#most = Math.max(this.#most, this.#down.size);
		this.#stopHold();
		if (this.#down.size > 1) return;
		this.#most = 1;
		this.#from = { x, y, at };
		this.#wander = 0;
		this.#moved = false;
		this.#spent = false;
		this.#acts.land?.();
		if (this.#acts.hold !== undefined)
			this.#stopHold = this.#later(() => {
				this.#spent = true;
				this.#acts.hold?.(x, y);
			}, HOLD_AFTER);
	}

	move(id: number, x: number, y: number, at: number): void {
		const finger = this.#down.get(id);
		if (finger === undefined) return;
		const [dx, dy, took] = [x - finger.x, y - finger.y, Math.max(1, at - finger.at)];
		if (dx === 0 && dy === 0) return;
		const before = this.#pair();
		this.#down.set(id, { x, y, at });
		if (this.#spent) return;
		if (!this.#moved) {
			this.#wander += Math.hypot(dx, dy);
			if (this.#wander < SLOP) return;
			this.#moved = true;
			this.#stopHold();
		}
		const after = this.#pair();
		if (before !== undefined && after !== undefined)
			this.#acts.pair?.(
				after.x - before.x,
				after.y - before.y,
				before.apart < 1 ? 1 : after.apart / before.apart,
				after.x,
				after.y,
			);
		// The finger left behind when the other of two lifts is on its way up, too.
		else if (this.#most === 1) this.#acts.slide?.(dx, dy, Math.hypot(dx, dy) / took, x, y);
	}

	up(id: number, at: number): void {
		if (!this.#down.delete(id) || this.#down.size > 0) return;
		this.#stopHold();
		const { x, y, at: landed } = this.#from;
		if (!this.#moved && !this.#spent && at - landed <= TAP_LASTS) this.#acts.tap?.(this.#most, x, y);
		else this.#acts.lift?.();
	}

	/** The system took the fingers for something of its own. */
	cancel(): void {
		if (this.#down.size === 0) return;
		this.#down.clear();
		this.#stopHold();
		this.#acts.lift?.();
	}

	#pair(): { readonly x: number; readonly y: number; readonly apart: number } | undefined {
		const [one, two] = [...this.#down.values()];
		if (one === undefined || two === undefined) return undefined;
		return { x: (one.x + two.x) / 2, y: (one.y + two.y) / 2, apart: Math.hypot(one.x - two.x, one.y - two.y) };
	}
}

/** The buttons of a mouse, as the screen's protocol numbers them. The wheel is four of them. */
export const LEFT = 1;
export const RIGHT = 4;
export const WHEEL_UP = 8;
export const WHEEL_DOWN = 16;
export const WHEEL_LEFT = 32;
export const WHEEL_RIGHT = 64;

export type Mouse = {
	readonly moveBy: (dx: number, dy: number) => void;
	readonly press: (button: number) => void;
	readonly release: (button: number) => void;
};

/** Slides turned into turns of a wheel: what is under the fingers goes with them, as on a phone. */
export class Wheel {
	#x = 0;
	#y = 0;
	readonly #turn: (button: number) => void;

	constructor(turn: (button: number) => void) {
		this.#turn = turn;
	}

	slide(dx: number, dy: number): void {
		// Mostly down is down: fingers never go quite straight.
		if (Math.abs(dy) >= Math.abs(dx)) this.#y = this.#turns(this.#y + dy, WHEEL_UP, WHEEL_DOWN);
		else this.#x = this.#turns(this.#x + dx, WHEEL_LEFT, WHEEL_RIGHT);
	}

	rest(): void {
		this.#x = 0;
		this.#y = 0;
	}

	#turns(way: number, onward: number, back: number): number {
		const turns = Math.trunc(way / NOTCH);
		for (let turn = 0; turn < Math.min(Math.abs(turns), 6); turn++) this.#turn(turns > 0 ? onward : back);
		return way - turns * NOTCH;
	}
}

/** How far fingers go for one notch of the wheel. */
const NOTCH = 18;

/** How far the mouse goes for a finger's way: slow fingers point finely, quick ones cross the screen. */
export function gain(speed: number): number {
	return Math.min(2.6, 0.7 + speed * 1.4);
}

/** How long a tap's click waits for the finger to come back and drag. */
const DRAG_WAITS = 190;

/** A trackpad: slide to move, tap to click, tap and slide to drag, two fingers to scroll or to right-click. */
export function trackpad(mouse: Mouse, later: Later): FingerActs & { readonly end: () => void } {
	const wheel = new Wheel((button) => click(mouse, button));
	let stop: (() => void) | undefined;
	/** The left button is down: a tap's click that waits, or a drag. */
	let presses = false;
	const letGo = () => {
		stop?.();
		stop = undefined;
		if (presses) mouse.release(LEFT);
		presses = false;
	};
	return {
		// Back in time: the click goes on as a drag.
		land: () => {
			stop?.();
			stop = undefined;
			wheel.rest();
		},
		slide: (dx, dy, speed) => mouse.moveBy(dx * gain(speed), dy * gain(speed)),
		pair: (dx, dy) => {
			letGo();
			wheel.slide(dx, dy);
		},
		tap: (fingers) => {
			letGo();
			if (fingers > 1) return click(mouse, RIGHT);
			mouse.press(LEFT);
			presses = true;
			stop = later(letGo, DRAG_WAITS);
		},
		lift: letGo,
		end: letGo,
	};
}

export function click(mouse: Pick<Mouse, "press" | "release">, button: number): void {
	mouse.press(button);
	mouse.release(button);
}
