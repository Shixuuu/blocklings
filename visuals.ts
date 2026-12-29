// What bots show in their chats, on the server: a copy of each file, its row, and the addresses frames, pictures and
// players read it from. No caller is checked here: the profile (`profile.ts`) and the view (below) do.

import { constants } from "node:fs";
import { copyFile, mkdir, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import { basename, extname, isAbsolute, join } from "node:path";
import {
	type Context,
	contribute,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	invalid,
	json,
	type PiRoamPrincipal,
	query,
	str,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, Http, type HttpResponse, newToken } from "@earendil-works/pi-roam/v1/server";
import { VisualView } from "./contract.ts";
import { dataFolder } from "./engine.ts";
import { PAGE_MAX, Visual, type VisualKind } from "./model.ts";
import { Visuals } from "./own.server.ts";
import { blocklingsPlugin } from "./plugin.ts";
import { frameHeaders } from "./space-frame.ts";
import { VISUAL_PATH, visualPage } from "./visual-frame.ts";

const FILE_MAX = 500 * 1024 * 1024;
const PAGE_FILE_MAX = 20 * 1024 * 1024;
/** A video asks for its next piece whenever it is played on. */
const TICKET_LASTS = 24 * 60 * 60_000;
const ALL = 10_000;

const TYPES: Readonly<Record<string, readonly [VisualKind, string]>> = {
	png: ["image", "image/png"],
	jpg: ["image", "image/jpeg"],
	jpeg: ["image", "image/jpeg"],
	gif: ["image", "image/gif"],
	webp: ["image", "image/webp"],
	avif: ["image", "image/avif"],
	svg: ["image", "image/svg+xml"],
	mp4: ["video", "video/mp4"],
	m4v: ["video", "video/mp4"],
	webm: ["video", "video/webm"],
	mov: ["video", "video/quicktime"],
	mp3: ["sound", "audio/mpeg"],
	m4a: ["sound", "audio/mp4"],
	wav: ["sound", "audio/wav"],
	ogg: ["sound", "audio/ogg"],
	opus: ["sound", "audio/ogg"],
	flac: ["sound", "audio/flac"],
	html: ["page", "text/html"],
	htm: ["page", "text/html"],
};

const VisualRows = blocklingsPlugin.table("visuals", {
	version: 1,
	columns: { id: str(), bot: str(), createdAt: EpochMs, data: json(Visual, { version: 1 }) },
	key: ["id"],
	indexes: { by_bot: ["bot"] },
});

/** Where the copy of a visual's file is, alone in a folder of its id's. */
const folderOf = (id: string) => join(dataFolder(), "visuals", id);
const fileOf = ({ id, name }: Pick<Visual, "id" | "name">) => join(folderOf(id), name);

export function serveVisuals(host: FacetHost<PiRoamPrincipal>): void {
	/** Each good for one visual, for a day: a frame, a picture and a player carry no sign-in. */
	const tickets = new Map<string, { readonly id: string; readonly until: number }>();

	host.serve<typeof Visuals>(Visuals, (_params, self) => {
		const rows = self.table(VisualRows);

		const read = async (id: string, ctx: Context): Promise<Visual> => {
			const row = await self.tx((tx) => tx.get(rows, { id }), ctx);
			if (row === undefined) throw invalid("args", "This is gone.");
			return row.data;
		};

		return {
			rows: self.queries(
				rows,
				{ map: ({ data }) => data, reads: ["data"] },
				{ one: ({ id }) => query(VisualRows).where((r) => eq(r.id, id)) },
			),
			read: ({ id }, ctx) => read(id, ctx),
			make: async ({ bot, title, height, path, html }, ctx) => {
				if ((path === undefined) === (html === undefined)) throw invalid("args", "Give path or html, one of them.");
				const id = uuidv7();
				await mkdir(folderOf(id), { recursive: true, mode: 0o700 });
				try {
					const file = path === undefined ? await keepPage(id, html!) : await keepFile(id, path);
					const visual: Visual = {
						id,
						bot,
						title,
						...file,
						asked: height,
						createdAt: epochNow(),
						seen: false,
						width: 0,
						height: 0,
						trouble: "",
					};
					const { createdAt } = visual;
					await self.tx(async (tx) => tx.put(rows, { id, bot, createdAt, data: visual }), ctx);
					return { id, kind: file.kind };
				} catch (error) {
					await rm(folderOf(id), { recursive: true, force: true });
					throw error;
				}
			},
			tell: ({ id, told }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { id });
					if (row === undefined) return null;
					const next: Visual = { ...row.data, ...told, seen: true };
					if (JSON.stringify(next) !== JSON.stringify(row.data)) tx.put(rows, { ...row, data: next });
					return null;
				}, ctx),
			dropBot: async ({ bot }, ctx) => {
				const gone = await self.tx(async (tx) => {
					const { items } = await tx.page(
						rows,
						query(VisualRows).where((r) => eq(r.bot, bot)),
						ALL,
					);
					for (const { id } of items) tx.delete(rows, { id });
					return items.map(({ id }) => id);
				}, ctx);
				for (const id of gone) await rm(folderOf(id), { recursive: true, force: true });
				return null;
			},
			ticket: async ({ id }, ctx) => {
				await read(id, ctx);
				const now = Date.now();
				for (const [old, { until }] of tickets) if (until < now) tickets.delete(old);
				const ticket = newToken();
				tickets.set(ticket, { id, until: now + TICKET_LASTS });
				return { path: `${VISUAL_PATH}/${ticket}` };
			},
		};
	});

	const idOf = (ticket = "") => {
		const found = tickets.get(ticket);
		return found !== undefined && found.until >= Date.now() ? found.id : undefined;
	};

	contribute(host, blocklingsPlugin.id("visuals-served"), (self) => {
		const visuals = self.get(Visuals, {});
		const found = async (ticket: string | undefined, ctx: Context) => {
			const id = idOf(ticket);
			return id === undefined ? undefined : visuals.read({ id }, ctx).catch(() => undefined);
		};
		self.contribute(Http, {
			csp: { "frame-src": ["'self'"], "img-src": ["'self'"], "media-src": ["'self'"] },
			routes: {
				[`GET ${VISUAL_PATH}/:ticket`]: {
					public: true,
					handler: async ({ params, framer, query: asked }, ctx): Promise<HttpResponse> => {
						const visual = await found(params.ticket, ctx);
						if (visual === undefined) return { kind: "error", status: 404 };
						if (visual.kind === "page") {
							const theme = asked.get("theme") === "dark" ? "dark" : "light";
							const body = visualPage(await readFile(fileOf(visual), "utf8"), theme);
							return { kind: "html", body, headers: frameHeaders(framer) };
						}
						return bytesOf(visual);
					},
				},
				[`GET ${VISUAL_PATH}/:ticket/file`]: {
					public: true,
					handler: async ({ params, query: asked }, ctx): Promise<HttpResponse> => {
						const visual = await found(params.ticket, ctx);
						if (visual === undefined) return { kind: "error", status: 404 };
						return bytesOf(visual, asked.get("save") !== null || visual.kind === "page");
					},
				},
			},
		});
		return {};
	});

	host.serve(
		VisualView,
		({ visual: id }, _principal, _admitted, self) => {
			const visuals = self.get(Visuals, {});
			const row = self.liveQuery(visuals.rows.one, { id }, { first: 1 });
			return {
				visual: self.derive([row], ([{ rows }]) => rows[0] ?? null),
				open: (_args, ctx) => visuals.ticket({ id }, ctx),
				tell: (told, ctx) => visuals.tell({ id, told }, ctx),
			};
		},
		{ admit: admitOwner },
	);
}

/** A visual's file, in pieces as asked for. Shown, it runs nothing: Chord sends it with a sandbox of its own. */
async function bytesOf(visual: Visual, save = false): Promise<HttpResponse> {
	const path = fileOf(visual);
	const size = await stat(path).then(
		(file) => file.size,
		() => undefined,
	);
	if (size === undefined) return { kind: "error", status: 404 };
	return {
		kind: "bytes",
		mime: visual.mime,
		size,
		ranges: true,
		headers: { "Cache-Control": "private, max-age=86400" },
		...(save ? { download: visual.name } : { inline: true }),
		read: async (offset, length) => {
			await using file = await open(path);
			const { buffer, bytesRead } = await file.read(new Uint8Array(length), 0, length, offset);
			return buffer.subarray(0, bytesRead);
		},
	};
}

type Kept = Pick<Visual, "kind" | "name" | "mime">;

async function keepPage(id: string, html: string): Promise<Kept> {
	if (html.trim() === "" || html.length > PAGE_MAX)
		throw invalid("args", `A page has 1 to ${PAGE_MAX} characters; this one ${html.length}.`);
	const kept = { kind: "page", name: "page.html", mime: "text/html" } as const;
	await writeFile(fileOf({ id, name: kept.name }), html, { mode: 0o600 });
	return kept;
}

async function keepFile(id: string, path: string): Promise<Kept> {
	if (!isAbsolute(path)) throw invalid("args", "Give the file's whole path, from /.");
	const [kind, mime] = TYPES[extname(path).slice(1).toLowerCase()] ?? [];
	if (kind === undefined || mime === undefined)
		throw invalid(
			"args",
			`The chat shows no ${extname(path) || "such"} file. It shows: ${Object.keys(TYPES).join(" ")}.`,
		);
	const file = await stat(path).catch(() => undefined);
	if (!file?.isFile()) throw invalid("args", `There is no file at ${path}.`);
	const max = kind === "page" ? PAGE_FILE_MAX : FILE_MAX;
	if (file.size === 0 || file.size > max)
		throw invalid("args", `It has ${file.size} bytes; the chat shows 1 to ${max} of this kind.`);
	const name = basename(path);
	await copyFile(path, fileOf({ id, name }), constants.COPYFILE_FICLONE);
	return { kind, name, mime };
}
