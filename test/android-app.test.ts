// The Android app comes from the plugin itself, whole.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { it } from "node:test";
import { ANDROID_APP } from "../tailscale/paths.ts";
import { world } from "./world.ts";

it("gives a phone the app, as a file to install", async () => {
	const w = await world(["Hello"]);
	try {
		const answer = await fetch(`http://127.0.0.1:${w.server.port}${ANDROID_APP}`);
		assert.equal(answer.status, 200);
		assert.equal(answer.headers.get("content-type"), "application/vnd.android.package-archive");
		assert.match(answer.headers.get("content-disposition") ?? "", /Pi\.apk/);
		const given = Buffer.from(await answer.arrayBuffer());
		assert.ok(given.equals(await readFile(new URL("../assets/pi.apk", import.meta.url))));
	} finally {
		await w.close();
	}
});
