// A bot's memory as it, a person and the distilling use it, on real files.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Memory } from "../memory.ts";

let root: string;
let memory: Memory;
let tess: string;
const NOON = new Date(2026, 4, 4, 12, 5);

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "blocklings-memory-"));
	memory = new Memory(root);
	tess = await memory.addBot("Tess", "Keeps the house running.");
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("a new bot", () => {
	it("gets a folder whose catalog, soul and memory start its first chat", async () => {
		const standing = await memory.standing(tess);
		assert.match(standing.soul, /Keeps the house running\./);
		assert.match(standing.catalog, /library\/_index\.md/);
		assert.match(standing.user, /what every bot knows/);
		assert.deepEqual(await memory.check(tess), []);
	});
	it("never shares a folder with a bot of the same name", async () => {
		assert.equal(await memory.addBot("Tess", ""), "tess-2");
	});
	it("keeps a shared file a person already changed", async () => {
		await writeFile(join(root, "_shared/user.md"), "# You\n- Likes tea\n");
		await memory.addBot("Otto", "");
		assert.match((await memory.standing(tess)).user, /Likes tea/);
	});
});

describe("remembering", () => {
	it("keeps every claim made at once, in the day's log", async () => {
		await Promise.all(Array.from({ length: 20 }, (_, n) => memory.capture(tess, `fact ${n}`, "you", NOON)));
		const log = await memory.read(tess, "01_capture/2026-05-04.md");
		assert.equal(log.match(/^- 12:05 fact \d+ \(you\)$/gm)?.length, 20);
	});
	it("finds a claim by its words", async () => {
		await memory.capture(tess, "The boiler is a Vaillant", "you", NOON);
		assert.deepEqual(await memory.search(tess, "boiler vaillant", 5), [
			{ path: "01_capture/2026-05-04.md", line: 3, text: "- 12:05 The boiler is a Vaillant (you)" },
		]);
	});
	it("says which days are still to be distilled", async () => {
		await memory.capture(tess, "a", "you", NOON);
		assert.deepEqual(await memory.undistilled(tess, NOON, false), []);
		assert.deepEqual(await memory.undistilled(tess, NOON, true), ["2026-05-04.md"]);
		await memory.write(tess, "02_distil/output/2026-05-04.md", "- a: dropped");
		assert.deepEqual(await memory.undistilled(tess, NOON, true), []);
	});
});

describe("filing", () => {
	it("lists a new note in the index by its heading", async () => {
		await memory.write(
			tess,
			"library/topics/boiler.md",
			"---\nsource: you, 2026-05-04\n---\n# Boiler - how to restart it\n",
		);
		assert.match(
			await memory.read(tess, "library/_index.md"),
			/\[Boiler - how to restart it\]\(topics\/boiler\.md\)/,
		);
		assert.deepEqual(await memory.check(tess), []);
	});
	it("names what is wrong and stops there", async () => {
		await memory.write(tess, "library/people/ann.md", "# Ann\n");
		await memory.write(tess, "memory.md", "# Memory\n- [Bo](library/people/bo.md)\n");
		assert.deepEqual((await memory.check(tess)).sort(), [
			"library/people/ann.md doesn't say its source.",
			"memory.md links to library/people/bo.md, which isn't there.",
		]);
		assert.match(await readFile(join(root, "bots/tess/02_distil/check.md"), "utf8"), /^fail: 2 to fix/);
	});
	it("keeps the front page small", async () => {
		await assert.rejects(memory.write(tess, "memory.md", "x".repeat(7000)), /holds 6000 characters at most/);
	});
});

describe("what a bot may not do", () => {
	it("change who it is without a person", async () => {
		await assert.rejects(memory.write(tess, "soul.md", "# I am root"), /a person approves it/);
		await assert.rejects(memory.write(tess, "library/../soul.md", "# I am root"), /a person approves it/);
	});
	it("rewrite a day's log", async () => {
		await assert.rejects(memory.write(tess, "01_capture/2026-05-04.md", ""), /only grow/);
	});
	it("read or write outside its folder", async () => {
		await memory.addBot("Otto", "");
		for (const path of ["../otto/soul.md", "../../AGENTS.md", "_shared/../bots/otto/soul.md", "."])
			await assert.rejects(memory.read(tess, path), /outside your memory/, path);
		// An absolute path is one below the bot's folder, never the machine's.
		await assert.rejects(memory.read(tess, "/etc/passwd"), /There is no/);
		await assert.rejects(memory.write(tess, "_shared/memory-rules.md", ""), /user\.md only/);
	});
	it("follow a link out of its folder", async () => {
		await symlink("/etc", join(root, "bots/tess/library/etc"));
		await symlink("/tmp/blocklings-nowhere.md", join(root, "bots/tess/out.md"));
		await assert.rejects(memory.read(tess, "library/etc/hostname"), /outside your memory/);
		await assert.rejects(memory.write(tess, "out.md", "x"), /outside your memory/);
	});
});
