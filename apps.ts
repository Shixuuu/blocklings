// Connected apps on the server: each is one native MCP server thing in the Blocklings place, signed in to once, and
// shown only to the bots a person chose.

import {
	type Ctx,
	epochNow,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	type ThingId,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { catalogApp } from "./catalog.ts";
import type { App } from "./model.ts";
import { showToBots } from "./network.ts";
import type { Store } from "./own.server.ts";
import { sourceOf } from "./own-apps.ts";
import { blocklingsPlugin } from "./plugin.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;
type StoreRef = Reference<typeof Store>;

/** What a person asked to connect: a catalogue app, or an MCP server of their own by its address. */
export type Connect = { readonly app: string; readonly name?: string; readonly url?: string };

export async function connectApp(
	store: StoreRef,
	{ app: id, name, url }: Connect,
	/**
	 * `machine`: found on this machine, so signed in through a source of ours whatever the app's own way, as row `id`.
	 * `found`: found there too, but its server takes only a sign-in of its own, which a person makes.
	 */
	at: { readonly home: string } & (
		| { readonly person: PersonId }
		| { readonly machine: true; readonly id: string }
		| { readonly found: true }
	),
	ctx: ServerCtx,
): Promise<App> {
	const known = catalogApp(id);
	const { apps } = await store.read({}, ctx);
	const there = known === undefined ? undefined : apps.find((app) => app.app === id);
	if (there !== undefined) return there;
	if (known === undefined && (url === undefined || !isAddress(url)))
		throw invalid("args", "Give the server's full address, starting with https://.");
	const title = name ?? known?.name ?? new URL(url!).hostname;
	const things = await ctx.get(Things, {});
	const way = known?.way ?? ({ kind: "mcp", url: url! } as const);
	let server = "";
	if (way.kind !== "computer") {
		const sourced = way.kind !== "mcp" || "machine" in at;
		const input = {
			transport: { kind: "http" as const, url: way.url },
			...(sourced ? { source: sourceOf(id) } : {}),
		};
		// A server that signs in through a source of ours is ours to make.
		const by =
			"person" in at && !sourced
				? ({ kind: "person", person: at.person } as const)
				: ({ kind: "plugin", plugin: blocklingsPlugin.name } as const);
		server = (
			await makeThing(things, McpServerKind, { workspace: at.home as WorkspaceId, name: title, input, by }, ctx)
		).thing;
	}
	const app: App = {
		id: "machine" in at ? at.id : uuidv7(),
		app: known?.id ?? "custom",
		name: title,
		server,
		bots: [],
		createdAt: epochNow(),
	};
	const added = await store.addApp(app, ctx);
	// It was added at this very moment, by a look at this machine or another page.
	if (added.id !== app.id && server !== "") await things.remove({ thing: server as ThingId }, ctx);
	return added;
}

/** `keepsServer`: an MCP server of the person's own in Pi, which only leaves the bots. */
export async function removeApp(store: StoreRef, id: string, keepsServer: boolean, ctx: ServerCtx): Promise<void> {
	const { apps } = await store.read({}, ctx);
	const app = apps.find((other) => other.id === id);
	if (app === undefined) return;
	if (app.server !== "" && !keepsServer) {
		const things = await ctx.get(Things, {});
		// Deleting the server forgets its sign-in with it.
		await things.remove({ thing: app.server as ThingId }, ctx).catch((error: unknown) => {
			console.warn("blocklings: a connected app's server was gone already:", error);
		});
	}
	await store.dropApp({ id }, ctx);
	if (keepsServer) await showToBots(store, ctx);
}

/** Gives an app to exactly `bots`. */
export async function setAppBots(store: StoreRef, id: string, bots: string[], ctx: ServerCtx): Promise<void> {
	const before = await store.read({}, ctx);
	if (!before.apps.some((app) => app.id === id)) throw invalid("args", "This app is gone.");
	await store.patchApp({ id, set: { bots } }, ctx);
	await showToBots(store, ctx);
}

function isAddress(text: string): boolean {
	const url = URL.parse(text);
	return url !== null && (url.protocol === "https:" || url.protocol === "http:");
}
