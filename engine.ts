// The engine the bots' computers run on (smolvm, Apache-2.0): which systems have one, fetching it once with its
// checksum, and running its commands. Everything it keeps lives in one folder of the person's own data folder.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, createWriteStream } from "node:fs";
import { access, chmod, mkdir, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const VERSION = "1.45.16";
const RELEASE = `https://github.com/smol-machines/smolvm/releases/download/v${VERSION}`;

type Build = { readonly name: string; readonly sha256: string };

const BUILDS: Readonly<Record<string, Build>> = {
	"linux-x64": { name: "linux-x86_64", sha256: "1dbb9ecbd607e0977f8c5aca0bc03d09cded209d51161c9675c5346f8d10bc90" },
	"linux-arm64": { name: "linux-arm64", sha256: "1af6f841fb93e02903a45e9f2666453a42b8105afb96a4ffdb428beeafa454f3" },
	"darwin-arm64": { name: "darwin-arm64", sha256: "2f14cf4e3e059a8c5e3b8a970e7e21389070fa2398109853caebe9a5ce28da7f" },
};

/** Whether this machine can run bots' computers; `why`: what is missing, in words. */
export async function supportHere(): Promise<{ readonly ok: boolean; readonly why: string }> {
	const no = (why: string) => ({ ok: false, why: `${why} Your bots work without one.` });
	if (BUILDS[`${process.platform}-${process.arch}`] === undefined)
		return no("Bot computers run on Linux and on Macs with Apple silicon for now.");
	if (process.platform === "linux") {
		const kvm = await access("/dev/kvm", constants.R_OK | constants.W_OK).then(
			() => true,
			() => false,
		);
		if (!kvm)
			return no(
				"Bot computers need hardware virtualization (/dev/kvm). Turn it on in the BIOS and add yourself to the kvm group.",
			);
	}
	return { ok: true, why: "" };
}

/** Where the engine, the computers' disks and their screens' sockets are. */
export function dataFolder(): string {
	const { BLOCKLINGS_DATA, XDG_DATA_HOME } = process.env;
	if (BLOCKLINGS_DATA !== undefined && BLOCKLINGS_DATA !== "") return BLOCKLINGS_DATA;
	if (process.platform === "darwin") return join(homedir(), "Library/Application Support/Blocklings");
	return join(XDG_DATA_HOME ?? join(homedir(), ".local/share"), "blocklings");
}

const engineFolder = () => join(dataFolder(), "engine", VERSION);
export const enginePath = () => join(engineFolder(), "smolvm");
export const stateFolder = () => join(dataFolder(), "machines");

const isFile = (path: string) =>
	access(path).then(
		() => true,
		() => false,
	);

/** Fetches the engine unless it is there: checked against its checksum, and in place whole or not at all. */
export async function installEngine(): Promise<void> {
	await mkdir(stateFolder(), { recursive: true, mode: 0o700 });
	if (await isFile(enginePath())) return;
	const build = BUILDS[`${process.platform}-${process.arch}`];
	if (build === undefined) throw new Error("No engine for this system.");
	const parent = join(dataFolder(), "engine");
	await mkdir(parent, { recursive: true, mode: 0o700 });
	const work = await mkdtemp(join(parent, "fetch-"));
	try {
		const archive = join(work, "engine.tar.gz");
		const answer = await fetch(`${RELEASE}/smolvm-${VERSION}-${build.name}.tar.gz`, {
			signal: AbortSignal.timeout(600_000),
		});
		if (!answer.ok || answer.body === null)
			throw new Error(`GitHub answered ${answer.status} for the computer engine.`);
		const hash = createHash("sha256");
		await pipeline(
			Readable.fromWeb(answer.body as never),
			async function* (source) {
				for await (const chunk of source) {
					hash.update(chunk as Buffer);
					yield chunk;
				}
			},
			createWriteStream(archive),
		);
		if (hash.digest("hex") !== build.sha256)
			throw new Error("The computer engine's download doesn't match its checksum.");
		const out = join(work, "out");
		await mkdir(out);
		const unpacked = await run("tar", ["-xzf", archive, "-C", out], {});
		if (unpacked.code !== 0) throw new Error(`The computer engine can't be unpacked: ${unpacked.error}`);
		const [folder] = await readdir(out);
		if (folder === undefined) throw new Error("The computer engine's archive is empty.");
		await chmod(join(out, folder, "smolvm"), 0o755);
		await rename(join(out, folder), engineFolder()).catch(async (error: unknown) => {
			// Another Pi of this person put it there meanwhile.
			if (!(await isFile(enginePath()))) throw error;
		});
	} finally {
		await rm(work, { recursive: true, force: true });
	}
}

export type Ran = { readonly code: number; readonly output: Buffer; readonly error: string };

export type RunOptions = {
	readonly input?: string;
	readonly timeoutMs?: number;
	/** More of its environment. */
	readonly env?: Readonly<Record<string, string>>;
};

/** Runs a program to its end; never throws for its failure, only when it can't start. */
export function run(
	command: string,
	args: readonly string[],
	{ input, timeoutMs = 60_000, env = {} }: RunOptions,
): Promise<Ran> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, {
			stdio: ["pipe", "pipe", "pipe"],
			env: { ...process.env, ...env },
			timeout: timeoutMs,
			killSignal: "SIGKILL",
		});
		const output: Buffer[] = [];
		let error = "";
		child.stdout.on("data", (chunk: Buffer) => output.push(chunk));
		child.stderr.on("data", (chunk: Buffer) => {
			error = (error + chunk.toString()).slice(-4000);
		});
		child.on("error", reject);
		child.on("close", (code) => resolve({ code: code ?? 1, output: Buffer.concat(output), error: error.trim() }));
		// A program that ends before reading its input isn't an error of its own.
		child.stdin.on("error", () => undefined);
		child.stdin.end(input ?? "");
	});
}

/** One of the engine's `machine` commands on this plugin's own machines. */
export function engine(args: readonly string[], options: RunOptions = {}): Promise<Ran> {
	const [verb, ...rest] = args;
	return run(enginePath(), ["machine", verb!, "--state-dir", stateFolder(), ...rest], options);
}

/** `engine`, a failure thrown with the engine's own words. */
export async function engineOrThrow(args: readonly string[], options: RunOptions = {}): Promise<Buffer> {
	const { code, output, error } = await engine(args, options);
	if (code === 0) return output;
	throw new Error(error.replace(/^Error: /, "") || `the engine's ${args[0]} ended with ${code}`);
}

/** The command that starts a program inside machine `name` as the bot, its input and output kept as they are. */
export function insideCommand(name: string, program: readonly string[]): string[] {
	return [
		enginePath(),
		"machine",
		"exec",
		"--state-dir",
		stateFolder(),
		"--name",
		name,
		"-i",
		"-u",
		"bot",
		"--",
		...program,
	];
}
