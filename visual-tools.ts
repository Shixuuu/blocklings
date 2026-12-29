// What a bot shows in its chat, as tools of its main session: the chat draws the call itself (`visual-card.tsx`).

import { obj, str } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, type HarnessTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { type Role, ShowInput } from "./contract.ts";
import { Visual, VisualKind } from "./model.ts";
import { SHOW } from "./visual-frame.ts";
import type { BotRef } from "./worker.ts";

const ABOUT = `Show the person something right in the chat, where they read you, on a phone too. Give path or html.

path: a file on their machine, whole path. Pictures (png jpg gif webp avif svg), video (mp4 with H.264 plays everywhere,
webm, mov), sound (mp3 m4a wav ogg opus flac) and a page (html). The chat keeps a copy, so the file may
change or go. A file on your own computer isn't there: bring it over first.

html: a page of your own, live in the chat: a chart, a drawing, an animation, something to press. CSS and
scripts inline, at most 500 KB; https resources load. Sandboxed: no sign-in, no storage, no Pi. It works from 300 px wide,
and is made for this one thing. Pi's look is there to use: var(--bg --card --text --muted --line --accent --good --warn
--bad), which follow light and dark, and the classes stack row (end) grid card big small muted good warn bad bar list.
height: in px, for a page that fills whatever it gets. Else leave it out: it is as high as its content.

A plain flowchart, sequence or timeline needs none of this: write a \`\`\`mermaid block in your answer.
After an html of any size call check_shown: it tells what went wrong in it.`;

export function visualTools(bot: BotRef, role: Role): HarnessTool[] {
	// Nobody reads a background session.
	if (role !== "main" && role !== "side") return [];
	return [
		defineTool({
			name: SHOW,
			direct: true,
			scope: "main",
			description: ABOUT,
			parameters: ShowInput,
			structuredOutputSchema: obj({ id: str(), kind: VisualKind }),
			// A script's list of its calls keeps this alone of an answer: the card finds what to draw by it.
			subject: (_args, outcome): Record<string, string> => {
				const made = outcome?.structuredOutput as { readonly id?: string } | undefined;
				return typeof made?.id === "string" ? { visual: made.id } : {};
			},
			execute: async (args, _api, context) => answered(await chord((ctx) => bot.show!(args, ctx), context)),
		}),
		defineTool({
			name: "check_shown",
			direct: true,
			scope: "main",
			description:
				"What became of something you showed, by its id: seen (whether the person had it open yet; it waits some seconds " +
				"for that), and trouble (what went wrong in its page; show a mended one).",
			parameters: obj({ id: str() }),
			structuredOutputSchema: Visual,
			execute: async ({ id }, _api, context) => {
				const look = () => chord((ctx) => bot.shown!({ id }, ctx), context);
				let found = await look();
				for (let tries = 0; !found.seen && tries < 8; tries++) {
					await new Promise((resolve) => setTimeout(resolve, 1000));
					context.abortSignal?.throwIfAborted();
					found = await look();
				}
				return answered(found);
			},
		}),
	];
}
