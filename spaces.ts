// Spaces on the server: pages the bots make for the person, each with data of its own that is brought up to date by a
// script here or by a bot's routine. The rows, every write to them, the runs of the scripts, and the way a page is
// framed (`space-frame.ts`). No caller is checked here: the hub (`hub.ts`) and the profile (`profile.ts`) do.

import { spawn } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	contribute,
	type EpochMs,
	EpochMs as EpochMsSchema,
	epochNow,
	eq,
	type FacetHost,
	invalid,
	json,
	type PiRoamPrincipal,
	query,
	sleep,
	str,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { Http, type HttpResponse, newToken, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { dataFolder } from "./engine.ts";
import { DATA_MAX, PAGE_MAX, Space, type SpaceSource } from "./model.ts";
import { Spaces, Store } from "./own.server.ts";
import { cliEnv } from "./plan-program.ts";
import { blocklingsPlugin } from "./plugin.ts";
import { runNow } from "./routines.ts";
import { framed, frameHeaders, SPACE_FRAME } from "./space-frame.ts";

const ALL = 1000;
const TICK = 5000;
const SCRIPT_LASTS = 60_000;
/** Scripts run at the same time, whatever is due. */
const AT_ONCE = 3;
/** A way to a page is taken at once, or not at all. */
const TICKET_LASTS = 60_000;

const SpaceRows = blocklingsPlugin.table("spaces", {
	version: 1,
	columns: { id: str(), createdAt: EpochMsSchema, data: json(Space, { version: 1 }) },
	key: ["id"],
	indexes: { by_created: ["createdAt"] },
});
const BodyRows = blocklingsPlugin.table("space-bodies", {
	version: 1,
	columns: { id: str(), html: str(), data: str(), saved: str() },
	key: ["id"],
});

export function serveSpaces(host: FacetHost<PiRoamPrincipal>): void {
	host.serve<typeof Spaces>(Spaces, (_params, self) => {
		const rows = self.table(SpaceRows);
		const bodies = self.table(BodyRows);
		const store = self.get(Store, {});
		/** Those whose script runs now. */
		const busy = self.writable<readonly string[]>([]);
		const running = new Map<string, Promise<void>>();
		const tickets = new Map<string, { readonly id: string; readonly until: number }>();

		const read = (id: string, ctx: Context) =>
			self.tx(async (tx) => {
				const [row, body] = [await tx.get(rows, { id }), await tx.get(bodies, { id })];
				if (row === undefined || body === undefined) throw invalid("args", "This space is gone.");
				return { space: row.data, body };
			}, ctx);

		const change: Change = ({ id, set, html, data, saved }, ctx) =>
			self.tx(async (tx) => {
				const [row, body] = [await tx.get(rows, { id }), await tx.get(bodies, { id })];
				if (row === undefined || body === undefined) throw invalid("args", "This space is gone.");
				const now = epochNow();
				const next: Space = {
					...row.data,
					...set,
					...(html === undefined ? {} : { version: row.data.version + 1, trouble: "" }),
					...(data === undefined ? {} : { freshAt: now, triedAt: now, problem: "" }),
				};
				tx.put(rows, { id, createdAt: next.createdAt, data: next });
				if (html !== undefined || data !== undefined || saved !== undefined)
					tx.put(bodies, {
						id,
						html: html === undefined ? body.html : checkedPage(html),
						data: data === undefined ? body.data : checkedData(data),
						saved: saved === undefined ? body.saved : checkedData(saved),
					});
				return next;
			}, ctx);

		/** Runs a space's script and keeps what it printed; what goes wrong becomes its `problem`, its data stays. */
		const runScript = async (id: string, script: string, ctx: Context): Promise<void> => {
			busy.set([...busy.value, id]);
			try {
				await mkdir(folderOf(id), { recursive: true, mode: 0o700 });
				await change({ id, data: await printed(script, folderOf(id)) }, ctx);
			} catch (error) {
				const problem = (error instanceof Error ? error.message : String(error)).slice(0, 500);
				await change({ id, set: { problem, triedAt: epochNow() } }, ctx).catch(() => undefined);
			} finally {
				busy.set(busy.value.filter((other) => other !== id));
			}
		};

		/** One run at a time for a space: who asks meanwhile waits for that one. */
		const refreshed = (id: string, { source }: Pick<Space, "source">, ctx: Context): Promise<void> => {
			if (source.kind !== "script") return Promise.resolve();
			const now = running.get(id) ?? runScript(id, source.script, ctx).finally(() => running.delete(id));
			running.set(id, now);
			return now;
		};

		return {
			rows: self.queries(
				rows,
				{ map: ({ data }) => data, reads: ["data"] },
				{ all: (_args) => query(SpaceRows).orderBy((r) => r.createdAt, "asc") },
			),
			bodies: self.queries(
				bodies,
				{ map: (row) => row, reads: ["id", "html", "data", "saved"] },
				{ one: ({ id }) => query(BodyRows).where((r) => eq(r.id, id)) },
			),
			busy: self.derive([busy], ([ids]) => [...ids]),
			list: (_args, ctx) =>
				self.tx(
					async (tx) =>
						(
							await tx.page(
								rows,
								query(SpaceRows).orderBy((r) => r.createdAt, "asc"),
								ALL,
							)
						).items.map((row) => row.data),
					ctx,
				),
			read: ({ id }, ctx) => read(id, ctx),
			make: async ({ bot, name, emoji, line, source, html, data }, ctx) => {
				const now = epochNow();
				const space: Space = {
					id: uuidv7(),
					name,
					emoji,
					line,
					bot,
					source,
					createdAt: now,
					version: 1,
					freshAt: now,
					triedAt: now,
					problem: "",
					trouble: "",
				};
				const body = { id: space.id, html: checkedPage(html), data: checkedData(data), saved: "{}" };
				await self.tx(async (tx) => {
					tx.put(rows, { id: space.id, createdAt: now, data: space });
					tx.put(bodies, body);
				}, ctx);
				return space;
			},
			change,
			save: ({ id, change: kept }, ctx) =>
				self.tx(async (tx) => {
					const body = await tx.get(bodies, { id });
					if (body === undefined) throw invalid("args", "This space is gone.");
					const saved = JSON.parse(body.saved) as Record<string, unknown>;
					for (const [key, value] of Object.entries(objectOf(kept)))
						if (value === null) delete saved[key];
						else
							Object.defineProperty(saved, key, { value, enumerable: true, configurable: true, writable: true });
					tx.put(bodies, { ...body, saved: checkedData(JSON.stringify(saved)) });
					return null;
				}, ctx),
			drop: async ({ id }, ctx) => {
				// Only one that is there: its id becomes a folder's name.
				await read(id, ctx);
				await self.tx(async (tx) => {
					tx.delete(rows, { id });
					tx.delete(bodies, { id });
				}, ctx);
				await rm(folderOf(id), { recursive: true, force: true });
				return null;
			},
			refresh: async ({ id }, ctx) => {
				const { space } = await read(id, ctx);
				if (space.source.kind === "routine") await runNow(store, space.source.routine, ctx as ServerCtx);
				// Not cut short by whoever asked leaving: others may wait for it too.
				else await refreshed(id, space, BACKGROUND_CONTEXT);
				return null;
			},
			due: async (_args, ctx) => {
				const now = epochNow();
				const { items } = await self.tx((tx) => tx.page(rows, query(SpaceRows), ALL), ctx);
				for (const { data: space } of items) {
					if (running.size >= AT_ONCE) break;
					if (!isDue(space, now) || running.has(space.id)) continue;
					void refreshed(space.id, space, BACKGROUND_CONTEXT);
				}
				return null;
			},
			ticket: async ({ id }) => {
				const now = Date.now();
				for (const [old, { until }] of tickets) if (until < now) tickets.delete(old);
				const ticket = newToken();
				tickets.set(ticket, { id, until: now + TICKET_LASTS });
				return { path: `${SPACE_FRAME}/${ticket}` };
			},
			redeem: async ({ ticket }) => {
				const found = tickets.get(ticket);
				tickets.delete(ticket);
				return { id: found !== undefined && found.until >= Date.now() ? found.id : "" };
			},
		};
	});

	contribute(host, blocklingsPlugin.id("spaces-served"), (self) => {
		const spaces = self.get(Spaces, {});
		const runtime = self.registry(ServerRuntime);
		self.onLive(async (live) => {
			while (!live.abortSignal?.aborted) {
				try {
					await runtime.value.host.root((ctx) => spaces.due({}, ctx), live);
				} catch (error) {
					if (live.abortSignal?.aborted) return;
					console.warn("blocklings: spaces:", error);
				}
				try {
					await sleep(TICK, live);
				} catch {
					return;
				}
			}
		});
		self.contribute(Http, {
			csp: { "frame-src": ["'self'"] },
			routes: {
				[`GET ${SPACE_FRAME}/:ticket`]: {
					// A frame carries no sign-in: the ticket was given to someone who has one, for one load.
					public: true,
					handler: async ({ params, framer, query: asked }, ctx): Promise<HttpResponse> => {
						const { id } = await spaces.redeem({ ticket: params.ticket ?? "" }, ctx);
						if (id === "") return { kind: "error", status: 404 };
						const { body } = await spaces.read({ id }, ctx);
						const theme = asked.get("theme") === "dark" ? "dark" : "light";
						const [width, height] = [Number(asked.get("width")), Number(asked.get("height"))];
						const shown =
							width > 0 && height > 0 ? ({ theme, widget: { width, height } } as const) : ({ theme } as const);
						return { kind: "html", body: framed(body, shown), headers: frameHeaders(framer) };
					},
				},
			},
		});
		return {};
	});
}

type ServerCtx = Ctx<PiRoamPrincipal>;
type Change = (
	change: {
		readonly id: string;
		readonly set?: Partial<Space>;
		readonly html?: string;
		readonly data?: string;
		readonly saved?: string;
	},
	ctx: Context,
) => Promise<Space>;

/** Where a space's script runs, and may keep what it needs between its runs. */
const folderOf = (id: string) => join(dataFolder(), "spaces", id);

/**
 * What bash script `script` prints, run in `cwd`. It and all it started end together when it takes too long or prints too
 * much: one of those left running would hold its output open.
 */
export function printed(script: string, cwd: string, lasts = SCRIPT_LASTS): Promise<string> {
	return new Promise((resolve, reject) => {
		const child = spawn("bash", ["-c", script], {
			cwd,
			env: cliEnv(),
			stdio: ["ignore", "pipe", "pipe"],
			detached: true,
		});
		const output: Buffer[] = [];
		let size = 0;
		let error = "";
		const end = (why: string) => {
			reject(new Error(why));
			try {
				if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
			} catch {
				// Ended by itself just now.
			}
		};
		const timer = setTimeout(() => end(`Its script took longer than ${lasts / 1000} seconds.`), lasts);
		child.stdout.on("data", (chunk: Buffer) => {
			size += chunk.length;
			if (size > DATA_MAX * 4) end("Its script printed more than a space holds.");
			else output.push(chunk);
		});
		child.stderr.on("data", (chunk: Buffer) => {
			error = (error + chunk.toString()).slice(-4000);
		});
		child.once("error", (failed) => {
			clearTimeout(timer);
			reject(failed);
		});
		child.once("close", (code) => {
			clearTimeout(timer);
			if (code === 0) resolve(Buffer.concat(output).toString("utf8"));
			else reject(new Error(lastLine(error) || `Its script ended with ${code}.`));
		});
	});
}

/** Whether a space's own script is to run again at `now`. */
export function isDue({ source, triedAt }: { source: SpaceSource; triedAt: EpochMs }, now: number): boolean {
	return source.kind === "script" && now - triedAt >= source.every * 60_000;
}

function checkedPage(html: string): string {
	if (html.trim() === "") throw invalid("args", "A space needs a page.");
	if (html.length > PAGE_MAX) throw invalid("args", `The page is ${html.length} characters; at most ${PAGE_MAX}.`);
	return html;
}

/** `text` as the JSON it has to be, without its spacing. */
export function checkedData(text: string): string {
	if (text.length > DATA_MAX) throw invalid("args", `The data is ${text.length} characters; at most ${DATA_MAX}.`);
	try {
		return JSON.stringify(JSON.parse(text));
	} catch {
		throw invalid("args", `Not JSON: ${text.trim().slice(0, 120) || "nothing was printed"}`);
	}
}

function objectOf(text: string): Record<string, unknown> {
	const value: unknown = JSON.parse(checkedData(text));
	if (typeof value !== "object" || value === null || Array.isArray(value))
		throw invalid("args", "What a space saves is an object.");
	return value as Record<string, unknown>;
}

const lastLine = (text: string) => text.trim().split("\n").at(-1)?.trim() ?? "";
