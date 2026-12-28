// Opening links in the person's own browser: which go there, and how a waiting tab stands in for a real one.
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { isHere, openInBrowser } from "../links.ts";
import { outsideOf, waitingTab } from "../outside.ts";

const PAGE = "http://127.0.0.1:8799/x/bots";

it("sends only web addresses of other sites out", () => {
	assert.equal(outsideOf("https://github.com/login", PAGE), "https://github.com/login");
	for (const href of ["/home", `${PAGE}/new`, "#top", "mailto:a@example.com", "javascript:alert(1)"])
		assert.equal(outsideOf(href, PAGE), undefined, href);
});

it("sends a waiting tab on once, and never after it was closed", () => {
	const sent: string[] = [];
	const [used, closed] = [waitingTab((to) => sent.push(to)), waitingTab((to) => sent.push(to))];
	used.location.href = "https://a.example/";
	used.location.href = "https://b.example/";
	closed.close();
	closed.location.href = "https://c.example/";
	assert.deepEqual(sent, ["https://a.example/"]);
	assert.equal(closed.closed, true);
});

it("knows a page shown on this machine by its address", () => {
	for (const origin of ["http://127.0.0.1:8799", "http://localhost:8799", "http://[::1]:8799"])
		assert.ok(isHere(origin));
	for (const origin of ["https://pi.example.com", "http://127.0.0.1.example.com", "null", null, undefined])
		assert.ok(!isHere(origin), String(origin));
});

describe("the opener", { skip: process.platform !== "linux" }, () => {
	const before = {
		PATH: process.env.PATH,
		DISPLAY: process.env.DISPLAY,
		WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY,
	};
	let folder: string;
	const opener = async (script: string) => {
		await writeFile(join(folder, "xdg-open"), `#!/bin/sh\n${script}\n`);
		await chmod(join(folder, "xdg-open"), 0o755);
	};
	beforeEach(async () => {
		folder = await mkdtemp(join(tmpdir(), "blocklings-open-"));
		process.env.PATH = `${folder}${delimiter}${before.PATH}`;
		process.env.DISPLAY = ":9";
	});
	afterEach(async () => {
		for (const [name, value] of Object.entries(before))
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		await rm(folder, { recursive: true, force: true });
	});

	it("gets the address as one argument, whatever is in it", async () => {
		await opener(`printf '%s|' "$#" "$1" > "${folder}/got"`);
		assert.equal(await openInBrowser("https://a.example/?a=1&b=$(id)"), true);
		assert.equal(await readFile(join(folder, "got"), "utf8"), "1|https://a.example/?a=1&b=$(id)|");
	});
	it("is said to have failed, so the page opens the link itself", async () => {
		await opener("exit 3");
		assert.equal(await openInBrowser("https://a.example/"), false);
		await opener("exit 0");
		assert.equal(await openInBrowser("file:///etc/passwd"), false);
		delete process.env.DISPLAY;
		delete process.env.WAYLAND_DISPLAY;
		assert.equal(await openInBrowser("https://a.example/"), false);
	});
});
