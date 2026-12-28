// The two command-line agents a bot can think with on a person's own plan: Claude Code and the Antigravity CLI, each as
// its maker publishes it and signed in by its maker's own flow. What is particular to one is here: how it is started,
// what is said to it and what it says back. No token of theirs is read or kept.
//
// Each gets the bot's own tools (`plan-tools.ts`) and none of its own that reach this machine, and nothing of the
// person's setup of it: no settings, hooks, memory files or other servers.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Tool } from "@earendil-works/pi-roam/v1/worker";
import type { PlanId } from "./model.ts";
import type { Words } from "./plan-chat.ts";
import { DOOR, TOOL_SERVER } from "./plan-tools.ts";

export type Tokens = {
	readonly input: number;
	readonly output: number;
	readonly cacheRead: number;
	readonly cacheWrite: number;
	readonly reasoning: number;
};

/** What a CLI says, in one vocabulary. */
export type Told =
	/** Its name for the session, to resume it by. */
	| { readonly kind: "session"; readonly id: string }
	| { readonly kind: "text" | "thinking"; readonly delta: string }
	/** A block of text or thinking ended. */
	| { readonly kind: "gap" }
	| {
			readonly kind: "call";
			readonly id: string;
			readonly name: string;
			readonly args: Readonly<Record<string, unknown>>;
	  }
	/** The model's one answer ended; `calls`: with calls in it. */
	| { readonly kind: "answer"; readonly calls: boolean; readonly tokens: Tokens | undefined }
	/** The CLI answered a call itself (it refused it, say). */
	| { readonly kind: "settled"; readonly id: string }
	/** It is done and waits for the next message; `problem`: what went wrong; `refused`: a tool of its own was. */
	| { readonly kind: "done"; readonly problem: string; readonly refused: boolean };

export type Start = {
	/** The session's own folder, where the CLI runs. */
	readonly folder: string;
	readonly system: string;
	readonly tools: readonly Tool[];
	readonly model: string;
	/** How hard it thinks, by the CLI's own word; `""`: as it does by itself. */
	readonly effort: string;
	readonly server: { readonly url: string; readonly key: string };
	/** The session to go on with; `""`: a new one. */
	readonly resume: string;
	/** One question of Pi's own (a title, a summary): its session isn't kept. */
	readonly once: boolean;
};

export type Cli = {
	readonly id: PlanId;
	/** Whether a message sent while it works is heard at once, so a person can steer it. */
	readonly steers: boolean;
	/** Whether a session keeps the tools it began with: with others, it isn't gone on with. */
	readonly keepsTools: boolean;
	/** Ms after a call within which others of the same answer come; `0`: it says itself when an answer ended. */
	readonly settles: number;
	/** Writes what it needs into the folder; its arguments. */
	readonly start: (start: Start) => Promise<readonly string[]>;
	readonly say: (words: Words, folder: string) => Promise<string>;
	readonly hear: (line: string) => readonly Told[];
};

type Json = Readonly<Record<string, unknown>>;
const sub = (value: unknown): Json => (typeof value === "object" && value !== null ? (value as Json) : {});
const num = (value: unknown) => (typeof value === "number" ? value : 0);
const word = (value: unknown) => (typeof value === "string" ? value : "");

/** Told after the bot's own instructions, so it needn't search for it when asked. */
const about = (program: string) =>
	`\n\nYou think through ${program}, signed in with the person's own plan. Its own shell and file tools are off; yours ` +
	"come from Pi Roam.";

const CLAUDE_PREFIX = `mcp__${TOOL_SERVER}__`;

/** Claude Code, over its documented print mode. */
function claude(): Cli {
	/** The tool call being written: its arguments come in pieces. */
	let call: { readonly id: string; readonly name: string; json: string } | undefined;
	let tokens: Tokens | undefined;
	return {
		id: "claude",
		steers: true,
		keepsTools: false,
		settles: 0,
		start: async ({ folder, system, model, effort, server, resume, once, tools }) => {
			const [prompt, config] = [join(folder, "instructions.md"), join(folder, "tools.json")];
			const headers = { Authorization: `Bearer ${server.key}` };
			const told = tools.length === 0 ? system : system + about("Claude Code");
			await writeFile(prompt, told === "" ? "You are a helpful assistant." : told, { mode: 0o600 });
			// In a file, not an argument: every program on this machine can read those.
			await writeFile(
				config,
				JSON.stringify({ mcpServers: { [TOOL_SERVER]: { type: "http", url: server.url, headers } } }),
				{ mode: 0o600 },
			);
			return [
				"--print",
				...["--input-format", "stream-json", "--output-format", "stream-json"],
				...["--verbose", "--include-partial-messages"],
				...["--model", model, ...(effort === "" ? [] : ["--effort", effort])],
				...["--system-prompt-file", prompt],
				...["--tools", "", "--strict-mcp-config", "--mcp-config", config],
				...["--setting-sources", "", "--disable-slash-commands", "--no-chrome"],
				...["--permission-mode", "dontAsk", "--allowedTools", `mcp__${TOOL_SERVER}`],
				...(once ? ["--no-session-persistence"] : resume === "" ? [] : ["--resume", resume]),
			];
		},
		say: async ({ text, pictures }) => {
			const images = pictures.map(({ data, mimeType }) => ({
				type: "image",
				source: { type: "base64", media_type: mimeType, data },
			}));
			const content = [...images, { type: "text", text }];
			return JSON.stringify({ type: "user", message: { role: "user", content } });
		},
		hear: (line) => {
			const told = sub(JSON.parse(line));
			// What a helper of the CLI's own says is not this bot's answer. It is given none.
			if (typeof told.parent_tool_use_id === "string") return [];
			switch (told.type) {
				case "system":
					return told.subtype === "init" ? [{ kind: "session", id: word(told.session_id) }] : [];
				case "user": {
					const { content } = sub(told.message);
					const blocks = Array.isArray(content) ? content.map(sub) : [];
					return blocks
						.filter(({ type }) => type === "tool_result")
						.map(({ tool_use_id }) => ({ kind: "settled", id: word(tool_use_id) }));
				}
				case "result": {
					const failed = told.is_error === true || told.subtype !== "success";
					const words =
						word(told.result) || (Array.isArray(told.errors) ? told.errors.map(String).join("\n") : "");
					return [{ kind: "done", problem: failed ? words || "Claude Code stopped." : "", refused: false }];
				}
				case "stream_event":
					break;
				default:
					return [];
			}
			const event = sub(told.event);
			switch (event.type) {
				case "content_block_start": {
					const block = sub(event.content_block);
					call = block.type === "tool_use" ? { id: word(block.id), name: word(block.name), json: "" } : undefined;
					return [];
				}
				case "content_block_delta": {
					const delta = sub(event.delta);
					if (delta.type === "text_delta") return [{ kind: "text", delta: word(delta.text) }];
					if (delta.type === "thinking_delta") return [{ kind: "thinking", delta: word(delta.thinking) }];
					if (delta.type === "input_json_delta" && call !== undefined) call.json += word(delta.partial_json);
					return [];
				}
				case "content_block_stop": {
					const ended = call;
					call = undefined;
					if (ended === undefined) return [{ kind: "gap" }];
					// A tool it made up: it hears so from the CLI itself.
					if (!ended.name.startsWith(CLAUDE_PREFIX)) return [];
					const name = ended.name.slice(CLAUDE_PREFIX.length);
					return [{ kind: "call", id: ended.id, name, args: parsed(ended.json) }];
				}
				case "message_delta": {
					const usage = sub(event.usage);
					tokens = {
						input: num(usage.input_tokens),
						output: num(usage.output_tokens),
						cacheRead: num(usage.cache_read_input_tokens),
						cacheWrite: num(usage.cache_creation_input_tokens),
						reasoning: num(sub(usage.output_tokens_details).thinking_tokens),
					};
					return [{ kind: "answer", calls: sub(event.delta).stop_reason === "tool_use", tokens }];
				}
				default:
					return [];
			}
		},
	};
}

function parsed(json: string): Json {
	try {
		return sub(JSON.parse(json === "" ? "{}" : json));
	} catch {
		return {};
	}
}

/** Its only tool of its own: a picture reaches it through it. It opens nothing outside the session's folder. */
const READ = "read_file";
const ABOUT_READ = `\n\n${READ} opens only pictures you are given a path of here. For anything else, a screen too, use your other tools.`;

/** The Antigravity CLI, over its documented headless mode, as a custom agent of the bot's. */
function antigravity(): Cli {
	return {
		id: "antigravity",
		steers: false,
		keepsTools: true,
		settles: 150,
		start: async ({ folder, system, tools, model, effort, server, resume }) => {
			const agents = join(folder, ".agents", "agents");
			await mkdir(agents, { recursive: true, mode: 0o700 });
			const door = join(folder, "door.mjs");
			await writeFile(door, DOOR, { mode: 0o600 });
			await writeFile(join(folder, "door.json"), JSON.stringify(server), { mode: 0o600 });
			const mcp = {
				name: TOOL_SERVER,
				command: process.execPath,
				args: [door],
				timeoutSeconds: -1,
				tools: Object.fromEntries(tools.map(({ name }) => [name, { eager: true }])),
			};
			const head = [
				"name: blockling",
				"description: A bot of Blocklings",
				"excludeDefaultComponents: true",
				"mainAgent: true",
				"subagent: false",
				`tools: [${READ}]`,
				// JSON is YAML too.
				`mcpServers: [${JSON.stringify(mcp)}]`,
			];
			const text = `---\n${head.join("\n")}\n---\n${system}${tools.length === 0 ? "" : about("the Antigravity CLI (agy)")}${ABOUT_READ}\n`;
			await writeFile(join(agents, "blockling.md"), text, { mode: 0o600 });
			const settings = {
				agentMode: "",
				toolPermission: "request-review",
				allowNonWorkspaceAccess: false,
				permissions: {
					allow: [`mcp(${TOOL_SERVER}/*)`],
					deny: ["command(*)", "write_file(*)", "read_url(*)", "execute_url(*)"],
				},
			};
			return [
				...["--input-format", "stream-json", "--output-format", "stream-json"],
				...["--agent", "blockling", "--model", effort === "" ? model : `${model}-${effort}`],
				...["--settings", JSON.stringify(settings), "--no-server", "--disable-slash-commands"],
				...(resume === "" ? [] : ["--conversation", resume]),
			];
		},
		say: async ({ text, pictures }, folder) => {
			const paths = await Promise.all(
				pictures.map(async ({ data, mimeType }, at) => {
					const ending = mimeType.split("/")[1]?.replace(/[^a-z0-9]/g, "") ?? "png";
					const path = join(folder, `picture-${Date.now()}-${at}.${ending}`);
					await writeFile(path, Buffer.from(data, "base64"), { mode: 0o600 });
					return path;
				}),
			);
			const shown = paths.map((path, at) => `[Picture ${at + 1}: open ${path} with ${READ}]`);
			return JSON.stringify({ event: "user", message: { content: [text, ...shown].join("\n\n") } });
		},
		hear: (line) => {
			const told = sub(JSON.parse(line));
			if (told.event === "init") return [{ kind: "session", id: word(told.conversation_id) }];
			if (told.event === "result") {
				const result = sub(told.result);
				const refused = Array.isArray(result.denied_actions) && result.denied_actions.length > 0;
				const problem =
					result.status === "SUCCESS" ? "" : word(result.error) || `Antigravity stopped (${result.status}).`;
				return [{ kind: "done", problem, refused }];
			}
			const step = sub(told.step_update);
			if (told.event !== "step_update" || step.step_type !== "agent_response") return [];
			const heard: Told[] = [];
			if (word(step.text_delta) !== "") heard.push({ kind: "text", delta: word(step.text_delta) });
			if (step.state === "DONE") {
				const usage = sub(step.usage);
				const tokens = {
					input: num(usage.input_tokens),
					output: num(usage.output_tokens),
					cacheRead: num(usage.cache_read_tokens),
					cacheWrite: 0,
					reasoning: num(usage.thinking_tokens),
				};
				heard.push({ kind: "gap" }, { kind: "answer", calls: false, tokens });
			}
			return heard;
		},
	};
}

/** What a run speaks through, made for it alone: Claude Code's holds a call half told. */
export const CLIS: Readonly<Record<PlanId, () => Cli>> = { claude, antigravity };
