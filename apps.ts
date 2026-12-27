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
import type { Store } from "./own.server.ts";
import { sourceOf } from "./own-apps.ts";
import { isThere, showToBot } from "./places.ts";
import { blocklingsPlugin } from "./plugin.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;
type StoreRef = Reference<typeof Store>;

/** What a person asked to connect: a catalogue app, or an MCP server of their own by its address. */
export type Connect = { readonly app: string; readonly name?: string; readonly url?: string };

export async function connectApp(
	store: StoreRef,
	{ app: id, name, url }: Connect,
	at: { readonly home: string; readonly person: PersonId },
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
		const input = {
			transport: { kind: "http" as const, url: way.url },
			...(way.kind === "mcp" ? {} : { source: sourceOf(id) }),
		};
		// A server that signs in through a source of ours is ours to make.
		const by =
			way.kind === "mcp"
				? ({ kind: "person", person: at.person } as const)
				: ({ kind: "plugin", plugin: blocklingsPlugin.name } as const);
		server = (
			await makeThing(things, McpServerKind, { workspace: at.home as WorkspaceId, name: title, input, by }, ctx)
		).thing;
	}
	const app: App = { id: uuidv7(), app: known?.id ?? "custom", name: title, server, bots: [], createdAt: epochNow() };
	await store.putApp(app, ctx);
	return app;
}

export async function removeApp(store: StoreRef, id: string, ctx: ServerCtx): Promise<void> {
	const { apps } = await store.read({}, ctx);
	const app = apps.find((other) => other.id === id);
	if (app === undefined) return;
	if (app.server !== "") {
		const things = await ctx.get(Things, {});
		// Deleting the server forgets its sign-in with it.
		await things.remove({ thing: app.server as ThingId }, ctx).catch((error: unknown) => {
			console.warn("blocklings: a connected app's server was gone already:", error);
		});
	}
	await store.dropApp({ id }, ctx);
}

/** Gives an app to exactly `bots`. */
export async function setAppBots(store: StoreRef, id: string, bots: string[], ctx: ServerCtx): Promise<void> {
	const before = await store.read({}, ctx);
	if (!before.apps.some((app) => app.id === id)) throw invalid("args", "This app is gone.");
	await store.patchApp({ id, set: { bots } }, ctx);
	const { apps } = await store.read({}, ctx);
	for (const bot of before.bots) await showToBot(bot.place, serversOf(apps, bot.id), ctx);
}

/** Brings every bot's place up to date: a model provider added since is shown, an app not given is not. */
export async function showToBots(store: StoreRef, ctx: ServerCtx): Promise<void> {
	const { bots, apps } = await store.read({}, ctx);
	for (const bot of bots) {
		if (!(await isThere(bot.place, ctx))) continue;
		await showToBot(bot.place, serversOf(apps, bot.id), ctx);
	}
}

/** The servers of the apps bot `bot` was given. */
export function serversOf(apps: readonly App[], bot: string): ReadonlySet<string> {
	return new Set(apps.filter((app) => app.server !== "" && app.bots.includes(bot)).map((app) => app.server));
}

function isAddress(text: string): boolean {
	const url = URL.parse(text);
	return url !== null && (url.protocol === "https:" || url.protocol === "http:");
}
