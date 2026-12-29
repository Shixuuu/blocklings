// Composio: one connector with a person's other apps behind it. This machine's `composio` program says what they
// connected there, for the page's list. Its key stays with it: we neither read it nor could use it, as Composio's MCP
// address takes only a sign-in made there in a browser. Server only.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { run } from "./engine.ts";
import { home, program } from "./machine.ts";
import type { ComposioApp, ComposioStatus, MachineState } from "./model.ts";

type Found = {
	readonly state: MachineState;
	/** With the logos known already. */
	readonly apps: readonly ComposioApp[];
	/** The same with every logo that could be had. */
	readonly icons: () => Promise<readonly ComposioApp[]>;
};

const ASK_LASTS = 30_000;
const LOGO_LASTS = 8000;
const LOGO_MAX = 48_000;
/** All of them go to every page that shows the bots. */
const LOGOS_MAX = 600_000;
const SLUG = /^[a-z0-9][a-z0-9_-]{0,79}$/;
/** Best first: an app shows its best account. */
const BEST: readonly ComposioStatus[] = ["active", "waiting", "expired", "failed", "off"];
const STATUS: Readonly<Record<string, ComposioStatus>> = {
	ACTIVE: "active",
	INITIALIZING: "waiting",
	INITIATED: "waiting",
	EXPIRED: "expired",
	FAILED: "failed",
};

/** Logos and names had before, by slug. */
const logos = new Map<string, string>();
const names = new Map<string, string>();

/** What the person connected at Composio. Throws, without the program's own words, when that can't be told now. */
export async function composioHere(): Promise<Found> {
	const none = (state: MachineState): Found => ({ state, apps: [], icons: async () => [] });
	const composio = await program("composio");
	if (composio === undefined) return none("missing");
	const { code, output, error } = await run(composio, ["connections", "list"], { timeoutMs: ASK_LASTS });
	if (code !== 0) {
		if (/not logged in/i.test(`${output.toString()} ${error}`)) return none("signedOut");
		throw new Error("Composio's program didn't say what is connected.");
	}
	const accounts = accountsOf(output.toString());
	if ([...accounts.keys()].some((slug) => !names.has(slug))) await learnNames();
	const apps = () =>
		listed([...accounts].map(([slug, statuses]) => appOf(slug, statuses, names.get(slug), logos.get(slug))));
	return {
		state: "found",
		apps: apps(),
		icons: async () => {
			await Promise.all([...accounts.keys()].filter((slug) => !logos.has(slug)).map(learnLogo));
			return apps();
		},
	};
}

/** The accounts' statuses by app, from the program's JSON; nothing else of it is kept. */
export function accountsOf(json: string): ReadonlyMap<string, readonly ComposioStatus[]> {
	let said: unknown;
	try {
		said = JSON.parse(json);
	} catch {
		// Its own error would quote what it read.
	}
	if (typeof said !== "object" || said === null || Array.isArray(said))
		throw new Error("Composio's program said something unexpected.");
	const accounts = new Map<string, readonly ComposioStatus[]>();
	for (const [slug, rows] of Object.entries(said)) {
		if (!SLUG.test(slug) || !Array.isArray(rows) || rows.length === 0) continue;
		// One it has no word for isn't shown as working.
		const statuses = rows.map((row) => STATUS[String((row as { status?: unknown } | null)?.status)] ?? "off");
		accounts.set(
			slug,
			statuses.toSorted((a, b) => BEST.indexOf(a) - BEST.indexOf(b)),
		);
	}
	return accounts;
}

export function appOf(slug: string, statuses: readonly ComposioStatus[], name = "", icon = ""): ComposioApp {
	const [status = "off", ...others] = statuses;
	return { slug, name: name || nameFrom(slug), icon, status, others };
}

/** Working ones first, then by name. */
function listed(apps: readonly ComposioApp[]): readonly ComposioApp[] {
	let room = LOGOS_MAX;
	return apps
		.toSorted((a, b) => BEST.indexOf(a.status) - BEST.indexOf(b.status) || a.name.localeCompare(b.name))
		.map((app) => {
			room -= app.icon.length;
			return room < 0 ? { ...app, icon: "" } : app;
		});
}

/** "google_maps" as "Google maps", for an app Composio's program has no name of. */
function nameFrom(slug: string): string {
	const words = slug.replaceAll(/[_-]+/g, " ").trim();
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The apps' names, from the list Composio's program keeps of all there are. */
async function learnNames(): Promise<void> {
	const folder = process.env.COMPOSIO_CACHE_DIR || join(home(), ".composio");
	try {
		const all: unknown = JSON.parse(await readFile(join(folder, "toolkits.json"), "utf8"));
		if (!Array.isArray(all)) return;
		for (const { slug, name } of all as readonly { slug?: unknown; name?: unknown }[])
			if (typeof slug === "string" && typeof name === "string" && name !== "") names.set(slug, name.slice(0, 80));
	} catch {
		// Not there yet, or being written: the slug says enough until the next look.
	}
}

/** An app's logo from Composio's public address of them, which is told the app's slug and nothing else. */
async function learnLogo(slug: string): Promise<void> {
	const from = process.env.BLOCKLINGS_LOGOS || "https://logos.composio.dev/api";
	try {
		const answer = await fetch(`${from}/${slug}`, { redirect: "error", signal: AbortSignal.timeout(LOGO_LASTS) });
		const type = answer.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
		if (!answer.ok || !/^image\/(svg\+xml|png|jpeg|webp)$/.test(type)) return;
		const picture = Buffer.from(await answer.arrayBuffer());
		if (picture.length > 0 && picture.length <= LOGO_MAX)
			logos.set(slug, `data:${type};base64,${picture.toString("base64")}`);
	} catch {
		// Without one the page shows its initial; the next look asks again.
	}
}
