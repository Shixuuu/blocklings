// What a chat says of something a bot saved: from the call as it was made, and from a script's, whose arguments are cut.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { savedBy } from "../saved.ts";
import { type World, world } from "./world.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

/** A settled script's calls, as its result lists them: what a chat's cards are drawn from. */
type Listed = { readonly name: string; readonly args: string; readonly subject?: Record<string, string> };

const cut = (text: string) => ({ kind: "cut", text }) as const;

describe("what was saved", () => {
	it("is what the call was given", () => {
		const claim = { claim: "Tea at four.", source: "you" };
		assert.deepEqual(savedBy({ name: "remember", args: { kind: "object", value: claim } }), {
			kind: "claim",
			text: "Tea at four.",
			source: "you",
			cut: false,
		});
		const file = { path: "memory.md", text: "# M" };
		assert.deepEqual(savedBy({ name: "write_memory", args: { kind: "object", value: file } }), {
			kind: "file",
			...file,
		});
	});

	it("is a bot's soul too, once the person agreed", () => {
		const soul = { text: "# Tess" };
		assert.deepEqual(savedBy({ name: "propose_soul", args: { kind: "object", value: soul } }), {
			kind: "file",
			path: "soul.md",
			...soul,
		});
		const cutShort = savedBy({ name: "propose_soul", args: cut('{"text":"# Te'), subject: { path: "soul.md" } });
		assert.deepEqual(cutShort, { kind: "file", path: "soul.md", text: undefined });
	});

	it("is whole by its subject where a script's list cut it", () => {
		const subject = { claim: 'Say "hi".', source: "you" };
		const saved = savedBy({ name: "remember", args: cut('{"claim":"Say \\"h'), subject });
		assert.deepEqual(saved, { kind: "claim", text: 'Say "hi".', source: "you", cut: false });
		const args = cut('{"path":"library/topics/tea.md","text":"# Te');
		const file = { kind: "file", path: "library/topics/tea.md", text: undefined };
		assert.deepEqual(savedBy({ name: "write_memory", args, subject: { path: file.path } }), file);
		assert.deepEqual(savedBy({ name: "write_memory", args, subject: null }), file, "of a script from before");
	});

	it("says that only its start is known, also cut in the middle of a sign", () => {
		const start = (text: string) => savedBy({ name: "remember", args: cut(text), subject: null });
		assert.deepEqual(start('{"claim":"Tea \\u00'), { kind: "claim", text: "Tea \\u00", source: "", cut: true });
		assert.deepEqual(start('{"claim":"Tea \\'), { kind: "claim", text: "Tea ", source: "", cut: true });
		assert.deepEqual(start('{"cl'), { kind: "claim", text: "", source: "", cut: true });
	});

	it("is known of a script's calls too, as Pi Roam keeps them", async () => {
		const claim = "Tea at four. ".repeat(30).trim();
		const file = { path: "library/topics/tea.md", text: `# Tea\n${"Green. ".repeat(500)}` };
		const code =
			`await tools.remember(${JSON.stringify({ claim, source: "you" })});` +
			`await tools.remember(${JSON.stringify({ claim: "x".repeat(1900), source: "you" })});` +
			`await tools.write_memory(${JSON.stringify(file)});`;
		w = await world([callAnswer("codemode", { code }), "Done."]);
		const bot = await w.bot("Tess");
		await w.say(bot.session, "Keep this");
		const { entries } = await w.hears(bot.session, "Done.");
		const calls = entries.flatMap(({ model }) => {
			const details = (model?.[0] as { details?: { calls?: readonly Listed[] } } | undefined)?.details;
			return details?.calls ?? [];
		});
		const [short, long, wrote] = calls.map(({ name, args, subject }) =>
			savedBy({ name, args: cut(args), ...(subject === undefined ? {} : { subject }) }),
		);
		assert.deepEqual(short, { kind: "claim", text: claim, source: "you", cut: false });
		assert.ok(long?.kind === "claim" && long.cut && long.text.startsWith("xxx"), JSON.stringify(long));
		assert.deepEqual(wrote, { kind: "file", path: file.path, text: undefined });
	});
});
