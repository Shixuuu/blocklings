// A chat as Pi keeps it, for a CLI that keeps its own: what of it the CLI has seen already (a print after every message,
// so a run or a kept session is found by what it holds), and the rest in words.

import { createHash } from "node:crypto";
import type { Message, Tool } from "@earendil-works/pi-roam/v1/worker";

type Picture = { readonly type: "image"; readonly data: string; readonly mimeType: string };
type Block = { readonly type: "text"; readonly text: string } | Picture;

export type Chat = {
	/** The bot's standing instructions. */
	readonly system: string;
	/** The tools it has now. */
	readonly tools: readonly Tool[];
	readonly messages: readonly Message[];
	/** `prints[n]`: the chat up to and with its first `n` messages; `prints[0]`: the instructions alone. */
	readonly prints: readonly string[];
};

/** What to send a CLI: words, with the pictures they mention. */
export type Words = { readonly text: string; readonly pictures: readonly Picture[] };

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const blocksOf = (content: string | readonly Block[]): readonly Block[] =>
	typeof content === "string" ? [{ type: "text", text: content }] : content;
const textOf = (content: string | readonly { readonly type: string }[]): string =>
	typeof content === "string"
		? content
		: content
				.filter((block): block is { type: "text"; text: string } => block.type === "text")
				.map(({ text }) => text)
				.join("\n");
const picturesOf = (content: string | readonly { readonly type: string }[]): Picture[] =>
	typeof content === "string" ? [] : content.filter((block): block is Picture => block.type === "image");

type System = Extract<Message, { role: "system" }>;
/** Instructions, or what changed of them: Pi often says that in their named sections alone, `null` for one taken back. */
const systemText = ({ content, sections }: System): string =>
	[
		textOf(content),
		...Object.entries(sections ?? {}).map(
			([name, section]) => section ?? `What you were told under <${name}> no longer holds.`,
		),
	]
		.filter((part) => part !== "")
		.join("\n\n");

const saidIn = (message: Message) => (message.role === "system" ? systemText(message) : textOf(message.content)).trim();

/** The print after `message`, following `before`. An answer counts by what it said and called, as Pi keeps those alone. */
export function printAfter(before: string, message: Message): string {
	const said = textOf(message.content).trim();
	const pictures = message.role === "assistant" ? [] : picturesOf(message.content).map(({ data }) => sha(data));
	const calls =
		message.role === "assistant"
			? message.content.filter((block) => block.type === "toolCall").map(({ id }) => id)
			: message.role === "toolResult"
				? [message.toolCallId]
				: [];
	const sections = message.role === "system" ? message.sections : undefined;
	return sha(JSON.stringify([before, message.role, said, pictures, calls, sections]));
}

/** An answer that was stopped or failed says nothing the CLI doesn't know better itself. */
const broken = (message: Message) =>
	message.role === "assistant" && (message.stopReason === "aborted" || message.stopReason === "error");

export function readChat(all: readonly Message[]): Chat {
	const [first, ...later] = all;
	const lead = first?.role === "system" ? first : undefined;
	const tools = new Map((lead?.toolsAdded ?? []).map((tool) => [tool.name, tool]));
	const messages: Message[] = [];
	for (const message of lead === undefined ? all : later) {
		if (message.role === "system") {
			for (const { name } of message.toolsRemoved ?? []) tools.delete(name);
			for (const tool of message.toolsAdded ?? []) tools.set(tool.name, tool);
			if (systemText(message) === "") continue;
		}
		if (!broken(message)) messages.push(message);
	}
	const system = lead === undefined ? "" : systemText(lead);
	const prints = [sha(system)];
	for (const message of messages) prints.push(printAfter(prints.at(-1)!, message));
	return { system, tools: [...tools.values()], messages, prints };
}

const RESULT_MOST = 12_000;
const TAG = "chat-so-far";
const cut = (text: string) =>
	text.length <= RESULT_MOST ? text : `${text.slice(0, RESULT_MOST)}\n[${text.length - RESULT_MOST} more characters]`;

/** One earlier message in a transcript. */
function line(message: Message): string {
	const shown = message.role === "assistant" ? 0 : picturesOf(message.content).length;
	const pictures = shown === 0 ? "" : ` [${shown === 1 ? "a picture" : `${shown} pictures`}]`;
	const text = saidIn(message).replaceAll(`</${TAG}>`, `</ ${TAG}>`);
	switch (message.role) {
		case "system":
			return `[instructions changed] ${text}`;
		case "user":
			return `[them] ${text}${pictures}`;
		case "toolResult":
			return `[${message.isError ? "failed" : "result"} of ${message.toolName}] ${cut(text)}${pictures}`;
		case "assistant": {
			const calls = message.content
				.filter((block) => block.type === "toolCall")
				.map((call) => `[you used ${call.name}] ${cut(JSON.stringify(call.arguments))}`);
			return [...(text === "" ? [] : [`[you] ${text}`]), ...calls].join("\n");
		}
	}
}

/**
 * `messages`, which the CLI hasn't seen, as one message to it. New words of the person's go as they are; anything
 * before them that the CLI took no part in (another model answered, or its own session is gone) goes as a transcript.
 */
export function wordsFor(messages: readonly Message[]): Words {
	const from = messages.findLastIndex(({ role }) => role === "assistant" || role === "toolResult") + 1;
	const [before, now] = [messages.slice(0, from), messages.slice(from)];
	const parts: string[] = [];
	const pictures: Picture[] = [];
	// All it missed is what came of its own calls: it was let go while Pi ran them.
	const called = before.every(({ role }) => role === "toolResult");
	if (before.length > 0)
		parts.push(
			`${called ? "What came of your last calls" : "Your chat so far, for you to go on from"}:\n<${TAG}>\n${before.map(line).join("\n\n")}\n</${TAG}>`,
		);
	for (const message of now) {
		const text = saidIn(message);
		if (text !== "") parts.push(message.role === "system" ? `<system-update>\n${text}\n</system-update>` : text);
		pictures.push(...picturesOf(blocksOf(message.content as string | readonly Block[])));
	}
	if (now.length === 0) parts.push("Go on from where you stopped.");
	// A screen the bot just looked at is still what it works from.
	if (now.length === 0 && before.length > 0) pictures.push(...picturesOf(before.at(-1)!.content));
	return { text: parts.join("\n\n"), pictures };
}
