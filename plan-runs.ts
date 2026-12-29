// A bot thinking through a CLI (`plan-cli.ts`). The CLI runs its own loop; Pi follows it one answer at a time:
//
//   Pi asks for an answer -> the CLI gets what it hasn't seen of the chat and speaks -> it calls a tool -> Pi takes the
//   answer with the call, runs it as the bot's own, and asks again with the result -> the CLI's waiting call gets it.
//
// So a bot's approvals, computer, helpers, routines and rooms are Pi's as for any model. A process goes on where it
// stopped when the chat Pi sends holds what it has seen (`readChat`'s prints). One that is gone is resumed by the CLI's
// own session, and without one the CLI is told the chat.

import { type ChildProcess, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import {
	type AssistantMessageEventStream,
	createAssistantMessageEventStream,
	type Message,
	type Tool,
} from "@earendil-works/pi-roam/v1/worker";
import { dataFolder } from "./engine.ts";
import type { PlanId } from "./model.ts";
import { type Chat, printAfter, readChat, wordsFor } from "./plan-chat.ts";
import { CLIS, type Cli, type Tokens, type Told } from "./plan-cli.ts";
import { cliEnv, findCli, PROGRAMS } from "./plan-program.ts";
import { type ToolAnswer, ToolServer } from "./plan-tools.ts";

type AssistantMessage = Extract<Message, { role: "assistant" }>;
type Result = Extract<Message, { role: "toolResult" }>;

/** One request of Pi's. */
export type Request = {
	readonly plan: PlanId;
	readonly model: string;
	readonly effort: string;
	readonly messages: readonly Message[];
	readonly signal: AbortSignal | undefined;
	/** The answer to fill, as Pi keeps it. */
	readonly message: AssistantMessage;
};

/** An idle process is let go after this long; its session is resumed when the chat goes on. */
const IDLE = 5 * 60_000;
const MOST_IDLE = 4;
const STOPS_WITHIN = 3000;
/** Ms a CLI has to write down what a call it is let go with was answered. */
const SETTLED_WITHIN = 600;
const HANDED_ON: ToolAnswer = {
	content: [{ type: "text", text: "Handed to Pi Roam. What came of it is in the next message." }],
	isError: false,
};
/** Long enough that a message sent just before a tool's result is with the CLI before it. */
const HEARD_WITHIN = 100;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Where the CLIs' sessions are kept track of: `seen/<print>` names the session that has seen exactly that much. */
const root = () => join(dataFolder(), "plans");
type Kept = { readonly folder: string; readonly session: string; readonly tools: string };
const keptPath = (plan: PlanId, print: string) => join(root(), "seen", `${plan}-${print}.json`);

/** The kept session for a print, taken: no second run goes on with it. */
async function take(plan: PlanId, print: string): Promise<Kept | undefined> {
	const path = keptPath(plan, print);
	const mine = `${path}.${randomUUID()}`;
	try {
		await rename(path, mine);
		const kept = JSON.parse(await readFile(mine, "utf8")) as Kept;
		await rm(mine, { force: true });
		return kept;
	} catch {
		return undefined;
	}
}

/** What keeps a process from serving another request: other instructions, another model. Tools change between turns. */
type Settings = { readonly instructions: string; readonly model: string; readonly effort: string };
const toolsOf = (tools: readonly Tool[]) =>
	createHash("sha256")
		.update(JSON.stringify(tools.map(({ name, description, parameters }) => [name, description, parameters])))
		.digest("hex");

/** One CLI process and the chat it is in. */
class Run {
	readonly #cli: Cli;
	readonly #folder: string;
	readonly #told: Told[] = [];
	#wake: (() => void) | undefined;
	#onSettled: (() => void) | undefined;
	#child: ChildProcess | undefined;
	#closeTools: (() => void) | undefined;
	#session = "";
	#complaint = "";
	/** Calls the CLI waits on. */
	readonly #waiting = new Map<string, (answer: ToolAnswer) => void>();
	/** Answers whose call the CLI hasn't sent yet. */
	readonly #early = new Map<string, ToolAnswer>();
	/** Calls told to Pi and not answered yet. */
	readonly asked = new Set<string>();
	readonly settings: Settings;
	readonly tools: string;
	/** Whether the CLI asked which tools there are. */
	hasTools = false;
	/** The print of the chat it has seen. */
	seen = "";
	busy = false;
	gone = false;
	usedAt = Date.now();

	constructor(cli: Cli, folder: string, settings: Settings, tools: string) {
		this.#cli = cli;
		this.#folder = folder;
		this.settings = settings;
		this.tools = tools;
	}

	get plan(): PlanId {
		return this.#cli.id;
	}
	get steers(): boolean {
		return this.#cli.steers;
	}
	/** It waits for a message, with nothing left to tell. */
	get rests(): boolean {
		return this.asked.size === 0 && this.#told.length === 0 && !this.gone;
	}

	async start(command: string, tools: ToolServer, chat: Chat, resume: string): Promise<void> {
		await mkdir(this.#folder, { recursive: true, mode: 0o700 });
		const server = await tools.open({
			tools: () => {
				this.hasTools = true;
				return chat.tools;
			},
			call: (id, name, args, gone) => this.#called(id, name, args, gone),
		});
		this.#closeTools = server.close;
		const { model, effort } = this.settings;
		const args = await this.#cli.start({
			folder: this.#folder,
			system: chat.system,
			tools: chat.tools,
			model,
			effort,
			server,
			resume,
			once: chat.tools.length === 0,
		});
		this.#session = resume;
		const child = spawn(command, args, { cwd: this.#folder, env: cliEnv(), stdio: ["pipe", "pipe", "pipe"] });
		this.#child = child;
		child.stdin.on("error", () => undefined);
		child.stderr.on("data", (chunk: Buffer) => {
			this.#complaint = `${this.#complaint}${chunk}`.slice(-2000);
		});
		const lines = createInterface({ input: child.stdout });
		lines.on("line", (line) => this.#line(line));
		const ended = (why: string) => {
			if (this.gone) return;
			this.gone = true;
			this.#closeTools?.();
			this.#tell({ kind: "done", problem: this.#complaint.trim() || why, refused: false });
		};
		child.once("error", (error) => ended(error.message));
		// After the last line, which may say why.
		child.once("close", (code) => ended(`It stopped (${code}).`));
	}

	/** Sends a message; the chat is seen up to `print` from then on. */
	async say(messages: readonly Message[], print: string, goesOn = true): Promise<void> {
		const line = await this.#cli.say(wordsFor(messages, goesOn), this.#folder);
		this.#child?.stdin?.write(`${line}\n`);
		await this.see(print);
	}

	answer({ toolCallId, content, isError }: Result): void {
		if (!this.asked.delete(toolCallId)) return;
		const answer: ToolAnswer = {
			content: content.length === 0 ? [{ type: "text", text: "Done." }] : content,
			isError,
		};
		this.#hand(toolCallId, answer);
	}

	#hand(id: string, answer: ToolAnswer): void {
		const waits = this.#waiting.get(id);
		if (waits === undefined) this.#early.set(id, answer);
		else {
			this.#waiting.delete(id);
			waits(answer);
		}
	}

	/** The next it tells; `undefined` when nothing came within `most` ms. */
	async next(signal: AbortSignal | undefined, most: number): Promise<Told | undefined> {
		if (this.#told.length === 0 && signal?.aborted !== true) {
			await new Promise<void>((resolve) => {
				const timer = most > 0 ? setTimeout(resolve, most) : undefined;
				const wake = () => {
					clearTimeout(timer);
					signal?.removeEventListener("abort", wake);
					resolve();
				};
				this.#wake = wake;
				signal?.addEventListener("abort", wake, { once: true });
			});
			this.#wake = undefined;
		}
		return this.#told.shift();
	}

	/** Keeps the session under what it has seen now. */
	async see(print: string): Promise<void> {
		const before = this.seen;
		this.seen = print;
		if (this.#session === "") return;
		const kept: Kept = { folder: this.#folder, session: this.#session, tools: this.tools };
		await mkdir(join(root(), "seen"), { recursive: true, mode: 0o700 });
		await writeFile(keptPath(this.plan, print), JSON.stringify(kept), { mode: 0o600 });
		if (before !== "" && before !== print) await rm(keptPath(this.plan, before), { force: true });
	}

	/**
	 * Lets the process go; it has a moment to write its session down. Settles when it is gone. `updated`: the plugin's
	 * code is replaced under it, which nobody asked for: whoever waits for an answer is told so, and it is no refusal.
	 */
	async stop(updated = false): Promise<void> {
		const child = this.#child;
		this.gone = true;
		if (updated) this.#tell({ kind: "done", problem: LET_GO, refused: false });
		if (child === undefined || child.exitCode !== null || child.signalCode !== null) return;
		const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
		// A call left open goes into its session as one the person refused, and it stops making such calls.
		const handedOn = this.asked.size > 0;
		if (handedOn) {
			// One may not have reached the tool server yet.
			for (const id of this.asked) this.#hand(id, HANDED_ON);
			const settled = new Promise<void>((resolve) => {
				this.#onSettled = resolve;
			});
			await Promise.race([settled, exited, wait(SETTLED_WITHIN)]);
		}
		this.#closeTools?.();
		child.stdin?.end();
		// SIGINT is a person's Stop to it, and goes into its session as one.
		child.kill(handedOn || updated ? "SIGTERM" : "SIGINT");
		const timer = setTimeout(() => child.kill("SIGKILL"), STOPS_WITHIN);
		await exited;
		clearTimeout(timer);
	}

	/** Leaves nothing of it behind here. */
	async forget(): Promise<void> {
		await rm(keptPath(this.plan, this.seen), { force: true });
		await rm(this.#folder, { recursive: true, force: true });
	}

	#line(line: string): void {
		let heard: readonly Told[];
		try {
			heard = this.#cli.hear(line);
		} catch {
			// Not one of its messages: a warning printed among them.
			return;
		}
		for (const told of heard) {
			if (told.kind === "settled") {
				this.asked.delete(told.id);
				if (this.asked.size === 0) this.#onSettled?.();
			} else if (told.kind === "session") {
				const known = this.#session === told.id;
				this.#session = told.id;
				if (!known) void this.see(this.seen).catch(() => undefined);
			} else if (!this.gone) this.#tell(told);
		}
	}

	#tell(told: Told): void {
		this.#told.push(told);
		this.#wake?.();
	}

	/** The CLI's call reached the tool server. */
	#called(
		id: string | undefined,
		name: string,
		args: Readonly<Record<string, unknown>>,
		gone: AbortSignal,
	): Promise<ToolAnswer> {
		const call = id ?? `call_${randomUUID().replaceAll("-", "")}`;
		// One that names its calls said this one already, in its answer.
		if (id === undefined) this.#tell({ kind: "call", id: call, name, args });
		const early = this.#early.get(call);
		if (early !== undefined) {
			this.#early.delete(call);
			return Promise.resolve(early);
		}
		return new Promise((resolve) => {
			this.#waiting.set(call, resolve);
			gone.addEventListener("abort", () => void this.#waiting.delete(call), { once: true });
		});
	}

	/** Ms after a call within which others of the same answer come. */
	get settles(): number {
		return this.#cli.settles;
	}
}

/** The CLIs of one session's worker. */
export class PlanRuns {
	readonly #runs = new Set<Run>();
	readonly #tools = new ToolServer();
	readonly #sweeper = setInterval(() => this.#sweep(), 30_000);
	/** Whether the plugin's code is being replaced: nothing starts here any more. */
	#closed = false;

	constructor() {
		this.#sweeper.unref();
	}

	/** Answers one request, as pi-ai's providers do. */
	stream(request: Request): AssistantMessageEventStream {
		const stream = createAssistantMessageEventStream();
		const answer = new Answer(stream, request.message);
		this.#answer(request, answer).catch((error: unknown) => {
			if (request.signal?.aborted === true) answer.fail("aborted", "Stopped.");
			else answer.fail("error", error instanceof Error ? error.message : String(error));
		});
		return stream;
	}

	async close(): Promise<void> {
		this.#closed = true;
		clearInterval(this.#sweeper);
		await Promise.all([...this.#runs].map((run) => run.stop(true)));
		this.#runs.clear();
		this.#tools.close();
	}

	async #answer(request: Request, answer: Answer): Promise<void> {
		if (this.#closed) return answer.fail("error", LET_GO);
		const { plan, model, effort, signal } = request;
		const chat = readChat(request.messages);
		const settings: Settings = { instructions: chat.prints[0]!, model, effort };
		let run = this.#going(plan, chat, settings);
		let resumed = false;
		if (run === undefined) ({ run, resumed } = await this.#start(await commandOf(plan), plan, chat, settings, true));
		else await this.#goOn(run, chat);
		let nudged = false;
		try {
			for (;;) {
				const told = await run.next(signal, answer.calls > 0 ? run.settles : 0);
				if (signal?.aborted === true) {
					await this.#drop(run);
					return answer.fail("aborted", "Stopped.");
				}
				if (told === undefined) {
					if (answer.calls > 0) return await this.#pause(run, chat, answer, "toolUse");
					continue;
				}
				// Resumed without the bot's tools, a session is of no use.
				if (resumed && !run.hasTools && chat.tools.length > 0 && told.kind !== "done") {
					await this.#drop(run);
					({ run, resumed } = await this.#start(await commandOf(plan), plan, chat, settings, false));
					continue;
				}
				switch (told.kind) {
					case "text":
					case "thinking":
						answer.write(told.kind, told.delta);
						break;
					case "gap":
						answer.closeBlock();
						break;
					case "call":
						run.asked.add(told.id);
						answer.call(told.id, told.name, told.args);
						break;
					case "answer":
						answer.used(told.tokens);
						// Without a call Pi can run, the CLI goes on by itself.
						if (told.calls && answer.calls > 0) return await this.#pause(run, chat, answer, "toolUse");
						break;
					case "done": {
						if (this.#closed) return answer.fail("error", LET_GO);
						if (told.problem === "") {
							// It reached for a file it may not open and gave up without a word.
							if (told.refused && answer.empty && !nudged) {
								nudged = true;
								await run.say([note(REFUSED)], run.seen);
								break;
							}
							return await this.#pause(run, chat, answer, "stop");
						}
						await this.#drop(run);
						// Its own session is gone (cleaned up, or signed in as someone else): it is told the chat.
						if (resumed && answer.empty && !SIGNED_OUT.test(told.problem) && !LIMIT.test(told.problem)) {
							({ run, resumed } = await this.#start(await commandOf(plan), plan, chat, settings, false));
							break;
						}
						return answer.fail("error", problemWords(plan, told.problem, "stopped"));
					}
					case "session":
					case "settled":
						break;
				}
			}
		} catch (error) {
			run.busy = false;
			throw error;
		}
	}

	/** Ends Pi's answer, the CLI kept where it is. */
	async #pause(run: Run, chat: Chat, answer: Answer, why: "stop" | "toolUse"): Promise<void> {
		const message = answer.end(why);
		// Pi asks again as soon as it has the answer: the print is there first.
		await run.see(printAfter(chat.prints.at(-1)!, message));
		// A request without tools is a one-off of Pi's (a title, a summary).
		const once = why === "stop" && chat.tools.length === 0;
		run.usedAt = Date.now();
		// Free before Pi has the answer, or its next request finds the process busy and starts another.
		run.busy = once;
		answer.deliver(message, why);
		if (once) {
			await this.#drop(run);
			await run.forget();
		}
	}

	/** The process this chat can go on with, if one is there. */
	#going(plan: PlanId, chat: Chat, settings: Settings): Run | undefined {
		const tools = toolsOf(chat.tools);
		for (const run of this.#runs) {
			if (run.plan !== plan || run.busy || run.gone) continue;
			const at = chat.prints.lastIndexOf(run.seen);
			if (at < 1 || JSON.stringify(run.settings) !== JSON.stringify(settings)) continue;
			const tail = chat.messages.slice(at);
			if (run.asked.size === 0) {
				if (!run.rests || run.tools !== tools) continue;
			} else {
				// It waits for tools: it needs every result, and to hear anything beside them.
				const results = new Set(
					tail.filter(({ role }) => role === "toolResult").map((m) => (m as Result).toolCallId),
				);
				if (![...run.asked].every((id) => results.has(id))) continue;
				if (tail.some(({ role }) => role === "assistant")) continue;
				if (!run.steers && tail.some(({ role }) => role !== "toolResult")) continue;
			}
			run.busy = true;
			return run;
		}
		return undefined;
	}

	async #goOn(run: Run, chat: Chat): Promise<void> {
		const tail = chat.messages.slice(chat.prints.lastIndexOf(run.seen));
		const print = chat.prints.at(-1)!;
		if (run.asked.size === 0) return run.say(tail, print);
		const results = tail.filter((message): message is Result => message.role === "toolResult");
		const beside = tail.filter(({ role }) => role !== "toolResult");
		// Said first, it is heard with the results.
		if (beside.length > 0) {
			await run.say(beside, print);
			await wait(HEARD_WITHIN);
		} else await run.see(print);
		for (const result of results) run.answer(result);
	}

	/** A new process, on the CLI's kept session of this chat when it `mayResume` one. */
	async #start(command: string, plan: PlanId, chat: Chat, settings: Settings, mayResume: boolean) {
		// Any other process in this chat is behind it, or has other settings: two never go on with one session.
		for (const run of [...this.#runs])
			if (run.plan === plan && !run.busy && chat.prints.lastIndexOf(run.seen) > 0) await this.#drop(run);
		const cli = CLIS[plan]();
		const tools = toolsOf(chat.tools);
		let kept: Kept | undefined;
		let at = chat.messages.length;
		for (; mayResume && at > 0; at--) {
			kept = await take(plan, chat.prints[at]!);
			if (kept !== undefined) break;
		}
		if (cli.keepsTools && kept?.tools !== tools) kept = undefined;
		const from = kept === undefined ? 0 : at;
		const folder = kept?.folder ?? join(root(), "chats", randomUUID());
		const run = new Run(cli, folder, settings, tools);
		run.busy = true;
		this.#runs.add(run);
		await run.start(command, this.#tools, chat, kept?.session ?? "");
		await run.say(chat.messages.slice(from), chat.prints.at(-1)!, kept !== undefined);
		return { run, resumed: kept !== undefined };
	}

	async #drop(run: Run): Promise<void> {
		this.#runs.delete(run);
		await run.stop();
	}

	#sweep(): void {
		const idle = [...this.#runs]
			.filter((run) => !run.busy && run.asked.size === 0)
			.sort((a, b) => b.usedAt - a.usedAt);
		for (const [at, run] of idle.entries())
			if (run.gone || at >= MOST_IDLE || Date.now() - run.usedAt > IDLE) void this.#drop(run);
	}
}

/** Pi asks again by itself after a lost connection (pi-ai's `isRetryableAssistantError`), then of the new code. */
const LET_GO = "Connection lost: Blocklings was updated in the middle of this answer.";
const REFUSED =
	"That file can’t be opened from here: read_file only opens pictures of this chat. Go on without it, or use your other tools.";
const note = (text: string): Message => ({
	role: "system",
	content: text,
	timestamp: Date.now(),
});

const SIGNED_OUT = /not logged in|\/login|sign(ed)? in|authentication|oauth|credentials/i;
const LIMIT = /limit|quota|exhausted/i;

async function commandOf(plan: PlanId): Promise<string> {
	const command = await findCli(plan);
	if (command === undefined) throw new Error(problemWords(plan, "", "missing"));
	return command;
}

/** What went wrong, with what to do about it. */
function problemWords(plan: PlanId, problem: string, how: "missing" | "stopped"): string {
	const { maker, program } = PROGRAMS[plan];
	if (how === "missing") return `${program} isn’t installed on this machine. Connect ${maker} again under Connectors.`;
	if (LIMIT.test(problem)) return problem;
	if (SIGNED_OUT.test(problem)) return `${maker} is signed out. Connect it again under Connectors.`;
	return `${program}: ${problem}`;
}

/** Pi's answer as it is written, one event for each piece. */
class Answer {
	readonly #stream: AssistantMessageEventStream;
	#message: AssistantMessage;
	#open: "text" | "thinking" | undefined;
	calls = 0;

	constructor(stream: AssistantMessageEventStream, message: AssistantMessage) {
		this.#stream = stream;
		this.#message = message;
		stream.push({ type: "start", partial: message });
	}

	get empty(): boolean {
		return this.#message.content.length === 0;
	}

	write(kind: "text" | "thinking", delta: string): void {
		if (delta === "") return;
		if (this.#open !== kind) {
			this.closeBlock();
			this.#open = kind;
			this.#add(kind === "text" ? { type: "text", text: "" } : { type: "thinking", thinking: "" });
			this.#stream.push({ type: `${kind}_start`, contentIndex: this.#at, partial: this.#message });
		}
		const block = this.#message.content.at(-1)!;
		const next =
			block.type === "text"
				? { ...block, text: block.text + delta }
				: block.type === "thinking"
					? { ...block, thinking: block.thinking + delta }
					: block;
		this.#message = { ...this.#message, content: [...this.#message.content.slice(0, -1), next] };
		this.#stream.push({ type: `${kind}_delta`, contentIndex: this.#at, delta, partial: this.#message });
	}

	closeBlock(): void {
		const kind = this.#open;
		const block = this.#message.content.at(-1);
		this.#open = undefined;
		if (kind === undefined || block === undefined || block.type === "toolCall") return;
		const content = block.type === "text" ? block.text : block.thinking;
		this.#stream.push({ type: `${kind}_end`, contentIndex: this.#at, content, partial: this.#message });
	}

	call(id: string, name: string, args: Readonly<Record<string, unknown>>): void {
		this.closeBlock();
		this.calls++;
		// Parsed from the CLI's JSON, so it is JSON.
		const toolCall = { type: "toolCall" as const, id, name, arguments: args as never };
		this.#add(toolCall);
		this.#stream.push({ type: "toolcall_start", contentIndex: this.#at, partial: this.#message });
		this.#stream.push({ type: "toolcall_end", contentIndex: this.#at, toolCall, partial: this.#message });
	}

	/** Tokens of the latest answer: how full the chat is. A plan has no price per token. */
	used(tokens: Tokens | undefined): void {
		if (tokens === undefined) return;
		const { input, output, cacheRead, cacheWrite, reasoning } = tokens;
		const usage = {
			...this.#message.usage,
			input,
			output,
			cacheRead,
			cacheWrite,
			reasoning,
			totalTokens: input + output + cacheRead + cacheWrite,
		};
		this.#message = { ...this.#message, usage };
	}

	/** The finished message, not told yet. */
	end(stopReason: "stop" | "toolUse"): AssistantMessage {
		this.closeBlock();
		this.#message = { ...this.#message, stopReason };
		return this.#message;
	}

	deliver(message: AssistantMessage, reason: "stop" | "toolUse"): void {
		this.#stream.push({ type: "done", reason, message });
		this.#stream.end(message);
	}

	fail(reason: "aborted" | "error", errorMessage: string): void {
		this.closeBlock();
		const error = { ...this.#message, stopReason: reason, errorMessage };
		this.#stream.push({ type: "error", reason, error });
		this.#stream.end(error);
	}

	get #at(): number {
		return this.#message.content.length - 1;
	}
	#add(block: AssistantMessage["content"][number]): void {
		this.#message = { ...this.#message, content: [...this.#message.content, block] };
	}
}
