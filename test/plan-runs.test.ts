// A chat on each plan's program, asked as Pi asks a model: answer by answer, the tools run on this side.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { isRetryableAssistantError, type Message } from "@earendil-works/pi-roam/v1/worker";
import { PLANS, type PlanId } from "../model.ts";
import { PlanRuns } from "../plan-runs.ts";
import { planProvider } from "../plan-worker.ts";
import { type StandIns, standIns } from "./stand-ins.ts";

type Answer = Extract<Message, { role: "assistant" }>;
type Tools = NonNullable<Extract<Message, { role: "system" }>["toolsAdded"]>;

let programs: StandIns;
let data: string;
let runs: PlanRuns;
beforeEach(async () => {
	programs = await standIns();
	data = await mkdtemp(join(tmpdir(), "blocklings-data-"));
	process.env.BLOCKLINGS_DATA = data;
	runs = new PlanRuns();
});
afterEach(async () => {
	await runs.close();
	await programs.remove();
	await rm(data, { recursive: true, force: true });
});

const TOOLS = [{ name: "word", description: "Gives a word.", parameters: { type: "object", properties: {} } }];
const system = (tools: readonly object[] = TOOLS): Message => ({
	role: "system",
	content: "You are Tess.",
	toolsAdded: tools as unknown as Tools,
	timestamp: 0,
});
const user = (content: string): Message => ({ role: "user", content, timestamp: 0 });
const MODEL = { id: "claude-opus-9", api: "x", provider: "x", thinkingLevelMap: { low: "low", high: "high" } };

function ask(plan: PlanId, chat: readonly Message[], signal?: AbortSignal) {
	return planProvider(plan, runs).streamSimple(MODEL as never, { messages: chat } as never, { signal });
}
/** One answer, added to the chat. */
async function next(plan: PlanId, chat: Message[]): Promise<Answer> {
	const answer = (await ask(plan, chat).result()) as Answer;
	chat.push(answer);
	return answer;
}
const textOf = ({ content }: Answer) => content.map((block) => (block.type === "text" ? block.text : "")).join("");
const callsOf = ({ content }: Answer) => content.flatMap((block) => (block.type === "toolCall" ? [block] : []));
const results = (answer: Answer): Message[] =>
	callsOf(answer).map(({ id, name, arguments: { n } }) => ({
		role: "toolResult",
		toolCallId: id,
		toolName: name,
		content: [{ type: "text", text: `word ${n}` }],
		isError: false,
		timestamp: 0,
	}));
const TWO = 'use word {"n":1}\nuse word {"n":2}';

for (const plan of PLANS)
	describe(plan, () => {
		it("hands its tool calls to Pi and goes on with the results", async () => {
			const chat = [system(), user(TWO)];
			const seen: number[] = [];
			let answer = await next(plan, chat);
			while (answer.stopReason === "toolUse") {
				seen.push(...callsOf(answer).map(({ arguments: { n } }) => n as number));
				chat.push(...results(answer));
				answer = await next(plan, chat);
			}
			assert.deepEqual(seen, [1, 2]);
			assert.equal(textOf(answer), "told: word 1 and word 2");
			assert.equal(answer.stopReason, "stop");
			assert.equal(answer.usage.totalTokens, 15);
		});

		it("keeps one process for a chat, and tells it only what is new", async () => {
			const chat = [system(), user("one")];
			const first = textOf(await next(plan, chat));
			chat.push(user("two"));
			const second = textOf(await next(plan, chat));
			assert.match(first, /^new \d+: one \(1 heard\)$/);
			assert.equal(second, first.replace("one (1", "two (2"));
		});

		it("goes on with the same process when asked again the moment it answered", async () => {
			const chat = [system(), user('use word {"n":1}')];
			const calls = (await ask(plan, chat).result()) as Answer;
			const again = ask(plan, [...chat, calls, ...results(calls)]);
			assert.equal(textOf((await again.result()) as Answer), "told: word 1");
			chat.push(calls, ...results(calls), (await again.result()) as Answer, user("your calls?"));
			// Told of it any other way, its session would hold that the call was handed on.
			assert.equal(textOf(await next(plan, chat)), "word 1");
		});

		it("stops at once, and goes on after", async () => {
			const chat = [system(), user("hello")];
			await next(plan, chat);
			chat.push(user("count"));
			const stop = new AbortController();
			const stream = ask(plan, chat, stop.signal);
			for await (const event of stream) if (event.type === "text_delta") stop.abort();
			const stopped = (await stream.result()) as Answer;
			assert.equal(stopped.stopReason, "aborted");
			chat.push(stopped, user("still there?"));
			assert.match(textOf(await next(plan, chat)), /^(new|resumed) \d+: still there\?/);
		});

		it("resumes its session in another worker", async () => {
			const chat = [system(), user("one")];
			await next(plan, chat);
			await runs.close();
			runs = new PlanRuns();
			chat.push(user("two"));
			assert.match(textOf(await next(plan, chat)), /^resumed \d+: two \(2 heard\)$/);
			chat.push(user('use word {"n":7}'));
			const calls = await next(plan, chat);
			chat.push(...results(calls));
			assert.equal(textOf(await next(plan, chat)), "told: word 7");
		});

		it("tells whoever waits when the plugin is updated in the middle of an answer, and goes on in the new one", async () => {
			const chat = [system(), user("count")];
			const stream = ask(plan, chat);
			let closed: Promise<void> | undefined;
			for await (const event of stream) if (event.type === "text_delta") closed ??= runs.close();
			const cut = (await stream.result()) as Answer;
			await closed;
			assert.equal(cut.stopReason, "error");
			// Pi asks again by itself after this one, and only after one like it.
			assert.ok(isRetryableAssistantError(cut), cut.errorMessage);
			assert.equal(
				((await ask(plan, chat).result()) as Answer).stopReason,
				"error",
				"nothing starts in the old one",
			);
			runs = new PlanRuns();
			chat.push(cut, user("still there?"));
			assert.match(textOf(await next(plan, chat)), /still there\?/);
		});

		it("doesn't take a call Pi ended its turn on for one the person refused", async () => {
			const chat = [system(), user('use word {"n":1}')];
			const calls = await next(plan, chat);
			// Ending a routine's run ends the turn, and then the worker.
			await runs.close();
			runs = new PlanRuns();
			chat.push(...results(calls), user("your calls?"));
			assert.equal(textOf(await next(plan, chat)), "Handed to Pi Roam. What came of it is in the next message.");
		});

		it("is told the chat when a resumed session comes back without its tools", async () => {
			const chat = [system(), user("one")];
			await next(plan, chat);
			await runs.close();
			runs = new PlanRuns();
			await writeFile(join(programs.state, "loses-tools"), "");
			chat.push(user("two"));
			assert.match(textOf(await next(plan, chat)), /^new \d+: two \(1 heard\)$/);
		});

		it("has the tools it is given later", async () => {
			const chat = [system(), user("one")];
			await next(plan, chat);
			const more = { name: "more", description: "More.", parameters: { type: "object", properties: {} } };
			chat.push({ role: "system", content: "", toolsAdded: [more] as unknown as Tools, timestamp: 0 }, user("two"));
			// Antigravity's session keeps the tools it began with, so it begins another.
			const how = plan === "claude" ? /^resumed \d+: two \(2 heard\)$/ : /^new \d+: two \(1 heard\)$/;
			assert.match(textOf(await next(plan, chat)), how);
		});

		it("is told the chat when its own session is gone", async () => {
			const chat = [system(), user("the word is plum")];
			await next(plan, chat);
			await runs.close();
			await rm(programs.state, { recursive: true, force: true });
			await programs.remove();
			programs = await standIns();
			runs = new PlanRuns();
			chat.push(user("two"));
			assert.match(textOf(await next(plan, chat)), /^new \d+: two \(1 heard\)$/);
		});

		it("answers beside another chat with the same start", async () => {
			const [a, b] = [
				[system(), user("one")],
				[system(), user("one")],
			];
			await Promise.all([next(plan, a), next(plan, b)]);
			a.push(user("from a"));
			b.push(user("from b"));
			const [saysA, saysB] = await Promise.all([next(plan, a), next(plan, b)]);
			assert.match(textOf(saysA), /from a \(2 heard\)$/);
			assert.match(textOf(saysB), /from b \(2 heard\)$/);
		});

		it("says what to do when it is signed out, and passes a limit's own words on", async () => {
			const limited = await next(plan, [system(), user("limit")]);
			assert.equal(limited.stopReason, "error");
			assert.equal(limited.errorMessage, "You've hit your session limit, resets 3pm");
			await rm(join(programs.state, `${plan === "claude" ? "claude" : "agy"}-signed-in`));
			const out = await next(plan, [system(), user("hello")]);
			assert.match(out.errorMessage ?? "", /^(Claude|Google) is signed out\. Connect it again under Connectors\.$/);
		});

		it("passes on the last words of a program that breaks", async () => {
			const program = join(programs.state, "../bin", plan === "claude" ? "claude" : "agy");
			await writeFile(program, "#!/bin/sh\necho 'no such library' >&2\nexit 127\n");
			const broken = await next(plan, [system(), user("hello")]);
			assert.match(broken.errorMessage ?? "", /^(Claude Code|Antigravity): no such library$/);
		});
	});

it("lets a person steer Claude in the middle of its work", async () => {
	const chat = [system(), user('use word {"n":1}')];
	const calls = await next("claude", chat);
	chat.push(...results(calls), user("and be brief"));
	assert.equal(textOf(await next("claude", chat)), "told: word 1, also: and be brief");
});

it("has Google hear a message sent in the middle of its work after it", async () => {
	const chat = [system(), user('use word {"n":1}')];
	const calls = await next("antigravity", chat);
	chat.push(...results(calls), user("and be brief"));
	assert.match(textOf(await next("antigravity", chat)), /and be brief/);
});

for (const [from, to] of [
	["claude", "antigravity"],
	["antigravity", "claude"],
] as const)
	it(`carries a chat from ${from} to ${to} and back, with its tools`, async () => {
		const chat = [system(), user('use word {"n":1}')];
		chat.push(...results(await next(from, chat)));
		await next(from, chat);
		chat.push(user("what do you know?"));
		const there = textOf(await next(to, chat));
		assert.match(there, /^new: Your chat so far[\s\S]*\[them\] use word \{"n":1\}/);
		assert.match(there, /\[you used word\] \{"n":1\}[\s\S]*\[result of word\] word 1[\s\S]*\[you\] told: word 1/);
		// The same tools, run by Pi as before.
		chat.push(user('use word {"n":2}'));
		const calls = await next(to, chat);
		assert.deepEqual(
			callsOf(calls).map(({ name }) => name),
			["word"],
		);
		chat.push(...results(calls));
		assert.equal(textOf(await next(to, chat)), "told: word 2");
		// Back again it goes on with its own session, and is told only what it missed.
		chat.push(user("what do you know?"));
		const back = textOf(await next(from, chat));
		const missed = back.split("\n---\n").at(-1)!;
		assert.equal(back.split("\n---\n").length, 2);
		assert.match(
			missed,
			/^This chat went on while you thought with another model\.[^\n]*:\n<chat-so-far>\n\[them\] what do you know\?/,
		);
		assert.match(missed, /\[result of word\] word 2/);
	});
