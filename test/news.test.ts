// What counts as news, what a notification says, and what a push message is made of.
import assert from "node:assert/strict";
import { createECDH } from "node:crypto";
import { describe, it } from "node:test";
import { inflateSync } from "node:zlib";
import { draw, facePicture, launchPicture } from "../alerts/faces.ts";
import { GRACE, type Source, Watcher } from "../alerts/news.ts";
import { encrypt, isPushService, MOST, newKeys, vapid } from "../alerts/webpush.ts";
import { plain } from "../alerts/words.ts";
import { decrypt, signedBy } from "./push-service.ts";

const chat = (mark: number, seen = 0): Source => ({ tag: "chat", about: "bots", mark, seen, places: ["/bot/a"] });
const tags = (sources: readonly Source[]) => sources.map(({ tag }) => tag);

describe("news", () => {
	it("is what comes after the watch began, once it stayed unseen for a moment", () => {
		const watcher = new Watcher();
		assert.deepEqual(watcher.look([chat(5)], [], 0).tell, []);
		assert.deepEqual(watcher.look([chat(5)], [], 10_000).tell, []);
		assert.deepEqual(watcher.look([chat(6)], [], 11_000).tell, []);
		assert.deepEqual(tags(watcher.look([chat(6)], [], 11_000 + GRACE).tell), ["chat"]);
		assert.deepEqual(watcher.look([chat(6)], [], 30_000).tell, [], "told once");
		assert.deepEqual(watcher.look([chat(7)], [], 31_000).tell, []);
		assert.deepEqual(tags(watcher.look([chat(8)], [], 31_000 + GRACE).tell), ["chat"], "two at once are one");
	});
	it("is not what the person reads where they are", () => {
		const watcher = new Watcher();
		watcher.look([chat(5)], [], 0);
		watcher.look([chat(6)], ["/-/bot/a?app=x"], 1000);
		assert.deepEqual(watcher.look([chat(6)], [], 9000).tell, [], "it was before their eyes");
		watcher.look([chat(7)], [], 10_000);
		assert.deepEqual(watcher.look([chat(7, 7)], [], 20_000).tell, [], "they read it on another device");
	});
	it("takes back what was seen elsewhere, and what is over", () => {
		const watcher = new Watcher();
		const ask: Source = { tag: "ask", about: "asks", mark: 1, seen: 0, places: [] };
		watcher.look([chat(5)], [], 0);
		watcher.look([chat(6), ask], [], 1000);
		assert.deepEqual(tags(watcher.look([chat(6), ask], [], 9000).tell), ["chat", "ask"]);
		assert.deepEqual(watcher.look([chat(6, 6), ask], [], 10_000).clear, ["chat"]);
		assert.deepEqual(watcher.look([chat(6, 6)], [], 11_000).clear, ["ask"]);
		assert.deepEqual(watcher.look([chat(6, 6)], [], 12_000).clear, [], "once");
	});
	it("is only what they want to hear", () => {
		const watcher = new Watcher();
		const wants = { bots: false, asks: true, sessions: false };
		watcher.look([chat(5)], [], 0, wants);
		watcher.look([chat(6)], [], 1000, wants);
		assert.deepEqual(watcher.look([chat(6)], [], 9000, wants).tell, []);
	});
});

describe("words", () => {
	it("reads without the signs of a chat", () => {
		const said =
			"## Done\n\n- **Two** flights, see [the list](https://a.b/c)\n- `KIX` is _cheaper_\n\n```sh\nls\n```";
		assert.equal(plain(said), "Done\nTwo flights, see the list\nKIX is cheaper\nls");
		assert.equal(plain("snake_case_name * 2 * 3"), "snake_case_name * 2 * 3");
	});
	it("ends at a word, short enough for a message", () => {
		const said = plain("word ".repeat(500));
		assert.match(said, /word…$/);
		assert.ok(said.length <= 481);
	});
});

describe("a push message", () => {
	it("opens for its device as the standard says", () => {
		// RFC 8291, section 5: read by the tests' own side, so that side is right about ours.
		const body =
			"DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN";
		const [key, auth] = ["q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94", "BTBZMqHH6r4Tts7J_aSIgg"];
		const bytes = (words: string) => Buffer.from(words, "base64url");
		assert.equal(decrypt(bytes(body), bytes(key), bytes(auth)), "When I grow up, I want to be a watermelon");

		const phone = createECDH("prime256v1");
		const p256dh = phone.generateKeys().toString("base64url");
		const longest = "ü".repeat(MOST / 2 - 1);
		const ours = encrypt(Buffer.from(longest), { p256dh, auth });
		assert.ok(ours.length <= 4096);
		assert.equal(decrypt(ours, phone.getPrivateKey(), bytes(auth)), longest);
	});
	it("is signed as this Pi, for that service alone", () => {
		const keys = newKeys();
		const header = vapid("https://fcm.googleapis.com/fcm/send/x", keys);
		assert.equal(signedBy(header, "https://fcm.googleapis.com"), keys.publicKey);
	});
	it("goes to the open internet only", () => {
		for (const good of ["https://fcm.googleapis.com/fcm/send/a", "https://web.push.apple.com/Q"])
			assert.ok(isPushService(good), good);
		for (const bad of [
			"http://fcm.googleapis.com/a",
			"https://127.0.0.1/a",
			"https://[::1]/a",
			"https://localhost/a",
			"https://router.lan/a",
			"https://nas.tail1234.ts.net/a",
			"https://fcm.googleapis.com:8443/a",
			"https://2130706433/a",
			"file:///etc/passwd",
			"",
		])
			assert.ok(!isPushService(bad), bad);
	});
});

describe("pictures", () => {
	const pixel = (png: Buffer, width: number, x: number, y: number) => {
		const from = png.indexOf("IDAT") + 4;
		const rows = inflateSync(png.subarray(from, from + png.readUInt32BE(from - 8)));
		const at = y * (width * 4 + 1) + 1 + x * 4;
		return rows.subarray(at, at + 4).toString("hex");
	};
	it("draws rectangles over a ground", () => {
		const png = draw(4, 2, [[1, 0, 2, 1, "#ff0000"]], "#00ff00");
		assert.deepEqual(
			[pixel(png, 4, 0, 0), pixel(png, 4, 1, 0), pixel(png, 4, 2, 1)],
			["00ff00ff", "ff0000ff", "00ff00ff"],
		);
	});
	it("draws a bot's block and what a phone shows while Pi starts, and nothing else", () => {
		assert.equal(pixel(facePicture("O-blue")!, 192, 40, 90), "0082e6ff");
		assert.equal(facePicture("O-blue")!.readUInt32BE(16), 192);
		assert.equal(pixel(launchPicture("1179x2556-dark")!, 1179, 5, 5), "1b1b1bff");
		for (const none of ["", "toString-blue", "O-pink"]) assert.equal(facePicture(none), undefined);
		for (const none of ["", "9999x9999-dark", "10x10-dark"]) assert.equal(launchPicture(none), undefined);
	});
});
