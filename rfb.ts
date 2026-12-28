// A small client of the remote framebuffer protocol (RFC 6143) over a web socket: raw and copied rectangles, a pointer
// and a keyboard. Written for the bots' own screens, which sit behind Pi's server and ask for no password.

/** Where the mouse is, in the screen's own pixels. */
export type Point = { readonly x: number; readonly y: number };

/** The way to a screen. What moves, clicks and types does nothing while the page may only watch. */
export type ScreenLink = {
	readonly setWrites: (writes: boolean) => void;
	readonly moveTo: (x: number, y: number) => void;
	readonly moveBy: (dx: number, dy: number) => void;
	/** Buttons by the protocol's bits: 1 left, 2 middle, 4 right, then the wheel's four. */
	readonly press: (button: number) => void;
	readonly release: (button: number) => void;
	/** Presses a key and lets it go, with `held` down around it. */
	readonly key: (sym: number, held?: readonly number[]) => void;
	readonly type: (text: string, held?: readonly number[]) => void;
	readonly close: () => void;
};

type Told = {
	/** Where the mouse is before it moves, if known. */
	readonly mouse?: Point | undefined;
	readonly onReady: () => void;
	readonly onClosed: () => void;
	/** The mouse moved, by this page or by someone else, or the screen has another size. */
	readonly onPointer?: (at: Point) => void;
};

const RAW = 0;
const COPY = 1;
const DESKTOP_SIZE = -223;
/** "WMVf": where the mouse is, whoever moved it. */
const POINTER_AT = 0x574d5666;

export function connectScreen(address: string, canvas: HTMLCanvasElement, told: Told): ScreenLink {
	const socket = new WebSocket(address);
	socket.binaryType = "arraybuffer";
	const paint = canvas.getContext("2d", { alpha: false });
	const input = new Input();
	let writes = false;
	let open = false;
	let mouse: Point = told.mouse ?? { x: canvas.width / 2, y: canvas.height / 2 };
	let buttons = 0;
	let moved = 0;
	const send = (bytes: ArrayLike<number>) => {
		if (socket.readyState === WebSocket.OPEN) socket.send(new Uint8Array(bytes));
	};
	const ask = (incremental: boolean) =>
		send([3, incremental ? 1 : 0, 0, 0, 0, 0, ...be16(canvas.width), ...be16(canvas.height)]);

	const point = (x: number, y: number, mask: number) => {
		const next = { x: clamp(x, canvas.width), y: clamp(y, canvas.height) };
		const still = Math.round(next.x) === Math.round(mouse.x) && Math.round(next.y) === Math.round(mouse.y);
		mouse = next;
		if (still && mask === buttons) return;
		buttons = mask;
		moved = Date.now();
		send([5, mask, ...be16(Math.round(next.x)), ...be16(Math.round(next.y))]);
		if (!still) told.onPointer?.(next);
	};
	const key = (down: boolean, sym: number) => send([4, down ? 1 : 0, 0, 0, ...be32(sym)]);
	const strike = (sym: number, held: readonly number[] = []) => {
		for (const one of held) key(true, one);
		key(true, sym);
		key(false, sym);
		for (const one of held.toReversed()) key(false, one);
	};

	const session = async () => {
		await input.take(12);
		send(new TextEncoder().encode("RFB 003.008\n"));
		const kinds = await input.take((await input.take(1))[0]!);
		if (!kinds.includes(1)) throw new Error("the screen asks for a password");
		send([1]);
		if (view(await input.take(4)).getUint32(0) !== 0) throw new Error("the screen refused");
		send([1]);
		const head = view(await input.take(24));
		canvas.width = head.getUint16(0);
		canvas.height = head.getUint16(2);
		await input.take(head.getUint32(20));
		// 32 bits a pixel, little-endian with red lowest: the very order `ImageData` holds.
		send([0, 0, 0, 0, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 0, 8, 16, 0, 0, 0]);
		const encodings = [COPY, RAW, DESKTOP_SIZE, POINTER_AT];
		send([2, 0, ...be16(encodings.length), ...encodings.flatMap(be32)]);
		ask(false);
		for (;;) {
			const kind = (await input.take(1))[0]!;
			if (kind === 0) {
				await update();
				if (!open) told.onReady();
				open = true;
				ask(true);
			} else if (kind === 1) {
				const map = view(await input.take(5));
				await input.take(map.getUint16(3) * 6);
			} else if (kind === 3) {
				await input.take(view(await input.take(7)).getUint32(3));
			} else if (kind !== 2) throw new Error(`the screen sent ${kind}`);
		}
	};

	const update = async () => {
		const count = view(await input.take(3)).getUint16(1);
		for (let index = 0; index < count; index++) {
			const at = view(await input.take(12));
			const [x, y, width, height] = [at.getUint16(0), at.getUint16(2), at.getUint16(4), at.getUint16(6)];
			const encoding = at.getInt32(8);
			if (encoding === RAW) {
				if (width === 0 || height === 0) continue;
				const pixels = new Uint8ClampedArray(await input.take(width * height * 4));
				for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
				paint?.putImageData(new ImageData(pixels, width, height), x, y);
			} else if (encoding === COPY) {
				const from = view(await input.take(4));
				paint?.drawImage(canvas, from.getUint16(0), from.getUint16(2), width, height, x, y, width, height);
			} else if (encoding === DESKTOP_SIZE) {
				canvas.width = width;
				canvas.height = height;
				told.onPointer?.(mouse);
			} else if (encoding === POINTER_AT) {
				// While this page moves it, what comes back is where it was.
				if (Date.now() - moved < 400) continue;
				mouse = { x, y };
				told.onPointer?.(mouse);
			} else throw new Error(`the screen used encoding ${encoding}`);
		}
	};

	socket.addEventListener("message", ({ data }) => input.give(new Uint8Array(data as ArrayBuffer)));
	socket.addEventListener("close", () => {
		input.end();
		told.onClosed();
	});
	void session().catch(() => socket.close());

	const detach = attach(canvas, {
		point: (x, y, mask) => {
			if (writes) point(x, y, mask);
		},
		key: (down, sym) => {
			if (writes) key(down, sym);
		},
	});
	return {
		setWrites: (next) => {
			writes = next;
			buttons = 0;
		},
		moveTo: (x, y) => {
			if (writes) point(x, y, buttons);
		},
		moveBy: (dx, dy) => {
			if (writes) point(mouse.x + dx, mouse.y + dy, buttons);
		},
		press: (button) => {
			if (writes) point(mouse.x, mouse.y, buttons | button);
		},
		release: (button) => {
			if (writes) point(mouse.x, mouse.y, buttons & ~button);
		},
		key: (sym, held) => {
			if (writes) strike(sym, held);
		},
		type: (text, held) => {
			if (!writes) return;
			for (const [index, letter] of [...text.replaceAll("\r\n", "\n")].entries()) {
				const sym = letter === "\n" ? KEYS.Enter![0] : letter === "\t" ? KEYS.Tab![0] : keysymOf(letter, 0);
				if (sym !== undefined) strike(sym, index === 0 ? held : []);
			}
		},
		close: () => {
			detach();
			socket.close();
		},
	};
}

/** Bytes as they come in, taken in the sizes the protocol says. */
class Input {
	#parts: Uint8Array[] = [];
	#size = 0;
	#ended = false;
	#wake: (() => void) | undefined;

	give(bytes: Uint8Array): void {
		this.#parts.push(bytes);
		this.#size += bytes.length;
		this.#wake?.();
	}

	end(): void {
		this.#ended = true;
		this.#wake?.();
	}

	async take(size: number): Promise<Uint8Array<ArrayBuffer>> {
		while (this.#size < size) {
			if (this.#ended) throw new Error("the screen closed");
			await new Promise<void>((resolve) => {
				this.#wake = resolve;
			});
		}
		const taken = new Uint8Array(size);
		let at = 0;
		while (at < size) {
			const part = this.#parts[0]!;
			const used = part.subarray(0, size - at);
			taken.set(used, at);
			at += used.length;
			if (used.length === part.length) this.#parts.shift();
			else this.#parts[0] = part.subarray(used.length);
		}
		this.#size -= size;
		return taken;
	}
}

/** Where the canvas's mouse and keys go. */
type Hands = {
	readonly point: (x: number, y: number, mask: number) => void;
	readonly key: (down: boolean, sym: number) => void;
};

/** Sends the canvas's mouse and keys, keys held down let go when it loses the focus. Fingers are not its business. */
function attach(canvas: HTMLCanvasElement, { point, key }: Hands): () => void {
	let buttons = 0;
	const held = new Map<string, number>();
	const ending = new AbortController();
	const { signal } = ending;
	const pointer = (event: PointerEvent | WheelEvent, mask: number) => {
		const { x, y } = spotOn(canvas, event.clientX, event.clientY);
		point(x, y, mask);
	};
	const press = (event: PointerEvent) => {
		if (event.pointerType === "touch") return;
		event.preventDefault();
		canvas.focus();
		if (event.type === "pointerdown") canvas.setPointerCapture(event.pointerId);
		buttons = (event.buttons & 1) | ((event.buttons & 4) >> 1) | ((event.buttons & 2) << 1);
		pointer(event, buttons);
	};
	for (const type of ["pointerdown", "pointerup", "pointermove"] as const)
		canvas.addEventListener(type, press, { signal });
	canvas.addEventListener("contextmenu", (event) => event.preventDefault(), { signal });
	canvas.addEventListener(
		"wheel",
		(event) => {
			event.preventDefault();
			const wheel = event.deltaY === 0 ? 0 : event.deltaY < 0 ? 8 : 16;
			if (wheel === 0) return;
			pointer(event, buttons | wheel);
			pointer(event, buttons);
		},
		{ passive: false, signal },
	);
	canvas.addEventListener(
		"keydown",
		(event) => {
			const sym = keysymOf(event.key, event.location);
			if (sym === undefined) return;
			event.preventDefault();
			event.stopPropagation();
			held.set(event.code, sym);
			key(true, sym);
		},
		{ signal },
	);
	canvas.addEventListener(
		"keyup",
		(event) => {
			const sym = held.get(event.code);
			if (sym === undefined) return;
			event.preventDefault();
			held.delete(event.code);
			key(false, sym);
		},
		{ signal },
	);
	canvas.addEventListener(
		"blur",
		() => {
			for (const sym of held.values()) key(false, sym);
			held.clear();
		},
		{ signal },
	);
	return () => ending.abort();
}

/** The screen's own point under a point of the page, however large the canvas is shown. */
export function spotOn(canvas: HTMLCanvasElement, clientX: number, clientY: number): Point {
	const box = canvas.getBoundingClientRect();
	return {
		x: ((clientX - box.left) / box.width) * canvas.width,
		y: ((clientY - box.top) / box.height) * canvas.height,
	};
}

/** X11's names for the keys that type nothing; those with a left and a right take the key's side. */
const KEYS: Readonly<Record<string, readonly [number, number?]>> = {
	Backspace: [0xff08],
	Tab: [0xff09],
	Enter: [0xff0d, 0xff8d],
	Escape: [0xff1b],
	Delete: [0xffff],
	Home: [0xff50],
	ArrowLeft: [0xff51],
	ArrowUp: [0xff52],
	ArrowRight: [0xff53],
	ArrowDown: [0xff54],
	PageUp: [0xff55],
	PageDown: [0xff56],
	End: [0xff57],
	Insert: [0xff63],
	Shift: [0xffe1, 0xffe2],
	Control: [0xffe3, 0xffe4],
	CapsLock: [0xffe5],
	Alt: [0xffe9, 0xffea],
	AltGraph: [0xfe03],
	Meta: [0xffeb, 0xffec],
	ContextMenu: [0xff67],
};

export function keysymOf(key: string, location: number): number | undefined {
	const known = KEYS[key];
	if (known !== undefined) return location >= 2 && known[1] !== undefined ? known[1] : known[0];
	const f = /^F(\d{1,2})$/.exec(key);
	if (f !== null) return 0xffbd + Number(f[1]);
	const points = [...key];
	if (points.length !== 1) return undefined;
	const point = points[0]!.codePointAt(0)!;
	// Latin-1 is its own name; the rest of Unicode has a range of its own.
	return point < 0x100 ? point : 0x01000000 + point;
}

function be16(value: number): number[] {
	return [(value >> 8) & 255, value & 255];
}

function be32(value: number): number[] {
	return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function view(bytes: Uint8Array): DataView {
	return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function clamp(value: number, size: number): number {
	return Math.max(0, Math.min(size - 1, value));
}
