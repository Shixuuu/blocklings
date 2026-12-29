// The line under a chat in the list.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { Hub } from "../contract.ts";
import { lastAnswer } from "../lines.ts";
import { PREVIEW_MAX, previewOf } from "../preview.ts";
import { world } from "./world.ts";

describe("a chat's line", () => {
	it("is one line without Markdown's marks", () => {
		const said = "## Done\n\n- **Pushed** `a1b2` to [main](https://x.test/y)\n\n```sh\ngit log\n```";
		assert.equal(previewOf(said), "Done Pushed a1b2 to main");
	});
	it("is cut short, and says code when that is all there is", () => {
		assert.equal(Array.from(previewOf("word ".repeat(80))).length <= PREVIEW_MAX, true);
		assert.equal(previewOf("```\nx\n```"), "Code");
	});
	it("is the newest answer, not a step that calls a tool", () => {
		const entry = (kind: string, ...content: { type: string; text?: string }[]) => ({ kind, model: [{ content }] });
		const chat = [
			entry("pi.assistant", { type: "text", text: "Looking" }, { type: "toolCall" }),
			entry("pi.input", { type: "text", text: "and now?" }),
			entry("pi.assistant", { type: "text", text: "All *good*." }),
		];
		assert.equal(lastAnswer(chat), "All good.");
		assert.equal(lastAnswer([]), "");
	});
});

describe("the list", () => {
	it("has what a bot answered, under its chat", async () => {
		const w = await world(["**All** set."]);
		try {
			const bot = await w.bot("Ann", "Keeps the books.");
			await w.say(bot.session, "Ready?");
			await w.as(async (ctx) => {
				const hub = await ctx.get(Hub, {});
				const said = ({ rows }: { readonly rows: readonly { id: string; text: string }[] }) =>
					rows.some(({ id, text }) => id === bot.session && text === "All set.");
				await until(hub.lines, said, within("the line", ctx));
			});
		} finally {
			await w.close();
		}
	});
});
