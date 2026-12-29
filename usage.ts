// What the connected providers say of the person's limits. Claude and Google are asked through their maker's own
// program, as for everything else (`plans.ts`). The others are asked at the address their maker's own programs ask, with
// the sign-in Pi keeps for them, which goes to that maker alone and is neither kept nor shown here. A provider that has
// no way to tell is listed as such.

import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline";
import {
	BACKGROUND_CONTEXT,
	type Ctx,
	type EpochMs,
	epochNow,
	type FacetHost,
	NO_KIND,
	type PiRoamPrincipal,
	ThingsList,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ModelProvider, type RequestAuth } from "@earendil-works/pi-roam/v1/providers";
import { ServerRuntime, thingAs } from "@earendil-works/pi-roam/v1/server";
import { run } from "./engine.ts";
import type { PlanId, ProviderUsage, UsageLimit } from "./model.ts";
import { Store, Usage } from "./own.server.ts";
import { cliEnv, findCli } from "./plan-program.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;
type Told = { readonly plan: string; readonly limits: readonly UsageLimit[] };
type Json = Readonly<Record<string, unknown>>;

/** Asked again no sooner, unless a person presses Refresh. */
const FRESH = 4 * 60_000;
/** A press asks again no sooner: two devices refreshing at once are one question. */
const PRESSED = 5000;
const ANSWER_LASTS = 20_000;
const AFTER_START = 15_000;

const sub = (value: unknown): Json => (typeof value === "object" && value !== null ? (value as Json) : {});
const word = (value: unknown) => (typeof value === "string" ? value : "");
const list = (value: unknown): readonly Json[] => (Array.isArray(value) ? value.map(sub) : []);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A moment as a maker writes it: ISO text, or seconds or milliseconds since 1970. */
function momentOf(value: unknown): EpochMs | null {
	const at = typeof value === "number" ? (value > 1e11 ? value : value * 1000) : Date.parse(word(value));
	return Number.isFinite(at) && at > 0 ? (Math.round(at) as EpochMs) : null;
}

/** A limit by how much of it is used, in percent; `undefined`: the maker didn't say. */
function limitOf(name: string, used: unknown, resets: unknown, whose = ""): UsageLimit | undefined {
	if (typeof used !== "number" || !Number.isFinite(used)) return undefined;
	return { whose, name, left: Math.min(100, Math.max(0, Math.round(100 - used))), resetsAt: momentOf(resets) };
}
const said = (limits: readonly (UsageLimit | undefined)[]) => limits.filter((limit) => limit !== undefined);

/** "5 hours", "Week", for a window so many seconds long. */
function windowName(seconds: unknown): string {
	const hours = typeof seconds === "number" ? seconds / 3600 : 0;
	if (hours <= 0) return "Limit";
	if (hours < 48) return hours === 1 ? "Hour" : `${Math.round(hours)} hours`;
	const days = Math.round(hours / 24);
	return days === 7 ? "Week" : days >= 28 && days <= 31 ? "Month" : `${days} days`;
}

/** Claude Code's answer to `get_usage`. */
export function claudeUsage(answer: unknown): Told {
	const { subscription_type: plan, rate_limits } = sub(answer);
	const limits = sub(rate_limits);
	const window = (name: string, value: unknown, whose = "") =>
		limitOf(name, sub(value).utilization, sub(value).resets_at, whose);
	return {
		plan: word(plan) === "" ? "" : `${capital(word(plan))} plan`,
		limits: said([
			window("5 hours", limits.five_hour),
			window("Week", limits.seven_day),
			window("Week", limits.seven_day_opus, "Opus"),
			window("Week", limits.seven_day_sonnet, "Sonnet"),
		]),
	};
}

/** What `agy usage --json` prints. */
export function antigravityUsage(answer: unknown): Told {
	const names: Readonly<Record<string, string>> = { "5h": "5 hours", weekly: "Week" };
	const groups = list(sub(sub(sub(answer).command).data).groups);
	return {
		plan: "",
		limits: groups.flatMap((group) => {
			// "Claude and GPT Models" beside "Gemini Models": whose limit it is, only where there are several.
			const whose = groups.length < 2 ? "" : word(group.name).replace(/ models$/i, "");
			const buckets = list(group.buckets).filter(({ disabled }) => disabled !== true);
			return said(
				buckets
					.toSorted((a, b) => Number(b.window === "5h") - Number(a.window === "5h"))
					.map(({ window, remaining_fraction: left, reset_time }) => {
						const name = names[word(window)] ?? word(window);
						return limitOf(name, typeof left === "number" ? 100 - left * 100 : left, reset_time, whose);
					}),
			);
		}),
	};
}

/** ChatGPT's own account of a plan's Codex limits. */
export function chatgptUsage(answer: unknown): Told {
	const { plan_type: plan, rate_limit } = sub(answer);
	const window = (value: unknown) => {
		const { used_percent, reset_at, limit_window_seconds } = sub(value);
		return limitOf(windowName(limit_window_seconds), used_percent, reset_at);
	};
	return {
		plan: word(plan) === "" ? "" : `${capital(word(plan))} plan`,
		limits: said([window(sub(rate_limit).primary_window), window(sub(rate_limit).secondary_window)]),
	};
}

/** What Grok's own program is told of a plan's credits. */
export function grokUsage(answer: unknown): Told {
	const { config, subscriptionTier } = sub(answer);
	const { creditUsagePercent, currentPeriod, billingPeriodStart, billingPeriodEnd, ...rest } = sub(config);
	const { start = billingPeriodStart, end = billingPeriodEnd } = sub(currentPeriod);
	const [from, to] = [momentOf(start), momentOf(end)];
	const name = from === null || to === null ? "Credits" : windowName((to - from) / 1000);
	// A period begun and nothing used yet: the number is left out.
	const used = creditUsagePercent ?? (currentPeriod === undefined ? undefined : 0);
	return { plan: word(rest.subscriptionTier) || word(subscriptionTier), limits: said([limitOf(name, used, end)]) };
}

/** OpenCode Go's limits. */
export function openCodeUsage(answer: unknown): Told {
	const usage = sub(sub(answer).usage);
	const window = (name: string, value: unknown) => {
		const { percent, usagePercent = percent, resetInSec, resetsAt } = sub(value);
		const resets = typeof resetInSec === "number" ? Date.now() + resetInSec * 1000 : resetsAt;
		return limitOf(name, usagePercent, resets);
	};
	return {
		plan: "",
		limits: said([window("5 hours", usage.rolling), window("Week", usage.weekly), window("Month", usage.monthly)]),
	};
}

/** Claude Code answers this by itself, before any question of a model. */
async function askClaude(command: string): Promise<Told> {
	const streams = ["--input-format", "stream-json", "--output-format", "stream-json", "--verbose"];
	const bare = ["--tools", "", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence"];
	const child = spawn(command, ["--print", ...streams, ...bare], {
		cwd: tmpdir(),
		env: cliEnv(),
		stdio: ["pipe", "pipe", "ignore"],
		timeout: ANSWER_LASTS,
		killSignal: "SIGKILL",
	});
	child.stdin.on("error", () => undefined);
	const failed = new Promise<never>((_resolve, reject) => {
		child.once("error", reject);
	});
	const answered = async () => {
		const request = { subtype: "get_usage", skip_behaviors: true };
		child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: "usage", request })}\n`);
		for await (const line of createInterface({ input: child.stdout })) {
			const { type, response } = sub(line.startsWith("{") ? JSON.parse(line) : undefined);
			if (type !== "control_response") continue;
			if (sub(response).subtype !== "success") throw new Error("Claude Code couldn’t say.");
			return claudeUsage(sub(response).response);
		}
		throw new Error("Claude Code didn’t answer.");
	};
	try {
		return await Promise.race([answered(), failed]);
	} finally {
		child.kill();
	}
}

async function askAntigravity(command: string): Promise<Told> {
	const env = cliEnv() as Record<string, string>;
	const { code, output, error } = await run(command, ["usage", "--json"], { timeoutMs: ANSWER_LASTS, env });
	if (code !== 0) throw new Error(error.split("\n").at(-1) || "Antigravity couldn’t say.");
	return antigravityUsage(JSON.parse(output.toString("utf8")));
}

const PROGRAMS_ASKED: Readonly<Record<PlanId, (command: string) => Promise<Told>>> = {
	claude: askClaude,
	antigravity: askAntigravity,
};

type Asked = {
	readonly url: string;
	readonly headers?: (key: string) => Readonly<Record<string, string>>;
	readonly read: (answer: unknown) => Told;
};
/** By pi-ai's name for the provider: where its maker's own programs ask, with the same sign-in. */
const ADDRESSES: Readonly<Record<string, Asked>> = {
	"openai-codex": {
		url: "https://chatgpt.com/backend-api/wham/usage",
		headers: (key): Readonly<Record<string, string>> => {
			const account = accountIn(key);
			return account === "" ? {} : { "ChatGPT-Account-Id": account };
		},
		read: chatgptUsage,
	},
	xai: {
		url: "https://cli-chat-proxy.grok.com/v1/billing?format=credits",
		headers: () => ({ "x-xai-token-auth": "xai-grok-cli" }),
		read: grokUsage,
	},
	"opencode-go": { url: "https://opencode.ai/zen/go/v1/usage", read: openCodeUsage },
};

/** The account a ChatGPT sign-in is for, as its token says. */
function accountIn(token: string): string {
	try {
		const claims = sub(JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")));
		return word(sub(claims["https://api.openai.com/auth"]).chatgpt_account_id);
	} catch {
		return "";
	}
}

async function askAddress({ url, headers, read }: Asked, { auth }: RequestAuth): Promise<Told> {
	const key = auth.apiKey ?? "";
	const answer = await fetch(url, {
		headers: { Accept: "application/json", Authorization: `Bearer ${key}`, ...headers?.(key) },
		redirect: "error",
		signal: AbortSignal.timeout(ANSWER_LASTS),
	});
	if (answer.status === 401 || answer.status === 403) throw new Error("It didn’t take the sign-in for this.");
	if (!answer.ok) throw new Error(`It answered ${answer.status}.`);
	return read(await answer.json());
}

export function serveUsage(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Usage, (_params, self) => {
		const store = self.get(Store, {});
		const runtime = self.registry(ServerRuntime);
		const provider = thingAs(self, ModelProvider);
		const all = self.writable<readonly ProviderUsage[]>([]);
		const busy = self.writable(false);
		let looking: Promise<void> | undefined;
		let lookedAt = 0;

		/** The model providers in the Blocklings place and above it, each once. */
		const connected = async (ctx: ServerCtx) => {
			const { home } = await store.read({}, ctx);
			if (home === "") return [];
			const workspace = home as WorkspaceId;
			const found = new Map<string, string>();
			for (const from of ["here", "above"] as const) {
				const things = await ctx.get(ThingsList, { workspace, kind: NO_KIND, from });
				const { rows } = await until(things.list, () => true, ctx);
				for (const row of rows) if (row.implements === ModelProvider.name) found.set(row.thing, row.name);
			}
			return Promise.all(
				[...found].map(async ([thing, name]) => {
					const held = await provider({ workspace, thing: thing as never }, ctx);
					const info = await until(held.info, () => true, ctx);
					return { id: thing, name, info, held };
				}),
			);
		};

		const ask = async (
			{ id, name, info, held }: Awaited<ReturnType<typeof connected>>[number],
			ctx: ServerCtx,
		): Promise<ProviderUsage> => {
			const before = all.value.find((other) => other.id === id);
			const kept = { id, name, plan: before?.plan ?? "", limits: before?.limits ?? [], at: before?.at ?? null };
			const type: string = info.providerType;
			const program = type === "claude" || type === "antigravity" ? type : undefined;
			const address = ADDRESSES[type];
			// An API key at xAI is paid by use, with no limit of a plan's.
			const silent = program === undefined && (address === undefined || (type === "xai" && info.method !== "oauth"));
			if (silent) return { ...kept, state: "silent", problem: "" };
			try {
				let told: Told;
				if (program !== undefined) {
					const command = await findCli(program);
					if (command === undefined) throw new Error("Its program isn’t on this computer any more.");
					told = await PROGRAMS_ASKED[program](command);
				} else told = await askAddress(address!, await held.authorize!({}, ctx));
				if (told.limits.length === 0)
					return { ...kept, ...told, limits: [], state: "silent", problem: "", at: null };
				return { ...kept, plan: told.plan, limits: [...told.limits], state: "told", problem: "", at: epochNow() };
			} catch (error) {
				const problem = (error instanceof Error ? error.message : String(error)).slice(0, 200);
				console.warn(`blocklings: ${name} didn't tell its limits: ${problem}`);
				return { ...kept, state: "failed", problem };
			}
		};

		const look = async (ctx: ServerCtx) => {
			busy.set(true);
			try {
				const there = await connected(ctx);
				const now = await Promise.all(there.map((one) => ask(one, ctx)));
				const order = ["told", "failed", "silent"];
				all.set(
					now.toSorted((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.name.localeCompare(b.name)),
				);
				lookedAt = Date.now();
			} finally {
				busy.set(false);
			}
		};

		const lookOnce = () => {
			looking ??= runtime.value.host.root(look, BACKGROUND_CONTEXT).finally(() => {
				looking = undefined;
			});
			return looking;
		};
		/** Once as Pi starts, so whoever asks first is answered at once. */
		let first: NodeJS.Timeout | undefined;
		self.open(
			async () => {
				first = setTimeout(() => void lookOnce().catch(() => undefined), AFTER_START);
			},
			() => clearTimeout(first),
		);

		return {
			all: self.derive([all], ([now]) => [...now]),
			busy: self.derive([busy], ([now]) => now),
			look: async ({ now }) => {
				if (looking === undefined && Date.now() - lookedAt < (now ? PRESSED : FRESH)) return null;
				await lookOnce();
				return null;
			},
		};
	});
}
