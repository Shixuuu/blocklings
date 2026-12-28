// Tailscale's own programs: found on this computer, else fetched once from Tailscale with their checksum. Nothing here
// needs root or changes the system: what is fetched lies in Pi's cache folder.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { access, chmod, constants, mkdir, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const SOURCE = "https://pkgs.tailscale.com/stable/";
/** Tailscale's names of the systems Pi's Node runs on. */
const BUILDS: Readonly<Record<string, string>> = { x64: "amd64", arm64: "arm64", riscv64: "riscv64" };
/** Where the Mac app keeps its command. */
const MAC_APP = "/Applications/Tailscale.app/Contents/MacOS/Tailscale";
const VERSION = /^\d+\.\d+\.\d+$/;

export type Programs = { readonly cli: string; readonly daemon: string };

export type Ran = { readonly code: number; readonly output: string; readonly error: string };

export type RunOptions = {
	/** 0: as long as it takes. */
	readonly timeoutMs?: number;
	readonly signal?: AbortSignal;
	/** Hears all it has written so far, whenever it writes. */
	readonly listen?: (text: string) => void;
};

/** Runs a program to its end; its failure is an answer, only one that can't start or is aborted throws. */
export function run(
	command: string,
	args: readonly string[],
	{ timeoutMs = 20_000, signal, listen }: RunOptions = {},
): Promise<Ran> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, {
			stdio: ["ignore", "pipe", "pipe"],
			timeout: timeoutMs,
			killSignal: "SIGKILL",
			...(signal === undefined ? {} : { signal }),
		});
		let output = "";
		let error = "";
		child.stdout.on("data", (chunk: Buffer) => {
			output += chunk.toString();
			listen?.(output);
		});
		child.stderr.on("data", (chunk: Buffer) => {
			error = (error + chunk.toString()).slice(-4000);
			listen?.(error);
		});
		child.on("error", reject);
		child.on("close", (code) => resolve({ code: code ?? 1, output, error: error.trim() }));
	});
}

const canRun = (path: string): Promise<boolean> =>
	access(path, constants.X_OK).then(
		() => true,
		() => false,
	);

/** Program `name` on this computer's PATH. */
async function onPath(name: string): Promise<string | undefined> {
	const file = process.platform === "win32" ? `${name}.exe` : name;
	for (const folder of (process.env.PATH ?? "").split(delimiter))
		if (folder !== "" && (await canRun(join(folder, file)))) return join(folder, file);
	return undefined;
}

/** This computer's own `tailscale` command, if it has one. */
export async function ownCommand(): Promise<string | undefined> {
	return (await onPath("tailscale")) ?? ((await canRun(MAC_APP)) ? MAC_APP : undefined);
}

/** The newest release's archive for this computer, as Tailscale's list names it. */
export function archiveIn(list: unknown, arch: string = process.arch): { version: string; file: string } {
	const { Tarballs, TarballsVersion } = (list ?? {}) as {
		Tarballs?: Record<string, unknown>;
		TarballsVersion?: unknown;
	};
	const file = Tarballs?.[BUILDS[arch] ?? ""];
	if (typeof file !== "string" || !/^tailscale_[\w.]+\.tgz$/.test(file))
		throw new Error("Tailscale has no build for this computer.");
	// A folder is named by it.
	if (typeof TarballsVersion !== "string" || !VERSION.test(TarballsVersion))
		throw new Error("Tailscale's list of releases can't be read.");
	return { version: TarballsVersion, file };
}

const programsIn = (folder: string): Programs => ({
	cli: join(folder, "tailscale"),
	daemon: join(folder, "tailscaled"),
});

/** The versions already fetched into `folder`, newest first. */
async function fetched(folder: string): Promise<readonly string[]> {
	const known = (await readdir(folder).catch(() => [])).filter((name) => VERSION.test(name));
	return known.toSorted((a, b) => b.localeCompare(a, "en", { numeric: true }));
}

/**
 * Tailscale's programs: the computer's own, else the newest release, kept in `folder` and fetched when it isn't there
 * yet (`progress`: from 0 to 1). With Tailscale out of reach an older one there does.
 */
export async function programs(
	folder: string,
	progress: (part: number) => void,
	signal: AbortSignal,
): Promise<Programs> {
	const [cli, daemon] = await Promise.all([onPath("tailscale"), onPath("tailscaled")]);
	if (cli !== undefined && daemon !== undefined) return { cli, daemon };
	const [have] = await fetched(folder);
	let latest: { version: string; file: string };
	try {
		const wait = AbortSignal.any([signal, AbortSignal.timeout(have === undefined ? 20_000 : 5000)]);
		const answer = await fetch(`${SOURCE}?mode=json`, { signal: wait });
		if (!answer.ok) throw new Error(`Tailscale's download site answered ${answer.status}.`);
		latest = archiveIn(await answer.json());
	} catch (error) {
		if (have !== undefined && !signal.aborted) return programsIn(join(folder, have));
		throw error;
	}
	const place = join(folder, latest.version);
	if (await canRun(programsIn(place).daemon)) return programsIn(place);
	await mkdir(folder, { recursive: true, mode: 0o700 });
	const work = await mkdtemp(join(folder, "fetch-"));
	try {
		const archive = join(work, "tailscale.tgz");
		const [sum, answer] = await Promise.all([
			fetch(`${SOURCE}${latest.file}.sha256`, { signal }).then((given) => given.text()),
			fetch(SOURCE + latest.file, { signal }),
		]);
		if (!answer.ok || answer.body === null) throw new Error(`Tailscale's download site answered ${answer.status}.`);
		const size = Number(answer.headers.get("content-length") ?? 0);
		const hash = createHash("sha256");
		let done = 0;
		await pipeline(
			Readable.fromWeb(answer.body as never),
			async function* (source) {
				for await (const chunk of source) {
					hash.update(chunk as Buffer);
					done += (chunk as Buffer).length;
					if (size > 0) progress(Math.min(1, done / size));
					yield chunk;
				}
			},
			createWriteStream(archive),
			{ signal },
		);
		if (hash.digest("hex") !== sum.trim()) throw new Error("Tailscale's download doesn't match its checksum.");
		const out = join(work, "out");
		await mkdir(out);
		const unpacked = await run("tar", ["-xzf", archive, "-C", out, "--strip-components=1"], {
			timeoutMs: 120_000,
			signal,
		});
		if (unpacked.code !== 0) throw new Error(`Tailscale's download can't be unpacked: ${unpacked.error}`);
		for (const file of Object.values(programsIn(out))) await chmod(file, 0o755);
		await rename(out, place);
		for (const old of await fetched(folder))
			if (old !== latest.version) await rm(join(folder, old), { recursive: true, force: true });
	} finally {
		await rm(work, { recursive: true, force: true });
	}
	return programsIn(place);
}
