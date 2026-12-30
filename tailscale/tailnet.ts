// This Pi on the tailnet, as a loop that keeps it there until it is stopped. A Tailscale that already runs on this
// computer is asked to serve Pi; otherwise the plugin runs one of its own, as the person's own user and limited to
// Tailscale's servers and Pi (`confine.ts`). Either way Pi is offered with `tailscale serve`: over https, to devices of
// the tailnet alone, never to the internet. What goes wrong is told and tried again, so it heals when the network or
// the person puts it right.

import { type ChildProcess, spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { confined, NO_LIMIT } from "./confine.ts";
import type { Phase } from "./contract.ts";
import { ownCommand, programs, type Ran, type RunOptions, run } from "./install.ts";

export type Now = {
	readonly phase: Phase;
	/** More about it, in words. */
	readonly detail: string;
	/** The page the person has to open, on Tailscale's site. */
	readonly link: string;
	/** Pi's address there. */
	readonly origin: string;
};

export type Options = {
	/** Where its sign-in is kept: private. */
	readonly state: string;
	/** Where fetched programs go. */
	readonly cache: string;
	/** Pi's port on this computer. */
	readonly port: number;
	readonly tell: (now: Now) => void;
	/** Told once a Tailscale of the plugin's own has its place on a tailnet. */
	readonly joined?: () => void;
	/** How long the computer's own may take to start before the plugin runs one: 30 seconds unless said. */
	readonly startsWithin?: number;
	/** How often the plugin's own, waiting for a sign-in, looks whether the computer's has come up: 5 seconds. */
	readonly looksEvery?: number;
	/** A control server of one's own (Headscale) in place of Tailscale's: Pi is served over plain http there. */
	readonly server?: string;
	/** More TCP ports it may reach, for a control server beside it. */
	readonly ports?: readonly number[];
};

/** The reason to abort `stayOn` with when Pi is to give up its place on the tailnet too, its keys with it. */
export const LEAVE = Symbol("leave");

const DOWNLOADS = "https://tailscale.com/download";
const MACHINES = "https://login.tailscale.com/admin/machines";
const HTTPS = 443;
/** The ports `serve` is tried on where another program's page has the first. */
const SERVE_PORTS = [HTTPS, 8443, 10443] as const;
const LOOKS_EVERY = 10_000;
/** How long it may be silent before the network is asked whether it lets Tailscale through. */
const SILENT_FOR = 20_000;
/** How long the computer's own may take to start: after a boot, Pi is often up before it. */
const STARTS_WITHIN = 30_000;
const OWN_LOOKS_EVERY = 5000;
const FIRST_WAIT = 2000;
const LONGEST_WAIT = 60_000;

const WORKING: Now = { phase: "starting", detail: "", link: "", origin: "" };

/** What `tailscale status --json` says that matters here; a program's output, so read with care. */
export type Status = {
	readonly state: string;
	readonly signIn: string;
	readonly host: string;
	readonly online: boolean;
};

export function statusOf(output: string): Status {
	const said = JSON.parse(output) as {
		BackendState?: unknown;
		AuthURL?: unknown;
		Self?: { DNSName?: unknown; Online?: unknown };
	};
	const text = (value: unknown) => (typeof value === "string" ? value : "");
	const host = text(said.Self?.DNSName).replace(/\.$/, "").toLowerCase();
	return {
		state: text(said.BackendState),
		signIn: text(said.AuthURL),
		host: /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : "",
		online: said.Self?.Online === true,
	};
}

/** The first of `SERVE_PORTS` free for Pi in `serve status --json`'s answer: unused, or already Pi's. */
export function freePort(output: string, host: string, target: string): number | undefined {
	const said = JSON.parse(output || "{}") as {
		TCP?: Record<string, unknown> | null;
		Web?: Record<string, { Handlers?: Record<string, { Proxy?: unknown }> }> | null;
	};
	return SERVE_PORTS.find((port) => {
		if (said.TCP?.[port] === undefined) return true;
		const handlers = said.Web?.[`${host}:${port}`]?.Handlers ?? {};
		return Object.keys(handlers).length === 1 && handlers["/"]?.Proxy === target;
	});
}

/** The page of Tailscale's that a command's output asks the person to open. */
export function consentIn(output: string): string {
	return /https:\/\/login\.tailscale\.com\/[\w/?=&.%-]+/.exec(output)?.[0] ?? "";
}

/** Tailscale's last words, without its own hints on the command line. */
const wordsOf = ({ error, output }: Ran) => (error || output).split("\n").slice(-3).join(" ").slice(0, 400);

/** A failure whose words and page are for the person. */
class Told extends Error {
	readonly now: Now;
	constructor(detail: string, link = "") {
		super(detail);
		this.now = { phase: "failed", detail, link, origin: "" };
	}
}

/** Whether this network lets this computer talk to Tailscale; a word on why not. */
async function reach(signal: AbortSignal): Promise<string | undefined> {
	try {
		const wait = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
		await fetch("https://controlplane.tailscale.com/key?v=100", { signal: wait });
		return undefined;
	} catch (error) {
		return causeOf(error);
	}
}

const causeOf = (error: unknown): string => {
	const { cause, message } = error as { cause?: { code?: string }; message?: string };
	return cause?.code ?? message ?? String(error);
};

const BLOCKED =
	"This network doesn't let this computer reach Tailscale. Some schools and offices block it. It connects by itself " +
	"once the computer is on a network that allows it.";

/** Keeps Pi on the tailnet until `signal` aborts; then takes it off and resolves. */
export async function stayOn(options: Options, signal: AbortSignal): Promise<void> {
	let wait = FIRST_WAIT;
	while (!signal.aborted) {
		const began = Date.now();
		try {
			await once(options, signal);
		} catch (error) {
			if (signal.aborted) break;
			if (error instanceof Told) options.tell(error.now);
			else {
				const blocked = options.server === undefined && (await reach(signal)) !== undefined;
				const detail = blocked ? BLOCKED : error instanceof Error ? error.message : String(error);
				options.tell({ phase: "failed", detail, link: "", origin: "" });
			}
		}
		if (Date.now() - began > LONGEST_WAIT) wait = FIRST_WAIT;
		await sleep(wait, undefined, { signal }).catch(() => undefined);
		wait = Math.min(wait * 2, LONGEST_WAIT);
	}
}

async function once(options: Options, signal: AbortSignal): Promise<void> {
	options.tell(WORKING);
	const command = options.server === undefined ? await ownCommand() : undefined;
	if (command !== undefined) {
		const tailscale = commandOf(command, []);
		const now = await started(tailscale, options.startsWithin ?? STARTS_WITHIN, signal);
		if (now?.state === "Running") return withSystem(options, tailscale, now, signal);
	}
	if (process.platform !== "linux")
		throw new Told(
			"Install Tailscale on this computer and sign in there. Pi connects by itself once it runs.",
			DOWNLOADS,
		);
	return withOwn(options, command === undefined ? undefined : commandOf(command, []), signal);
}

/** Whether a Tailscale that answers so is on its way up by itself, with nothing for a person to do. */
export const isStarting = (state: string) => state === "" || state === "NoState" || state === "Starting";

/** The computer's own Tailscale's status, once it is past starting or has had its time to. */
async function started(tailscale: Tailscale, within: number, signal: AbortSignal): Promise<Status | undefined> {
	const until = Date.now() + within;
	for (;;) {
		const now = await statusNow(tailscale).catch(() => undefined);
		signal.throwIfAborted();
		if (now !== undefined && !isStarting(now.state)) return now;
		if (Date.now() >= until) return now;
		await sleep(Math.min(1000, within), undefined, { signal });
	}
}

type Tailscale = (args: readonly string[], options?: RunOptions) => Promise<Ran>;

const commandOf =
	(cli: string, before: readonly string[]): Tailscale =>
	(args, options) =>
		run(cli, [...before, ...args], options);

async function statusNow(tailscale: Tailscale): Promise<Status> {
	const answer = await tailscale(["status", "--json", "--peers=false"]);
	if (answer.code !== 0) throw new Error(wordsOf(answer));
	return statusOf(answer.output);
}

/** Has the computer's own Tailscale serve Pi, beside whatever else it serves, for as long as it runs. */
async function withSystem(options: Options, tailscale: Tailscale, now: Status, signal: AbortSignal): Promise<void> {
	const target = `http://127.0.0.1:${options.port}`;
	const served = await tailscale(["serve", "status", "--json"]);
	const port = freePort(served.code === 0 ? served.output : "", now.host, target);
	if (port === undefined)
		throw new Told("This computer's Tailscale already serves other pages on every port Pi could use.");
	await serve(options, tailscale, [`--https=${port}`, target], signal);
	try {
		await stay(options, tailscale, port === HTTPS ? now.host : `${now.host}:${port}`, signal);
	} finally {
		await tailscale(["serve", `--https=${port}`, "off"], { timeoutMs: 8000 }).catch(() => undefined);
	}
}

/**
 * Runs a Tailscale of the plugin's own, for this Pi alone. While it waits for a sign-in it gives way to the computer's
 * (`system`) as soon as that runs.
 */
async function withOwn(options: Options, system: Tailscale | undefined, signal: AbortSignal): Promise<void> {
	const fetching = (part: number) =>
		options.tell({ ...WORKING, phase: "installing", detail: part === 0 ? "" : `${Math.round(part * 100)}%` });
	let told = -1;
	const { cli, daemon } = await programs(
		options.cache,
		(part) => {
			const percent = Math.round(part * 100);
			if (percent !== told) fetching(part);
			told = percent;
		},
		signal,
	);
	options.tell(WORKING);
	await mkdir(options.state, { recursive: true, mode: 0o700 });
	await chmod(options.state, 0o700);
	// A socket's path may be 108 bytes at most, which a data folder's can pass.
	const place = await mkdtemp(join(process.env.XDG_RUNTIME_DIR ?? tmpdir(), "pi-ts-"));
	const socket = join(place, "s");
	const args = [
		"--tun=userspace-networking",
		`--statedir=${options.state}`,
		`--socket=${socket}`,
		"--no-logs-no-support",
	];
	const [first, ...rest] = confined([HTTPS, options.port, ...(options.ports ?? [])], [daemon, ...args]);
	const { PATH, HOME, LANG, TS_DEBUG_USE_DERP_HTTP } = process.env;
	const env = { PATH, HOME, LANG, ...(options.server === undefined ? {} : { TS_DEBUG_USE_DERP_HTTP }) };
	const child = spawn(first, rest, { stdio: ["ignore", "ignore", "pipe"], env });
	const ended = new AbortController();
	let last = "";
	child.stderr.on("data", (chunk: Buffer) => {
		last = (last + chunk.toString()).slice(-2000);
	});
	child.once("error", () => ended.abort());
	child.once("exit", () => ended.abort());
	const running = AbortSignal.any([signal, ended.signal]);
	const tailscale = commandOf(cli, [`--socket=${socket}`]);
	try {
		const host = await signedIn(options, tailscale, system, running);
		if (host === undefined) return;
		options.joined?.();
		await tailscale(["serve", "reset"], { signal: running });
		const target = `http://127.0.0.1:${options.port}`;
		const way = options.server === undefined ? `--https=${HTTPS}` : "--http=80";
		await serve(options, tailscale, [way, target], running);
		if (options.server === undefined) await certified(options, tailscale, host, place, running);
		await stay(options, tailscale, host, running);
	} catch (error) {
		if (signal.aborted || !ended.signal.aborted) throw error;
		if (child.exitCode === NO_LIMIT)
			throw new Told(
				"This computer's Linux can't keep Tailscale away from its other local programs (that needs 6.7 or newer " +
					"with Landlock). Install Tailscale itself and sign in there; Pi connects by itself once it runs.",
				DOWNLOADS,
			);
		throw new Error(`Tailscale ended: ${last.trim().split("\n").at(-1) ?? ""}`.slice(0, 400));
	} finally {
		if (signal.reason === LEAVE) await tailscale(["logout"], { timeoutMs: 10_000 }).catch(() => undefined);
		await stop(child);
		await rm(place, { recursive: true, force: true });
	}
}

/** Ends a program, by force if it takes its time. */
async function stop(child: ChildProcess): Promise<void> {
	if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
	const gone = new Promise((resolve) => child.once("exit", resolve));
	child.kill("SIGTERM");
	const force = setTimeout(() => child.kill("SIGKILL"), 4000);
	await gone;
	clearTimeout(force);
}

/**
 * Brings the plugin's own Tailscale up, showing the person the page to sign in on; answers its name, or nothing once
 * the computer's own (`system`) runs and this one isn't needed.
 */
async function signedIn(
	options: Options,
	tailscale: Tailscale,
	system: Tailscale | undefined,
	signal: AbortSignal,
): Promise<string | undefined> {
	const asked = new AbortController();
	const up = [
		...["up", "--reset", "--hostname=pi", "--accept-dns=false", "--accept-routes=false"],
		...(options.server === undefined ? [] : [`--login-server=${options.server}`]),
	];
	let failed: string | undefined;
	const bring = async () => {
		// It answers once it listens; `up` itself waits for the person, for as long as they take.
		while (!signal.aborted && (await statusNow(tailscale).catch(() => undefined)) === undefined) await sleep(200);
		const answer = await tailscale(up, { timeoutMs: 0, signal: AbortSignal.any([signal, asked.signal]) });
		if (answer.code !== 0) failed = wordsOf(answer);
	};
	const bringing = bring().catch((error: unknown) => {
		if (!asked.signal.aborted && !signal.aborted) failed = String(error);
	});
	try {
		let quiet = Date.now();
		let looked = Date.now();
		let shown = "";
		for (;;) {
			signal.throwIfAborted();
			if (failed !== undefined) throw new Error(failed);
			const now = await statusNow(tailscale).catch(() => undefined);
			if (now?.state === "Running" && now.host !== "") return now.host;
			if (system !== undefined && Date.now() - looked >= (options.looksEvery ?? OWN_LOOKS_EVERY)) {
				looked = Date.now();
				if ((await statusNow(system).catch(() => undefined))?.state === "Running") return undefined;
			}
			const from = new URL(options.server ?? "https://login.tailscale.com").origin;
			if (now?.state === "NeedsMachineAuth")
				options.tell({ ...WORKING, phase: "approve", link: options.server === undefined ? MACHINES : "" });
			else if (now?.signIn.startsWith(`${from}/`)) {
				if (now.signIn !== shown) options.tell({ ...WORKING, phase: "signIn", link: now.signIn });
				shown = now.signIn;
			} else if (Date.now() - quiet > SILENT_FOR) {
				quiet = Date.now();
				if (options.server === undefined && (await reach(signal)) !== undefined) throw new Told(BLOCKED);
			}
			await sleep(700, undefined, { signal });
		}
	} finally {
		asked.abort();
		await bringing;
	}
}

/** Offers Pi to the tailnet; where the tailnet has yet to allow it, shows the person Tailscale's page to do so. */
async function serve(
	options: Options,
	tailscale: Tailscale,
	what: readonly string[],
	signal: AbortSignal,
): Promise<void> {
	const listen = (text: string) => {
		const link = consentIn(text);
		if (link !== "") options.tell({ ...WORKING, phase: "https", link });
	};
	const answer = await tailscale(["serve", "--bg", "--yes", ...what], { timeoutMs: 0, signal, listen });
	if (answer.code === 0) return;
	const words = wordsOf(answer);
	if (/operator|access denied|permission/i.test(words))
		throw new Told(
			"This computer's Tailscale takes changes from an administrator only. Run this once in a terminal, then it " +
				`connects by itself: sudo tailscale set --operator=${process.env.USER ?? "$USER"}`,
		);
	throw new Error(words);
}

/** Has Tailscale fetch the address's certificate now, so the first device to open it doesn't wait or fail. */
async function certified(
	options: Options,
	tailscale: Tailscale,
	host: string,
	place: string,
	signal: AbortSignal,
): Promise<void> {
	options.tell({ ...WORKING, phase: "certificate" });
	const files = [`--cert-file=${join(place, "cert")}`, `--key-file=${join(place, "key")}`];
	const answer = await tailscale(["cert", ...files, host], { timeoutMs: 180_000, signal });
	if (answer.code !== 0) throw new Error(`Tailscale got no certificate for ${host}: ${wordsOf(answer)}`);
}

/** Tells that Pi is on and looks after it; returns once Tailscale is no longer connected. */
async function stay(options: Options, tailscale: Tailscale, host: string, signal: AbortSignal): Promise<void> {
	const origin = `${options.server === undefined ? "https" : "http"}://${host}`;
	let told: boolean | undefined;
	let missed = 0;
	for (;;) {
		const now = await statusNow(tailscale).catch(() => undefined);
		signal.throwIfAborted();
		missed = now === undefined ? missed + 1 : 0;
		if (missed > 2 || (now !== undefined && now.state !== "Running")) return;
		if (now !== undefined && now.online !== told) {
			told = now.online;
			const detail = now.online ? "" : "This computer can't reach Tailscale right now.";
			options.tell({ phase: "on", detail, link: "", origin });
		}
		await sleep(LOOKS_EVERY, undefined, { signal });
	}
}
