// The two command-line agents a bot can think with on a person's own plan, as programs on this machine: Claude Code and
// the Antigravity CLI, each as its maker publishes it. Where they are, and the environment they run in.

import { access, constants } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import type { PlanId } from "./model.ts";

/** Each plan's maker, as people know it, and the program its models run in. */
export const PROGRAMS: Readonly<Record<PlanId, { readonly maker: string; readonly program: string }>> = {
	claude: { maker: "Claude", program: "Claude Code" },
	antigravity: { maker: "Google", program: "Antigravity" },
};
const COMMANDS: Readonly<Record<PlanId, string>> = { claude: "claude", antigravity: "agy" };

const HOME_BIN = join(homedir(), ".local", "bin");
const pathNow = () => [...(process.env.PATH ?? "").split(delimiter), HOME_BIN, "/opt/homebrew/bin", "/usr/local/bin"];

/** Where a plan's CLI is on this machine; `undefined`: not installed. */
export function findCli(id: PlanId): Promise<string | undefined> {
	return findProgram(COMMANDS[id]);
}

/** Where a program is on this machine, by its name; `undefined`: in none of `folders`. */
export async function findProgram(name: string, folders = pathNow()): Promise<string | undefined> {
	for (const folder of folders) {
		if (folder === "") continue;
		const path = join(folder, name);
		const runs = await access(path, constants.X_OK).then(
			() => true,
			() => false,
		);
		if (runs) return path;
	}
	return undefined;
}

/** A Claude Code session this Pi may have been started from is not the bot's. */
const NOT_OURS = [
	"CLAUDECODE",
	"CLAUDE_CODE_CHILD_SESSION",
	"CLAUDE_CODE_ENTRYPOINT",
	"CLAUDE_CODE_SESSION_ID",
	"CLAUDE_CODE_SSE_PORT",
];
const A_DAY = "86400000";

/** The environment a CLI runs in: this server's, with what a bot's session needs of it. */
export function cliEnv(): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = { ...process.env, PATH: pathNow().join(delimiter) };
	for (const name of NOT_OURS) delete env[name];
	return {
		...env,
		// Every tool is there from the first request, and a call may wait a day for a person's OK.
		ENABLE_TOOL_SEARCH: "false",
		MCP_CONNECTION_NONBLOCKING: "0",
		MCP_TOOL_TIMEOUT: A_DAY,
		CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: "0",
		MAX_MCP_OUTPUT_TOKENS: "200000",
		// The bot condenses its chat itself, saving what matters first.
		DISABLE_AUTO_COMPACT: "1",
	};
}
