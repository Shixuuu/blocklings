// What this machine is signed in to already, for the connectors that can use it (`imports.ts`): GitHub through its `gh`
// program, Hugging Face through its token, and an Agent Reach installed here. Server only. A token found is handed to
// `own-apps.ts`, which seals it: nothing here logs, throws or returns one anywhere else.

import { access, constants, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { run } from "./engine.ts";
import type { MachineAppId, MachineState } from "./model.ts";
import { findProgram } from "./plan-program.ts";

/** How an app stands here; `token`: its sign-in, `""` for one that is used where it is. */
export type Looked = { readonly state: MachineState; readonly token: string };

const SIGNED_OUT: Looked = { state: "signedOut", token: "" };
const MISSING: Looked = { state: "missing", token: "" };
const ASK_LASTS = 15_000;
const TOKEN = /^[\x21-\x7e]{8,8000}$/;

/** In place of the person's home folder and programs, for tests: they must never read real sign-ins. */
const standIn = () => process.env.BLOCKLINGS_MACHINE || undefined;
export const home = () => standIn() ?? homedir();
/** Where a program is on this machine. */
export const program = (name: string) => {
	const folder = standIn();
	return findProgram(name, folder === undefined ? undefined : [join(folder, ".local", "bin")]);
};
const isThere = (path: string) =>
	access(path, constants.R_OK).then(
		() => true,
		() => false,
	);

/** Looks how `app` stands on this machine. Throws, in words without a token, when that can't be told now. */
export function lookHere(app: MachineAppId): Promise<Looked> {
	switch (app) {
		case "github":
			return github();
		case "hugging-face":
			return huggingFace();
		case "agent-reach":
			return agentReach();
	}
}

/** `gh` says its token itself, wherever it keeps it: its own file or the system's keyring. */
async function github(): Promise<Looked> {
	const gh = await program("gh");
	if (gh === undefined) return MISSING;
	const { code, output, error } = await run(gh, ["auth", "token", "--hostname", "github.com"], {
		timeoutMs: ASK_LASTS,
	});
	const token = output.toString().trim();
	if (code === 0 && TOKEN.test(token)) return { state: "found", token };
	if (/no oauth token|not logged in/i.test(error)) return SIGNED_OUT;
	throw new Error("GitHub's gh program didn't say whether it is signed in.");
}

/** Where Hugging Face's programs look, in their order: the environment, then the token file. */
async function huggingFace(): Promise<Looked> {
	const { HF_TOKEN, HUGGING_FACE_HUB_TOKEN, HF_TOKEN_PATH, HF_HOME, XDG_CACHE_HOME } = process.env;
	const set = (HF_TOKEN || HUGGING_FACE_HUB_TOKEN || "").trim();
	if (TOKEN.test(set)) return { state: "found", token: set };
	const cache = HF_HOME || join(XDG_CACHE_HOME || join(home(), ".cache"), "huggingface");
	const files = [
		HF_TOKEN_PATH || join(cache, "token"),
		join(home(), ".config", "huggingface", "token"),
		join(home(), ".huggingface", "token"),
	];
	const hf = await program("hf");
	for (const file of files) {
		const kept = (await readFile(file, "utf8").catch(() => "")).trim();
		if (!TOKEN.test(kept)) continue;
		// A sign-in made in the browser runs out: `hf` renews it as it says it.
		const said = hf === undefined ? undefined : await run(hf, ["auth", "token"], { timeoutMs: ASK_LASTS });
		const fresh = said?.output.toString().trim().split("\n").at(-1)?.trim() ?? "";
		return { state: "found", token: said?.code === 0 && fresh.startsWith("hf_") && TOKEN.test(fresh) ? fresh : kept };
	}
	return hf === undefined ? MISSING : SIGNED_OUT;
}

/** Its sites' sign-ins are cookies, which can't be lent to a bot's computer unseen: it is used where it is. */
async function agentReach(): Promise<Looked> {
	if ((await program("agent-reach")) === undefined) return MISSING;
	return (await isThere(join(home(), ".agent-reach"))) ? { state: "found", token: "" } : SIGNED_OUT;
}
