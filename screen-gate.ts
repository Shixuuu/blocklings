// What a watching page may send to a bot's screen: the start of the protocol and what asks for pictures, always; the
// mouse, the keyboard and the clipboard, only while a person has the computer. The rule is the server's: a page can't
// talk its way past it. Messages are cut from the stream by the protocol's own lengths (RFC 6143, 7.5).

const KEY = 4;
const POINTER = 5;
const CLIPBOARD = 6;
/** Longest message taken: a clipboard of a megabyte. */
const LONGEST = 1_048_576;

export class ScreenGate {
	#kept = Buffer.alloc(0);
	/** Bytes of the opening still to pass: the version, the security kind, the shared flag. */
	#opening = 12 + 1 + 1;
	readonly #holds: () => boolean;

	constructor(holds: () => boolean) {
		this.#holds = holds;
	}

	/** The bytes of `chunk` (after what is kept) that go on; `undefined`: this is no such client, end it. */
	pass(chunk: Uint8Array): Buffer | undefined {
		let rest = Buffer.concat([this.#kept, chunk]);
		const through: Buffer[] = [];
		if (this.#opening > 0) {
			const part = rest.subarray(0, this.#opening);
			this.#opening -= part.length;
			through.push(part);
			rest = rest.subarray(part.length);
		}
		while (rest.length > 0) {
			const size = sizeOf(rest);
			if (size === undefined || size > LONGEST) return undefined;
			if (size === 0 || rest.length < size) break;
			const kind = rest[0]!;
			const input = kind === KEY || kind === POINTER || kind === CLIPBOARD;
			if (!input || this.#holds()) through.push(rest.subarray(0, size));
			rest = rest.subarray(size);
		}
		this.#kept = Buffer.from(rest);
		return Buffer.concat(through);
	}
}

/** The first message's whole length; `0`: not told yet; `undefined`: no message of a client. */
function sizeOf(bytes: Buffer): number | undefined {
	switch (bytes[0]) {
		case 0:
			return 20;
		case 2:
			return bytes.length < 4 ? 0 : 4 + bytes.readUInt16BE(2) * 4;
		case 3:
			return 10;
		case KEY:
			return 8;
		case POINTER:
			return 6;
		case CLIPBOARD:
			return bytes.length < 8 ? 0 : 8 + bytes.readUInt32BE(4);
		default:
			return undefined;
	}
}
