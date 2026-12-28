// The memory workspace on the server's machine: every bot's folder and what is shared (`memory-files.ts` has the texts,
// docs/design.md the design). The one place that touches those files. A path from an agent or a page is checked here,
// against the folder as it really is, links followed; past that, the paths are trusted.
//
// Writes to one bot's folder happen one at a time, each file replaced whole, so a reader never sees half a file.

import { randomBytes } from "node:crypto";
import { lstat, mkdir, readdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { botFiles, ROOT_FILES } from "./memory-files.ts";

/** The largest file memory takes, in characters. */
export const FILE_MAX = 100_000;

/** What the files always in the prompt may hold, in characters: together about 4,000 tokens. */
export const STANDING_MAX = { "AGENTS.md": 3000, "soul.md": 5000, "memory.md": 6000, "user.md": 4000 } as const;

/** What a bot starts each context with. */
export type Standing = {
	readonly catalog: string;
	readonly soul: string;
	readonly user: string;
	readonly memory: string;
};

/** A file in the graph the links of a bot's memory make. */
export type MapNode = {
	readonly path: string;
	readonly title: string;
	/** The files it links to, and those that link to it, by path. */
	readonly to: string[];
	readonly from: string[];
};

/** A refusal in words an agent or a person can act on. */
export class MemoryRefusal extends Error {}

const SHARED = "_shared";
const USER = `${SHARED}/user.md`;
const SHELVES = ["topics", "people", "decisions"] as const;

/** Memory below folder `root`. */
export class Memory {
	readonly root: string;
	readonly #busy = new Map<string, Promise<unknown>>();

	constructor(root: string = process.env.BLOCKLINGS_HOME ?? join(homedir(), "Blocklings")) {
		this.root = root;
	}

	/** Makes what every bot shares; files already there are left as they are. */
	async prepare(): Promise<void> {
		await this.#fill(this.root, ROOT_FILES);
		await mkdir(join(this.root, "bots"), { recursive: true });
	}

	/** Makes a bot's folder from its name; its slug, one no other folder has. */
	async addBot(name: string, purpose: string): Promise<string> {
		await this.prepare();
		const base = slugOf(name);
		for (let n = 1; ; n++) {
			const slug = n === 1 ? base : `${base}-${n}`;
			try {
				await mkdir(this.#folder(slug));
			} catch (error) {
				if (isCode(error, "EEXIST")) continue;
				throw error;
			}
			await this.#fill(this.#folder(slug), botFiles(name, purpose));
			for (const shelf of SHELVES) await mkdir(join(this.#folder(slug), "library", shelf), { recursive: true });
			await mkdir(join(this.#folder(slug), "02_distil/output"), { recursive: true });
			return slug;
		}
	}

	/** Puts a removed bot's folder into `_archive/`: memory is never deleted for a person. */
	async archiveBot(slug: string, day: string): Promise<void> {
		const to = join(this.root, "_archive");
		await mkdir(to, { recursive: true });
		await rename(this.#folder(slug), join(to, `${slug}-${day}-${randomBytes(3).toString("hex")}`)).catch((error) => {
			if (!isCode(error, "ENOENT")) throw error;
		});
	}

	/** The files a bot starts each context with, each cut to its limit. */
	async standing(slug: string): Promise<Standing> {
		const read = async (path: string, max: number) => cut(await this.#textOr(join(this.root, path), ""), max);
		const [catalog, soul, user, memory] = await Promise.all([
			read(`bots/${slug}/AGENTS.md`, STANDING_MAX["AGENTS.md"]),
			read(`bots/${slug}/soul.md`, STANDING_MAX["soul.md"]),
			read(USER, STANDING_MAX["user.md"]),
			read(`bots/${slug}/memory.md`, STANDING_MAX["memory.md"]),
		]);
		return { catalog, soul, user, memory };
	}

	/** A file's text, by its path in the bot's folder (or `_shared/...`). */
	async read(slug: string, path: string): Promise<string> {
		const file = await this.#within(slug, path);
		try {
			return await readFile(file, "utf8");
		} catch (error) {
			if (isCode(error, "ENOENT"))
				throw new MemoryRefusal(`There is no ${path}. List the folder to see what is there.`);
			if (isCode(error, "EISDIR")) throw new MemoryRefusal(`${path} is a folder: list it instead.`);
			throw error;
		}
	}

	/**
	 * Writes a file whole as the bot. `soul.md` is refused (a person approves it, `writeSoul`), and so is what the
	 * plugin keeps itself: the day logs, which only grow, the index and the check.
	 */
	async write(slug: string, path: string, text: string): Promise<void> {
		const file = await this.#within(slug, path);
		const own = relative(await realpath(this.#folder(slug)), file)
			.split(sep)
			.join("/");
		if (own === "soul.md")
			throw new MemoryRefusal("soul.md says who you are: propose the change, a person approves it.");
		if (/^01_capture\/\d/.test(own)) throw new MemoryRefusal("The day logs only grow: note it with remember.");
		if (own === "library/_index.md" || own === "02_distil/check.md")
			throw new MemoryRefusal(`${own} is written for you. Change the notes, not the list of them.`);
		if (file.startsWith(join(await realpath(this.root), SHARED)) && !file.endsWith("user.md"))
			throw new MemoryRefusal("In _shared you may change user.md only.");
		if (!/\.(md|json)$/.test(file)) throw new MemoryRefusal("Memory holds Markdown and JSON files only.");
		if (text.length > FILE_MAX) throw new MemoryRefusal(`That is over ${FILE_MAX} characters: split it into notes.`);
		const limit =
			own === "memory.md" ? STANDING_MAX["memory.md"] : file.endsWith("user.md") ? STANDING_MAX["user.md"] : 0;
		if (limit > 0 && text.length > limit)
			throw new MemoryRefusal(
				`${path} is in every chat, so it holds ${limit} characters at most (this is ${text.length}). ` +
					"Move detail into library/ and leave a one-line link.",
			);
		await this.#alone(slug, async () => {
			await replace(file, text.endsWith("\n") ? text : `${text}\n`);
			if (own.startsWith("library/")) await this.#index(slug);
		});
	}

	/** Writes `soul.md`, once a person approved it (or wrote it themselves). */
	async writeSoul(slug: string, text: string): Promise<void> {
		if (text.length > STANDING_MAX["soul.md"])
			throw new MemoryRefusal(`soul.md holds ${STANDING_MAX["soul.md"]} characters at most.`);
		await this.#alone(slug, () => replace(join(this.#folder(slug), "soul.md"), `${text.trimEnd()}\n`));
	}

	/** Writes any file a person may edit in the Memory screen: all but what is generated. */
	async writeAsPerson(slug: string, path: string, text: string): Promise<void> {
		if (path === "soul.md") return this.writeSoul(slug, text);
		return this.write(slug, path, text);
	}

	/** Appends one claim to the day's log. */
	async capture(slug: string, claim: string, source: string, now: Date): Promise<string> {
		const line = `- ${clock(now)} ${oneLine(claim)} (${oneLine(source)})\n`;
		const path = `01_capture/${dayOf(now)}.md`;
		const file = join(this.#folder(slug), path);
		await this.#alone(slug, async () => {
			const before = await this.#textOr(file, `# ${dayOf(now)} - what came up\n\n`);
			await replace(file, before + line);
		});
		return path;
	}

	/** The files of a bot's folder, by path, with their first heading (what each is for). */
	async list(slug: string): Promise<{ path: string; title: string }[]> {
		const root = this.#folder(slug);
		const paths = (await walk(root)).map((file) => relative(root, file).split(sep).join("/")).sort();
		return Promise.all(
			paths.map(async (path) => ({ path, title: titleOf(await this.#textOr(join(root, path), "")) ?? path })),
		);
	}

	/** Lines holding every word of `query`, in the bot's folder and `user.md`, newest file first. */
	async search(slug: string, query: string, limit: number): Promise<{ path: string; line: number; text: string }[]> {
		const words = query.toLowerCase().split(/\s+/).filter(Boolean);
		if (words.length === 0) return [];
		const own = this.#folder(slug);
		const files = [...(await walk(own)), join(this.root, USER)].sort().reverse();
		const hits: { path: string; line: number; text: string }[] = [];
		for (const file of files) {
			const lines = (await this.#textOr(file, "")).split("\n");
			for (const [index, text] of lines.entries()) {
				const lower = text.toLowerCase();
				if (!words.every((word) => lower.includes(word))) continue;
				const path = file.startsWith(own + sep) ? relative(own, file) : USER;
				hits.push({ path: path.split(sep).join("/"), line: index + 1, text: text.slice(0, 400) });
				if (hits.length >= limit) return hits;
			}
		}
		return hits;
	}

	/**
	 * The graph a bot's notes make by their links, `user.md` with them. What only routes (contracts, catalogs, the index)
	 * or logs is left out: it links to everything, or to nothing.
	 */
	async map(slug: string): Promise<MapNode[]> {
		const own = this.#folder(slug);
		const shared = join(this.root, USER);
		const files = (await walk(own)).filter((file) => file.endsWith(".md") && !isRouting(relative(own, file)));
		const pathOf = (file: string) => (file === shared ? USER : relative(own, file).split(sep).join("/"));
		const texts = new Map<string, { path: string; title: string; to: string[]; from: string[]; links: string[] }>();
		for (const file of [...files, shared].sort()) {
			const text = await this.#textOr(file, "");
			const links = linksOf(text).map((target) => join(dirname(file), target));
			texts.set(file, { path: pathOf(file), title: titleOf(text) ?? pathOf(file), to: [], from: [], links });
		}
		for (const [file, node] of texts)
			for (const target of new Set(node.links)) {
				const other = texts.get(target);
				if (other === undefined || target === file) continue;
				node.to.push(other.path);
				other.from.push(node.path);
			}
		return [...texts.values()].map(({ path, title, to, from }) => ({ path, title, to, from }));
	}

	/** Days captured and not distilled yet, oldest first; today counts only with `today`. */
	async undistilled(slug: string, now: Date, today: boolean): Promise<string[]> {
		const days = (await names(join(this.#folder(slug), "01_capture"))).filter((name) =>
			/^\d{4}-\d\d-\d\d\.md$/.test(name),
		);
		const done = new Set(await names(join(this.#folder(slug), "02_distil/output")));
		return days.filter((day) => !done.has(day) && (today || day !== `${dayOf(now)}.md`)).sort();
	}

	/** Checks the bot's memory as `02_distil/CONTEXT.md` says and writes `check.md`; what is wrong, in words. */
	async check(slug: string): Promise<string[]> {
		const root = this.#folder(slug);
		const problems: string[] = [];
		for (const [name, max] of [
			["memory.md", STANDING_MAX["memory.md"]],
			["AGENTS.md", STANDING_MAX["AGENTS.md"]],
		] as const) {
			const size = (await this.#textOr(join(root, name), "")).length;
			if (size > max) problems.push(`${name} has ${size} characters; ${max} fit. Move detail into library/.`);
		}
		for (const file of await walk(root)) {
			const path = relative(root, file).split(sep).join("/");
			if (!path.endsWith(".md") || path === "02_distil/check.md") continue;
			const text = await this.#textOr(file, "");
			for (const target of linksOf(text)) {
				if ((await lstat(join(dirname(file), target)).catch(() => undefined)) === undefined)
					problems.push(`${path} links to ${target}, which isn't there.`);
			}
			if (/^library\/(topics|people|decisions)\//.test(path)) {
				if (titleOf(text) === undefined) problems.push(`${path} has no heading saying what it is.`);
				if (!/^source:\s*[^\s(]/m.test(text) && !/^source:\s*\((?!who )/m.test(text))
					problems.push(`${path} doesn't say its source.`);
			}
		}
		await this.#alone(slug, async () => {
			await this.#index(slug);
			const verdict =
				problems.length === 0
					? "pass\n"
					: `fail: ${problems.length} to fix\n\n${problems.map((p) => `- ${p}`).join("\n")}\n`;
			await replace(join(root, "02_distil/check.md"), verdict);
		});
		return problems;
	}

	/** Rebuilds `library/_index.md` from the notes. */
	async #index(slug: string): Promise<void> {
		const library = join(this.#folder(slug), "library");
		const parts = ["# Index - every note, by shelf", ""];
		for (const shelf of SHELVES) {
			const notes = (await names(join(library, shelf))).filter((name) => name.endsWith(".md")).sort();
			if (notes.length === 0) continue;
			parts.push(`## ${shelf}`);
			for (const note of notes) {
				const text = await this.#textOr(join(library, shelf, note), "");
				parts.push(`- [${titleOf(text) ?? note}](${shelf}/${note})`);
			}
			parts.push("");
		}
		if (parts.length === 2) parts.push("Nothing here yet.", "");
		await replace(join(library, "_index.md"), parts.join("\n"));
	}

	#folder(slug: string): string {
		return join(this.root, "bots", slug);
	}

	/** The full path of `path` for bot `slug`: in its folder or `_shared/`, also once links are followed. */
	async #within(slug: string, path: string): Promise<string> {
		const clean = path.replace(/^(\.\.\/){2}_shared\//, `${SHARED}/`);
		const shared = clean.startsWith(`${SHARED}/`);
		const base = await realpath(shared ? this.root : this.#folder(slug));
		const file = join(base, clean);
		const allowed = shared ? join(base, SHARED) : base;
		const outside = new MemoryRefusal(`${path} is outside your memory.`);
		if (clean.includes("\0") || !file.startsWith(allowed + sep)) throw outside;
		// The nearest folder that exists decides where the file would really be.
		let real = file;
		for (;;) {
			const found = await realpath(real).catch(() => undefined);
			if (found !== undefined) {
				if (found !== allowed && !found.startsWith(allowed + sep)) throw outside;
				return file;
			}
			// A link to nowhere resolves to nothing, yet a write would follow it.
			if ((await lstat(real).catch(() => undefined)) !== undefined) throw outside;
			real = dirname(real);
		}
	}

	async #fill(folder: string, files: Readonly<Record<string, string>>): Promise<void> {
		for (const [path, text] of Object.entries(files)) {
			const file = join(folder, path);
			await mkdir(dirname(file), { recursive: true });
			await writeFile(file, text, { flag: "wx" }).catch((error) => {
				if (!isCode(error, "EEXIST")) throw error;
			});
		}
	}

	async #textOr(file: string, none: string): Promise<string> {
		try {
			return await readFile(file, "utf8");
		} catch (error) {
			if (isCode(error, "ENOENT")) return none;
			throw error;
		}
	}

	/** Runs `work` once every earlier write to the bot's folder settled. */
	#alone<T>(slug: string, work: () => Promise<T>): Promise<T> {
		const turn = (this.#busy.get(slug) ?? Promise.resolve()).then(work, work);
		const settled = turn.catch(() => undefined);
		this.#busy.set(slug, settled);
		void settled.then(() => {
			if (this.#busy.get(slug) === settled) this.#busy.delete(slug);
		});
		return turn;
	}
}

/** A folder name from a bot's name: lower case words joined by dashes. */
export function slugOf(name: string): string {
	const slug = name
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40);
	return slug === "" ? "bot" : slug;
}

/** A date's day where the server runs, `2026-05-04`. */
export function dayOf(date: Date): string {
	return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

function clock(date: Date): string {
	return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

function two(n: number): string {
	return String(n).padStart(2, "0");
}

function oneLine(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

function cut(text: string, max: number): string {
	return text.length <= max ? text : `${text.slice(0, max)}\n[cut: this file is longer than a chat starts with]`;
}

/** Whether a file of a bot's folder routes or logs its days, and holds no knowledge of its own. */
function isRouting(path: string): boolean {
	const at = path.split(sep).join("/");
	return /^(AGENTS|(library|goals)\/CONTEXT|library\/_index)\.md$|^(01_capture|02_distil)\//.test(at);
}

/** A note's first heading. */
function titleOf(text: string): string | undefined {
	return /^#\s+(.+)$/m.exec(text)?.[1]?.trim();
}

/** The relative files a text links to, without their anchors. */
function linksOf(text: string): string[] {
	return [...text.matchAll(/\]\(([^)\s]+)\)/g)]
		.map((match) => decoded(match[1]!.split("#")[0]!))
		.filter((target) => target !== "" && !/^[a-z][a-z0-9+.-]*:/i.test(target) && !target.startsWith("/"));
}

/** A link's target as a path; one that isn't encoded right is taken as it is written. */
function decoded(target: string): string {
	try {
		return decodeURI(target);
	} catch {
		return target;
	}
}

async function names(folder: string): Promise<string[]> {
	return readdir(folder).catch((error) => {
		if (isCode(error, "ENOENT")) return [];
		throw error;
	});
}

/** Every file below `folder`; links are not followed. */
async function walk(folder: string): Promise<string[]> {
	const entries = await readdir(folder, { withFileTypes: true, recursive: true }).catch(() => []);
	return entries
		.filter((entry) => entry.isFile() && !entry.name.endsWith(".tmp"))
		.map((entry) => join(entry.parentPath, entry.name));
}

async function replace(file: string, text: string): Promise<void> {
	await mkdir(dirname(file), { recursive: true });
	const temporary = `${file}.${randomBytes(4).toString("hex")}.tmp`;
	await writeFile(temporary, text);
	await rename(temporary, file);
}

function isCode(error: unknown, code: string): boolean {
	return error instanceof Error && "code" in error && error.code === code;
}
