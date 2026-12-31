// Web Push, the one way every phone and browser is reached: a message is encrypted for the device (RFC 8291, in RFC
// 8188's `aes128gcm`), signed as this Pi (VAPID, RFC 8292) and left at the push service the device named, Google's,
// Apple's or Mozilla's. The service sees that a message came and how long it is, never what it says.

import {
	createCipheriv,
	createECDH,
	createHash,
	createPrivateKey,
	generateKeyPairSync,
	hkdfSync,
	randomBytes,
	sign,
} from "node:crypto";
import { FACES } from "./paths.ts";

/** Where a device is reached and what a message to it is encrypted with, as its browser gave them. */
export type Address = { readonly endpoint: string; readonly p256dh: string; readonly auth: string };
/** This Pi's name at the push services: the public key's point (what a browser subscribes with) and the private key. */
export type Keys = { readonly publicKey: string; readonly privateKey: string };

/** What a push service takes at most, less what encrypting adds: a header of 86 bytes, a tag of 16 and a delimiter. */
export const MOST = 4096 - 86 - 16 - 1;

export function newKeys(): Keys {
	const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
	const { x, y, d } = privateKey.export({ format: "jwk" });
	const point = Buffer.concat([Buffer.from([4]), Buffer.from(x!, "base64url"), Buffer.from(y!, "base64url")]);
	return { publicKey: point.toString("base64url"), privateKey: d! };
}

/** `message` as the device at `to` alone can read it. */
export function encrypt(message: Uint8Array, to: Pick<Address, "auth" | "p256dh">): Buffer {
	if (message.length > MOST) throw new RangeError("the message is too long for a push service");
	const device = Buffer.from(to.p256dh, "base64url");
	const once = createECDH("prime256v1");
	const mine = once.generateKeys();
	const salt = randomBytes(16);
	const both = Buffer.concat([Buffer.from("WebPush: info\0"), device, mine]);
	const shared = hkdf(once.computeSecret(device), Buffer.from(to.auth, "base64url"), both, 32);
	const key = hkdf(shared, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
	const nonce = hkdf(shared, salt, Buffer.from("Content-Encoding: nonce\0"), 12);
	const cipher = createCipheriv("aes-128-gcm", key, nonce);
	// One record, and the last: its delimiter is 2.
	const sealed = [cipher.update(message), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()];
	const size = Buffer.alloc(4);
	size.writeUInt32BE(4096);
	return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, ...sealed]);
}

function hkdf(secret: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Buffer {
	return Buffer.from(hkdfSync("sha256", secret, salt, info, length));
}

/** Services want a way to reach whoever sends. This Pi's person is nobody they need to know. */
const CONTACT = "mailto:nobody@example.com";
const HALF_A_DAY = 12 * 60 * 60;

/** Says to the service at `endpoint` that this Pi sends. */
export function vapid(endpoint: string, keys: Keys, now: number = Date.now()): string {
	const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + HALF_A_DAY, sub: CONTACT };
	const said = [{ typ: "JWT", alg: "ES256" }, claims].map((part) =>
		Buffer.from(JSON.stringify(part)).toString("base64url"),
	);
	const point = Buffer.from(keys.publicKey, "base64url");
	const jwk = {
		kty: "EC",
		crv: "P-256",
		x: point.subarray(1, 33).toString("base64url"),
		y: point.subarray(33).toString("base64url"),
		d: keys.privateKey,
	};
	const key = createPrivateKey({ key: jwk, format: "jwk" });
	const signature = sign("sha256", Buffer.from(said.join(".")), { key, dsaEncoding: "ieee-p1363" });
	return `vapid t=${said.join(".")}.${signature.toString("base64url")}, k=${keys.publicKey}`;
}

/** `gone`: the device takes nothing more at this address. */
export type Sent = { readonly kind: "sent" | "gone" } | { readonly kind: "failed"; readonly why: string };

/** Web Push's declarative push message: its version, and what a device of `kind` is sent in its place. */
const DECLARATIVE = 8030;

type Shown = {
	readonly title: string;
	readonly body: string;
	readonly tag: string;
	readonly path: string;
	readonly urgent?: true;
	readonly face?: { readonly name: string };
};

/**
 * `message` as it goes on the wire to a device of `kind`. An iPhone is sent the declarative form, which its browser
 * shows even with no service worker (one its browser dropped to save space, say); `mutable` lets the worker of
 * `assets/alerts.js` tidy what the message replaces and still show it itself. Everything else goes as it is.
 */
export function wire(message: object, kind: string): object {
	if (kind !== "iphone" || !("title" in message)) return message;
	const { title, body, tag, path, face, urgent } = message as Shown;
	return {
		web_push: DECLARATIVE,
		mutable: true,
		notification: {
			title,
			body,
			navigate: path,
			tag,
			renotify: true,
			requireInteraction: urgent === true,
			icon: face === undefined ? "/icons/icon-192.png" : `${FACES}${face.name}.png`,
			data: { path, tag },
		},
	};
}

const DAY = 24 * 60 * 60;
const PATIENCE = 15_000;

/**
 * Leaves `message` for the device at `to`, for a day if it is off. Of several under one `topic` that wait, the service
 * keeps the newest.
 */
export async function push(
	message: object,
	to: Address,
	keys: Keys,
	topic: string,
	signal?: AbortSignal,
): Promise<Sent> {
	const body = encrypt(Buffer.from(JSON.stringify(message)), to);
	const patience = AbortSignal.timeout(PATIENCE);
	try {
		const answer = await fetch(to.endpoint, {
			method: "POST",
			redirect: "error",
			headers: {
				Authorization: vapid(to.endpoint, keys),
				"Content-Encoding": "aes128gcm",
				"Content-Type": "application/octet-stream",
				TTL: String(DAY),
				Topic: createHash("sha256").update(topic).digest("base64url").slice(0, 32),
				Urgency: "high",
			},
			body: new Uint8Array(body),
			signal: signal === undefined ? patience : AbortSignal.any([patience, signal]),
		});
		await answer.body?.cancel();
		if (answer.ok) return { kind: "sent" };
		if (answer.status === 404 || answer.status === 410) return { kind: "gone" };
		return { kind: "failed", why: `${new URL(to.endpoint).host} answered ${answer.status}` };
	} catch (error) {
		console.warn("blocklings: a notification wasn't sent:", error);
		return { kind: "failed", why: `${new URL(to.endpoint).host} can't be reached` };
	}
}

/**
 * Whether `endpoint` can be a push service: https, at a name of the open internet. It comes from a page, and this
 * computer calls it, so nothing of the home's own network may stand there.
 */
export function isPushService(endpoint: string): boolean {
	if (!URL.canParse(endpoint)) return false;
	const { protocol, hostname, port, username } = new URL(endpoint);
	if (protocol !== "https:" || port !== "" || username !== "") return false;
	return /\.[a-z]{2,}$/.test(hostname) && !/\.(local|localhost|internal|lan|home|arpa|ts\.net)$/.test(hostname);
}
