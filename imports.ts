// Connectors the person needn't connect: what this machine is signed in to (`machine.ts`), and the MCP servers this Pi
// has already. Looked for when the server starts and whenever the page opens. Each is added once, for no bot yet; one a
// person removed is never added again by itself.

import {
	BACKGROUND_CONTEXT,
	bool,
	type Ctx,
	contribute,
	epochNow,
	type FacetHost,
	invalid,
	map,
	obj,
	oneOf,
	type PiRoamPrincipal,
	type ThingId,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { connectApp } from "./apps.ts";
import { CATALOG, COMPOSIO } from "./catalog.ts";
import { composioHere } from "./composio.ts";
import { lookHere } from "./machine.ts";
import { type App, type ComposioApp, MACHINE_APPS, type MachineAppId, MachineState } from "./model.ts";
import { Imports, OwnApps, Store } from "./own.server.ts";
import { isThere } from "./places.ts";
import { blocklingsPlugin } from "./plugin.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

const Kept = blocklingsPlugin.document("imports", {
	version: 1,
	schema: obj({
		/** How each app was found on this machine last. */
		here: map(MachineState),
		/** The connected apps used where they are, by id: on this machine, or an MCP server of this Pi's. */
		from: map(oneOf("machine", "pi")),
		/** What a person removed, by `keysOf`. */
		left: map(bool()),
	}),
	initial: () => ({ here: {}, from: {}, left: {} }),
	persist: true,
	checkpointWhen: () => true,
});

const serverKey = (server: string) => `server:${server}`;
/** What a connected app is known by once it is gone. */
const keysOf = ({ app, server }: Pick<App, "app" | "server">) => [
	...(app === "custom" ? [] : [app]),
	...(server === "" ? [] : [serverKey(server)]),
];

export function serveImports(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Imports, (_params, self) => {
		const store = self.get(Store, {});
		const ownApps = self.get(OwnApps, {});
		const runtime = self.registry(ServerRuntime);
		const kept = self.document(Kept);
		/** Asked anew after a restart: what a person connected there changes without us. */
		const composio = self.writable<readonly ComposioApp[]>([]);

		/** One at a time, so a look never adds what a person removes meanwhile. */
		let last: Promise<unknown> = Promise.resolve();
		const inTurn = <T>(work: (ctx: ServerCtx) => Promise<T>): Promise<T> => {
			const next = last.then(() => runtime.value.host.root(work, BACKGROUND_CONTEXT));
			last = next.catch(() => undefined);
			return next;
		};
		const setFrom = (id: string, from: "machine" | "pi" | undefined, ctx: ServerCtx) =>
			self.tx(async (tx) => {
				const draft = await tx.draft(kept);
				if (from === undefined) delete draft.from[id];
				else draft.from[id] = from;
			}, ctx);

		const setHere = async (app: string, state: MachineState, ctx: ServerCtx) => {
			if (kept.value.here[app] === state) return;
			await self.tx(async (tx) => {
				(await tx.draft(kept)).here[app] = state;
			}, ctx);
		};

		/** Looks how `app` stands here, and adds it or brings its sign-in up to date. */
		const lookAt = async (app: MachineAppId, home: string, ctx: ServerCtx): Promise<void> => {
			const { state } = await lookHere(app);
			await setHere(app, state, ctx);
			const row = (await store.read({}, ctx)).apps.find((other) => other.app === app);
			const left = kept.value.left[app] === true;
			if (row !== undefined) {
				// Being removed just now, or connected by hand after that: theirs to sign in.
				if (app === "agent-reach" || left) return;
				// One a person connected but never signed in to takes this machine's sign-in, unless they have an app of
				// their own there: that one reaches only what they chose.
				const waits = app === "github" && !ownApps.made.value.github && !ownApps.signedIn.value.includes(row.id);
				if (waits || ownApps.machine.value.includes(row.id)) await ownApps.fromMachine({ id: row.id, app }, ctx);
				return;
			}
			if (state !== "found" || left || home === "") return;
			const id = uuidv7();
			// Its sign-in first: an app is never shown as added without one.
			if (app === "agent-reach") await setFrom(id, "machine", ctx);
			else if (!(await ownApps.fromMachine({ id, app }, ctx)).ok) return;
			let added = "";
			try {
				added = (await connectApp(store, { app }, { home, id, machine: true }, ctx)).id;
			} finally {
				// Not added, or a person connected it at this very moment.
				if (added !== id) {
					await setFrom(id, undefined, ctx);
					await ownApps.forget({ id }, ctx);
				}
			}
		};

		/** Looks what the person connected at Composio, and adds Composio itself, for them to sign in to. */
		const lookAtComposio = async (home: string, ctx: ServerCtx): Promise<void> => {
			const { state, apps, icons } = await composioHere();
			composio.set(apps);
			await setHere(COMPOSIO, state, ctx);
			const there = (await store.read({}, ctx)).apps.some((other) => other.app === COMPOSIO);
			if (state === "found" && !there && home !== "" && kept.value.left[COMPOSIO] !== true)
				await connectApp(store, { app: COMPOSIO }, { home, found: true }, ctx);
			composio.set(await icons());
		};

		/** Lists the MCP servers the person has in Pi above the Blocklings place, and forgets those that are gone. */
		const adopt = async (home: string, ctx: ServerCtx): Promise<void> => {
			const workspace = home as WorkspaceId;
			const list = await ctx.get(ThingsList, { workspace, kind: McpServerKind.name, from: "above" });
			const { rows } = await until(list.list, () => true, ctx);
			const { apps } = await store.read({}, ctx);
			for (const { id, server } of apps) {
				if (kept.value.from[id] !== "pi" || rows.some((row) => row.thing === server)) continue;
				await store.dropApp({ id }, ctx);
				await setFrom(id, undefined, ctx);
			}
			for (const { thing, name, hidden } of rows) {
				if (hidden || kept.value.left[serverKey(thing)] === true) continue;
				if (apps.some((app) => app.server === thing)) continue;
				const id = uuidv7();
				const app = await catalogueIdOf(workspace, thing as ThingId, ctx);
				const known = app !== "custom" && apps.some((other) => other.app === app);
				await setFrom(id, "pi", ctx);
				const row = { id, app: known ? "custom" : app, name, server: thing, bots: [], createdAt: epochNow() };
				if ((await store.addApp(row, ctx)).id !== id) await setFrom(id, undefined, ctx);
			}
		};

		const look = async (ctx: ServerCtx): Promise<void> => {
			const { home: known } = await store.read({}, ctx);
			// Made when the page first opens, which looks again.
			const home = (await isThere(known, ctx)) ? known : "";
			const each = async (what: string, work: () => Promise<void>) => {
				try {
					await work();
				} catch (error) {
					// The plugin is reloading or Pi is stopping: the next start looks again.
					if ((error as { code?: unknown } | null)?.code === "released") return;
					console.warn(`blocklings: ${what} couldn't be looked at:`, error);
				}
			};
			if (home !== "") await each("this Pi's MCP servers", () => adopt(home, ctx));
			for (const app of MACHINE_APPS) await each(`${app} on this machine`, () => lookAt(app, home, ctx));
			// Last: its program asks Composio, which takes seconds.
			await each("Composio on this machine", () => lookAtComposio(home, ctx));
		};

		return {
			here: self.derive([kept], ([{ here }]) => here),
			from: self.derive([kept, ownApps.machine], ([{ from }, machine]) => ({
				...from,
				...Object.fromEntries(machine.map((id) => [id, "machine" as const])),
			})),
			onMachine: self.derive([kept], ([{ from, here }]) =>
				here["agent-reach"] === "found" ? Object.keys(from).filter((id) => from[id] === "machine") : [],
			),
			composio: self.derive([composio], ([apps]) => [...apps]),
			look: async () => {
				await inTurn(look);
				return null;
			},
			leave: async ({ id }) => {
				await inTurn(async (ctx) => {
					const row = (await store.read({}, ctx)).apps.find((app) => app.id === id);
					await self.tx(async (tx) => {
						const draft = await tx.draft(kept);
						for (const key of row === undefined ? [] : keysOf(row)) draft.left[key] = true;
					}, ctx);
				});
				return null;
			},
			gone: async ({ id }, ctx) => {
				await setFrom(id, undefined, ctx as ServerCtx);
				return null;
			},
			use: async ({ id }) => {
				await inTurn(async (ctx) => {
					const row = (await store.read({}, ctx)).apps.find((app) => app.id === id);
					// Any other app's server signs in by itself.
					if (row?.app !== "github") throw invalid("args", "This app signs in another way.");
					if (!(await ownApps.fromMachine({ id, app: "github" }, ctx)).ok)
						throw invalid("args", "This computer isn’t signed in to GitHub any more.");
					await self.tx(async (tx) => {
						delete (await tx.draft(kept)).left.github;
					}, ctx);
				});
				return null;
			},
		};
	});

	contribute(host, blocklingsPlugin.id("imports-start"), (self) => {
		const imports = self.get(Imports, {});
		const runtime = self.registry(ServerRuntime);
		self.onLive(async (live) => {
			await runtime.value.host
				.root((ctx) => imports.look({}, ctx), live)
				.catch((error: unknown) => {
					if (live.abortSignal?.aborted !== true)
						console.warn("blocklings: connectors here weren't looked for:", error);
				});
		});
		return {};
	});
}

/** The catalogue's app at a server's address, for its logo and so it isn't offered twice; else `custom`. */
async function catalogueIdOf(workspace: WorkspaceId, thing: ThingId, ctx: ServerCtx): Promise<string> {
	const held = withTicks(await ctx.get(McpServerKind.contract, { workspace, thing: thing as never }), "configure");
	const transport = held === undefined ? null : await until(held.transport, () => true, ctx);
	if (transport?.kind !== "http") return "custom";
	return CATALOG.find(({ way }) => way.kind === "mcp" && way.url === transport.url)?.id ?? "custom";
}
