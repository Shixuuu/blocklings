// A push service on this computer, and a device that reads what it is left there: the other side of `alerts/webpush.ts`,
// written from RFC 8291 and RFC 8292 on their own.

import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Address } from "../alerts/webpush.ts";

const mac = (key: Uint8Array, ...parts: Uint8Array[]) =>
	createHmac("sha256", key).update(Buffer.concat(parts)).digest();
const text = (words: string, ...bytes: number[]) => Buffer.concat([Buffer.from(words), Buffer.from(bytes)]);

/** Reads an `aes128gcm` message with the device's private key and its secret. */
export function decrypt(body: Buffer, privateKey: Buffer, auth: Buffer): string {
	const device = createECDH("prime256v1");
	device.setPrivateKey(privateKey);
	const salt = body.subarray(0, 16);
	const sender = body.subarray(21, 21 + body[20]!);
	const sealed = body.subarray(21 + sender.length);
	const info = Buffer.concat([text("WebPush: info", 0), device.getPublicKey(), sender]);
	const shared = mac(mac(auth, device.computeSecret(sender)), info, Buffer.from([1]));
	const secret = mac(salt, shared);
	const key = mac(secret, text("Content-Encoding: aes128gcm", 0, 1)).subarray(0, 16);
	const nonce = mac(secret, text("Content-Encoding: nonce", 0, 1)).subarray(0, 12);
	const opener = createDecipheriv("aes-128-gcm", key, nonce);
	opener.setAuthTag(sealed.subarray(-16));
	const plain = Buffer.concat([opener.update(sealed.subarray(0, -16)), opener.final()]);
	if (plain.at(-1) !== 2) throw new Error("not the last record");
	return plain.subarray(0, -1).toString();
}

/** Whether `header` is a VAPID header for `origin`, signed by the key it names; that key. */
export function signedBy(header: string, origin: string): string {
	const [, token = "", key = ""] = /^vapid t=([^,]+), k=(.+)$/.exec(header) ?? [];
	const [head = "", claims = "", signature = ""] = token.split(".");
	const { aud, exp } = JSON.parse(Buffer.from(claims, "base64url").toString());
	const soon = Date.now() / 1000;
	if (aud !== origin || exp < soon || exp > soon + 86_400) throw new Error(`wrong claims: ${aud} ${exp}`);
	const point = Buffer.from(key, "base64url");
	const [x, y] = [point.subarray(1, 33), point.subarray(33)].map((half) => half.toString("base64url"));
	const jwk = { kty: "EC", crv: "P-256", x: x!, y: y! };
	const by = { key: createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" } as const;
	if (!verify("sha256", Buffer.from(`${head}.${claims}`), by, Buffer.from(signature, "base64url")))
		throw new Error("wrong signature");
	return key;
}

export type Got = { readonly title: string; readonly body: string; readonly tag: string; readonly path: string } & {
	readonly seen?: string;
	/** An iPhone's message came in Web Push's declarative form (`web_push: 8030`), mutable or not. */
	readonly declarative?: boolean;
};

/** What was decrypted: as it was, or a declarative message's notification, read into the fields the tests know. */
function read(text: string): Got {
	const message = JSON.parse(text);
	if (message === null || typeof message !== "object" || message.web_push !== 8030) return message;
	const { title = "", body = "", tag = "", navigate = "/", data } = message.notification ?? {};
	return { title, body, tag, path: data?.path ?? navigate, declarative: message.mutable === true };
}

export type Phone = {
	readonly address: Address;
	readonly got: readonly Got[];
	/** The key of whoever sent the last one. */
	readonly by: () => string;
	/** The next message that isn't there yet, from number `from` on. */
	next(from: number): Promise<Got>;
	/** Answers from now on as the service does for an app that was removed. */
	remove(): void;
};

/** Starts the service; `phone` adds a device to it. */
export async function pushService() {
	const phones = new Map<string, (body: Buffer, sender: string) => number>();
	const server = createServer(async (request, response) => {
		const parts: Buffer[] = [];
		for await (const part of request) parts.push(part as Buffer);
		const take = phones.get(request.url ?? "");
		if (take === undefined) return response.writeHead(404).end();
		const sender = signedBy(request.headers.authorization ?? "", origin);
		response.writeHead(take(Buffer.concat(parts), sender)).end();
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	const phone = (name: string): Phone => {
		const keys = createECDH("prime256v1");
		const p256dh = keys.generateKeys().toString("base64url");
		const auth = randomBytes(16);
		const got: Got[] = [];
		const waiting = new Set<() => void>();
		let sender = "";
		let there = true;
		phones.set(`/${name}`, (body, by) => {
			if (!there) return 410;
			sender = by;
			got.push(read(decrypt(body, keys.getPrivateKey(), auth)));
			for (const wake of waiting) wake();
			return 201;
		});
		return {
			address: { endpoint: `${origin}/${name}`, p256dh, auth: auth.toString("base64url") },
			got,
			by: () => sender,
			next: (from) =>
				new Promise((resolve, reject) => {
					const late = setTimeout(
						() => reject(new Error(`no message ${from} came: ${JSON.stringify(got)}`)),
						20_000,
					);
					const look = () => {
						const message = got[from];
						if (message === undefined) return;
						clearTimeout(late);
						waiting.delete(look);
						resolve(message);
					};
					waiting.add(look);
					look();
				}),
			remove: () => {
				there = false;
			},
		};
	};
	return { origin, phone, close: () => new Promise((resolve) => server.close(resolve)) };
}
