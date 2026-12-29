// Stand-ins for the two programs, speaking what the real ones were seen to speak: sign-in, their models, and a chat
// whose model does as the message says: `use <tool> <json>` calls tools (one a line), `count` talks until stopped,
// `limit` hits the plan's limit, `what do you know?` has it say all it heard, `your calls?` has it say what its session holds of its calls, anything else is answered with its last line and how it came to know the chat.
//
//   node stand-in-cli.ts <claude|agy> …the program's own arguments

import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const [program, ...args] = process.argv.slice(2);
const isClaude = program === "claude";
const state = process.env.STAND_IN!;
const signedIn = join(state, `${program}-signed-in`);
const after = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1]! : "");
const print = (value: object) => process.stdout.write(`${JSON.stringify(value)}\n`);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const has = existsSync(signedIn);

if (args[0] === "auth" && args[1] === "status") {
	console.log(JSON.stringify({ loggedIn: has, subscriptionType: has ? readFileSync(signedIn, "utf8") : undefined }));
	process.exit(has ? 0 : 1);
}
if (args[0] === "login" && args[1] === "--status") process.exit(has ? 0 : 1);
if (args[0] === "models") {
	console.log("Fetching available models...");
	for (const effort of ["high", "low"]) console.log(`gemini-9-test-${effort}\tGemini Test (${effort})`);
	console.log("claude-opus-5-5-low\tClaude Opus 5.5 (Low)");
	process.exit(0);
}
if (args[0] === "auth" || args[0] === "login") {
	const way = args.includes("--console") ? "" : "pro";
	console.log(`If the browser didn't open, visit:\nhttps://sign-in.test/${program}?way=${way}\n`);
	for await (const line of createInterface({ input: process.stdin })) {
		if (line === "good#code") {
			writeFileSync(signedIn, way);
			process.exit(0);
		}
		process.stdout.write("Paste code here if prompted > That doesn't look like the full code. Try again.\n");
	}
	process.exit(1);
}

// A chat.
if (!has && !args.includes("--strict-mcp-config")) fail("not signed in");
type Way = { url: string; headers: Record<string, string>; command: string; args: string[] };
type Session = { heard: string[]; way: Way | undefined; calls: string[] };
const wayNow = (): Way | undefined => {
	if (isClaude) {
		const config = after("--mcp-config");
		return config === "" ? undefined : JSON.parse(readFileSync(config, "utf8")).mcpServers.pi;
	}
	const agent = readFileSync(join(process.cwd(), ".agents/agents/blockling.md"), "utf8");
	return JSON.parse(/^mcpServers: \[(.+)\]$/m.exec(agent)![1]!);
};
const resumed = after(isClaude ? "--resume" : "--conversation");
const id = resumed || randomUUID();
const file = join(state, `${id}.session`);
if (resumed !== "" && !existsSync(file)) fail(`No conversation found with session ID: ${resumed}`);
const kept: Session | undefined = resumed === "" ? undefined : JSON.parse(readFileSync(file, "utf8"));
const heard = kept?.heard ?? [];
const outcomes = kept?.calls ?? [];
// Whole or not at all: it may be stopped while it writes.
const keep = () => {
	writeFileSync(`${file}.new`, JSON.stringify({ heard, way, calls: outcomes } satisfies Session));
	renameSync(`${file}.new`, file);
};
// Stopped by a person, as it takes SIGINT, with a call open: that one was refused.
let open = 0;
let busy = false;
process.on("SIGINT", () => {
	if (open > 0) {
		outcomes.push(...Array<string>(open).fill("refused"));
		keep();
	}
	// Claude Code was seen to end what it was at with an error of its own, before it goes.
	if (isClaude && busy)
		print({ type: "result", subtype: "error_during_execution", is_error: true, errors: ["[ede_diagnostic]"] });
	process.exit(130);
});
// Antigravity keeps the agent a session began with, its servers too.
const way = isClaude ? wayNow() : (kept?.way ?? wayNow());
const how = resumed === "" ? "new" : "resumed";

function fail(problem: string): never {
	if (isClaude) print({ type: "result", subtype: "error_during_execution", is_error: true, errors: [problem] });
	else print({ event: "result", result: { status: "ERROR", error: problem } });
	process.exit(1);
}

const asked = new Map<number, (answer: { result?: unknown; error?: unknown }) => void>();
let door: ChildProcess | undefined;
async function rpc(method: string, params: object): Promise<unknown> {
	const n = asked.size + 1;
	const body = JSON.stringify({ jsonrpc: "2.0", id: n, method, params });
	const answered = new Promise<{ result?: unknown; error?: unknown }>((resolve) => asked.set(n, resolve));
	if (isClaude) {
		const headers = { ...way!.headers, "content-type": "application/json" };
		const response = await fetch(way!.url, { method: "POST", headers, body });
		asked.get(n)!((await response.json()) as object);
	} else {
		if (door === undefined) {
			door = spawn(way!.command, way!.args, { stdio: ["pipe", "pipe", "inherit"] });
			createInterface({ input: door.stdout! }).on("line", (line) =>
				asked.get(JSON.parse(line).id)?.(JSON.parse(line)),
			);
		}
		door.stdin!.write(`${body}\n`);
	}
	return (await answered).result;
}

async function call(name: string, input: object, toolUseId: string): Promise<string> {
	const _meta = isClaude ? { "claudecode/toolUseId": toolUseId } : {};
	open++;
	const { content } = (await rpc("tools/call", { name, arguments: input, _meta })) as { content: { text?: string }[] };
	const told = content.map(({ text }) => text ?? "a picture").join(" ");
	open--;
	outcomes.push(told);
	keep();
	return told;
}

const event = (inner: object) => print({ type: "stream_event", event: inner });
function answer(text: string): void {
	if (isClaude) {
		event({ type: "content_block_start", content_block: { type: "text" } });
		event({ type: "content_block_delta", delta: { type: "text_delta", text } });
		event({ type: "content_block_stop" });
	} else
		print({ event: "step_update", step_update: { step_type: "agent_response", state: "ACTIVE", text_delta: text } });
}
function ends(reason: string): void {
	const usage = { input_tokens: 10, output_tokens: 5 };
	if (isClaude) event({ type: "message_delta", delta: { stop_reason: reason }, usage });
	else print({ event: "step_update", step_update: { step_type: "agent_response", state: "DONE", usage } });
}

const beside: string[] = [];
const turns: string[] = [];
async function turn(text: string): Promise<void> {
	heard.push(text);
	const calls = [...text.matchAll(/^use (\S+) (\{.*\})$/gm)].map(([, name, input]) => ({
		id: `toolu_${randomUUID()}`,
		name: name!,
		input: JSON.parse(input!),
	}));
	if (text.endsWith("limit")) fail("You've hit your session limit, resets 3pm");
	for (let n = 1; text.endsWith("count") && n < 1000; n++) {
		answer(`${n} `);
		await wait(20);
	}
	if (text.endsWith("your calls?")) answer(outcomes.join(", "));
	else if (text.endsWith("what do you know?")) answer(`${how}: ${heard.join("\n---\n")}`);
	else if (calls.length === 0) {
		answer(`${how} ${process.pid}: ${text.split("\n").at(-1)} (${heard.length} heard)`);
	} else if (isClaude) {
		for (const one of calls) {
			const block = { type: "tool_use", id: one.id, name: `mcp__pi__${one.name}` };
			event({ type: "content_block_start", content_block: block });
			const partial_json = JSON.stringify(one.input);
			event({ type: "content_block_delta", delta: { type: "input_json_delta", partial_json } });
			event({ type: "content_block_stop" });
		}
		ends("tool_use");
		const results = await Promise.all(calls.map((one) => call(one.name, one.input, one.id)));
		const content = calls.map((one) => ({ type: "tool_result", tool_use_id: one.id }));
		print({ type: "user", message: { content } });
		answer([`told: ${results.join(" and ")}`, ...beside.splice(0).map((words) => `also: ${words}`)].join(", "));
	} else {
		const results: string[] = [];
		for (const one of calls) results.push(await call(one.name, one.input, one.id));
		answer(`told: ${results.join(" and ")}`);
	}
	keep();
	ends("end_turn");
	if (isClaude) print({ type: "result", subtype: "success", is_error: false, result: "" });
	else print({ event: "result", result: { status: "SUCCESS" } });
}

let begun = false;
for await (const line of createInterface({ input: process.stdin })) {
	const said = JSON.parse(line);
	if (said.type === "control_request") {
		const efforts = { supportedEffortLevels: ["low", "high"] };
		const opus = { value: "opus", resolvedModel: "claude-opus-9", displayName: "Opus 9", ...efforts };
		const models = [{ ...opus, value: "default", displayName: "Default" }, opus];
		print({ type: "control_response", response: { response: { models } } });
		continue;
	}
	if (!begun) {
		begun = true;
		if (!has) fail("Not logged in · Please run /login");
		const lost = resumed !== "" && existsSync(join(state, "loses-tools"));
		if (way !== undefined && !lost) await rpc("tools/list", {});
		print(isClaude ? { type: "system", subtype: "init", session_id: id } : { event: "init", conversation_id: id });
	}
	const content = said.message.content;
	const text = typeof content === "string" ? content : content.at(-1).text;
	if (busy && isClaude) {
		beside.push(text);
		continue;
	}
	turns.push(text);
	if (busy) continue;
	busy = true;
	void (async () => {
		for (let next = turns.shift(); next !== undefined; next = turns.shift()) await turn(next);
		busy = false;
	})();
}
process.exit(0);
