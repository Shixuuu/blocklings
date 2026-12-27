// A bot's computer as tools of its sessions. The desktop is worked by a helper alone: the call is refused in the bot's
// own chat, so its screenshots never fill the chat's context.

import { obj, str } from "@earendil-works/pi-roam/v1";
import { type ConversationId, chord } from "@earendil-works/pi-roam/v1/worker";
import { defineTool, type HarnessTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { ComputerStep } from "./contract.ts";
import { SCREEN } from "./guest.ts";
import { givenText } from "./prompt.ts";
import type { BotRef } from "./worker.ts";

const text = (value: string) => ({ output: [{ type: "text" as const, text: value }] });

export function computerTools(bot: BotRef, isMain: (conversation: ConversationId) => boolean): HarnessTool[] {
	return [
		defineTool({
			name: "wake_computer",
			direct: true,
			scope: "main",
			description:
				"Turn on your own Linux computer, made on first use (a few minutes then, seconds later). Your file and shell " +
				"tools work there from your next step on. It keeps its files and sign-ins, and sleeps by itself when unused.",
			parameters: obj({}),
			execute: async (_args, _api, context) => {
				// What was given since this context began isn't in the prompt.
				const given = await chord(async (ctx) => {
					await bot.wakeComputer!({}, ctx);
					return givenText(await bot.opening!({}, ctx));
				}, context);
				return text(
					"Your computer is on and your file and shell tools work there now, in /home/bot. You have sudo. For its " +
						`desktop and browser, spawn a helper with the goal.\n${given}`.trim(),
				);
			},
		}),
		defineTool({
			name: "computer",
			direct: true,
			description:
				"For helpers only: one step on the bot computer's desktop, answered with a screenshot " +
				`(${SCREEN.width}x${SCREEN.height}; positions are pixels from the top left). Start with "look", or "open" with a ` +
				'url for the browser. Then "click" (x, y, button, times), "type" (text, into what has the focus), "key" ' +
				'(keys, such as "Return" or "ctrl+l"), "scroll" (x, y, turns; negative is up), "drag" (x, y, toX, toY), "move", ' +
				'"wait" (seconds). Look at each screenshot before the next step. Never type a password or pass a captcha: end and ' +
				"report that the person must take over.",
			parameters: ComputerStep,
			execute: async (step, api, context) => {
				if (isMain(api.conversationId))
					throw new Error("Only a helper works the desktop. Spawn one with the goal and what to report back.");
				const missing = missingOf(step);
				if (missing !== undefined) throw new Error(`"${step.do}" needs ${missing}.`);
				const { image } = await chord((ctx) => bot.act!({ step }, ctx), context);
				return {
					output: [
						{ type: "image" as const, data: Buffer.from(image).toString("base64"), mimeType: "image/jpeg" },
					],
				};
			},
		}),
		defineTool({
			name: "ask_to_take_over",
			direct: true,
			scope: "main",
			description:
				"Ask the person to take over your computer's screen for something only they can do: sign in, a captcha, a " +
				"payment. Leave the screen where they need it first. They hand it back and you go on.",
			parameters: obj({ why: str({ min: 1, max: 300 }) }),
			execute: async (args, _api, context) => {
				await chord((ctx) => bot.askTakeOver!(args, ctx), context);
				return text(
					"Asked. Tell them in one line what to do there, then end your turn; you'll hear when they hand it back.",
				);
			},
		}),
	];
}

/** What a step lacks, in words. */
export function missingOf(step: ComputerStep): string | undefined {
	const placed = step.x !== undefined && step.y !== undefined;
	switch (step.do) {
		case "click":
		case "move":
			return placed ? undefined : "x and y";
		case "drag":
			return placed && step.toX !== undefined && step.toY !== undefined ? undefined : "x, y, toX and toY";
		case "type":
			return step.text === undefined ? "text" : undefined;
		case "key":
			return step.keys === undefined ? "keys" : undefined;
		case "open":
			return step.url === undefined ? "url" : undefined;
		default:
			return undefined;
	}
}
