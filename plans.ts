// Claude and Google on a person's own plan: each maker's program on this machine, installed by its maker's installer
// and signed in by its own flow (the person's browser, and the code it shows them). No token of theirs is read or
// kept here: the program keeps its sign-in itself. Connected, a plan is a model provider in the Blocklings place.

import { type ChildProcess, spawn } from "node:child_process";
import { readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import {
	arr,
	BACKGROUND_CONTEXT,
	type Ctx,
	type EpochMs,
	epochNow,
	type FacetHost,
	invalid,
	map,
	obj,
	type PiRoamPrincipal,
	str,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	DEFAULT_PROMPT_CACHE,
	type ModelProviderInfo,
	type ModelsRefreshedAt,
	PromptCache,
} from "@earendil-works/pi-roam/v1/providers";
import { makeThing, ServerRuntime, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { modelDefinition, modelRows, setPromptCache } from "@earendil-works/pi-roam/v1/server/providers";
import { PLAN_KINDS } from "./contract.ts";
import { dataFolder, type Ran, run } from "./engine.ts";
import { PLANS, type PlanId, PlanModel, type PlanState } from "./model.ts";
import { showToBots } from "./network.ts";
import { Plans, Store } from "./own.server.ts";
import { antigravityModels, claudeModels, definitionOf, infoOf } from "./plan-models.ts";
import { cliEnv, findCli, PROGRAMS } from "./plan-program.ts";
import { blocklingsPlugin } from "./plugin.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

/** The plans connected, by their provider's thing, with the models last listed. */
const Kept = blocklingsPlugin.document("plans", {
	version: 1,
	schema: obj({ things: map(str()), models: map(arr(PlanModel)) }),
	initial: () => ({ things: {}, models: {} }),
	persist: true,
	checkpointWhen: () => true,
});

type Way = "plan" | "key";
/** What each program is asked beside a chat. */
const ASKS: Readonly<
	Record<
		PlanId,
		{
			readonly installer: string;
			readonly signIn: (way: Way) => readonly string[];
			readonly status: readonly string[];
			/** The plan by its status, in words; `undefined`: signed out. */
			readonly plan: (told: Ran) => string | undefined;
			readonly models: (command: string) => Promise<PlanModel[]>;
		}
	>
> = {
	claude: {
		installer: "https://claude.ai/install.sh",
		signIn: (way) => ["auth", "login", way === "key" ? "--console" : "--claudeai"],
		status: ["auth", "status"],
		plan: ({ code, output }) => {
			if (code !== 0) return undefined;
			const { subscriptionType } = JSON.parse(output.toString()) as { subscriptionType?: string | null };
			return typeof subscriptionType === "string" && subscriptionType !== ""
				? `${subscriptionType[0]!.toUpperCase()}${subscriptionType.slice(1)} plan`
				: "Paid by use, with an API key";
		},
		models: listClaude,
	},
	antigravity: {
		installer: "https://antigravity.google/cli/install.sh",
		signIn: () => ["login", "--no-browser"],
		status: ["login", "--status"],
		plan: ({ code }) => (code === 0 ? "Google plan" : undefined),
		models: async (command) => {
			const { code, output, error } = await ask(command, ["models"]);
			if (code !== 0) throw new Error(error || "Antigravity listed no models.");
			return antigravityModels(output.toString());
		},
	},
};

const ask = (command: string, args: readonly string[]) =>
	run(command, args, { timeoutMs: 45_000, env: cliEnv() as Record<string, string> });

/** Claude Code lists its models in its answer to a print session's first message, before any question of a model. */
async function listClaude(command: string): Promise<PlanModel[]> {
	const streams = ["--input-format", "stream-json", "--output-format", "stream-json", "--verbose"];
	const bare = ["--tools", "", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence"];
	const child = spawn(command, ["--print", ...streams, ...bare], {
		cwd: tmpdir(),
		env: cliEnv(),
		stdio: ["pipe", "pipe", "ignore"],
		timeout: 45_000,
		killSignal: "SIGKILL",
	});
	child.stdin.on("error", () => undefined);
	const failed = new Promise<never>((_resolve, reject) => {
		child.once("error", reject);
	});
	const listed = async () => {
		child.stdin.write(
			`${JSON.stringify({ type: "control_request", request_id: "models", request: { subtype: "initialize" } })}\n`,
		);
		for await (const line of createInterface({ input: child.stdout })) {
			const told = line.startsWith("{") ? JSON.parse(line) : {};
			const models = told.response?.response?.models;
			if (Array.isArray(models)) return claudeModels(models);
		}
		throw new Error("Claude Code listed no models.");
	};
	try {
		return await Promise.race([listed(), failed]);
	} finally {
		child.kill();
	}
}

/** A sign-in under way in its program. */
type SignIn = { readonly child: ChildProcess; stopped: boolean };

const SIGN_IN_LASTS = 15 * 60_000;
const INSTALL_LASTS = 10 * 60_000;
/** A chat's folder nobody went on with for so long goes; its bot still has the chat itself. */
const CHAT_LASTS = 30 * 24 * 3_600_000;

const FRESH: PlanState = { on: false, program: "unknown", doing: "nothing", link: "", detail: "", problem: "" };

export function servePlans(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Plans, (_params, self) => {
		const store = self.get(Store, {});
		const runtime = self.registry(ServerRuntime);
		const kept = self.document(Kept);
		const now = self.writable<Record<PlanId, PlanState>>({ claude: FRESH, antigravity: FRESH });
		const refreshed = self.writable<Partial<Record<PlanId, EpochMs>>>({});
		const signIns = new Map<PlanId, SignIn>();
		const root = <T>(work: (ctx: ServerCtx) => Promise<T>) => runtime.value.host.root(work, BACKGROUND_CONTEXT);
		const set = (plan: PlanId, change: Partial<PlanState>) =>
			now.set({ ...now.value, [plan]: { ...now.value[plan], ...change } });

		/** Looks how a plan's program stands; its path once it is signed in. */
		const look = async (plan: PlanId): Promise<string | undefined> => {
			const command = await findCli(plan);
			if (command === undefined) {
				set(plan, { program: "missing", detail: "" });
				return undefined;
			}
			const detail = ASKS[plan].plan(await ask(command, ASKS[plan].status));
			set(plan, { program: detail === undefined ? "signedOut" : "ready", detail: detail ?? "" });
			return detail === undefined ? undefined : command;
		};

		const list = async (plan: PlanId, command: string): Promise<void> => {
			const models = await ASKS[plan].models(command);
			if (models.length === 0) throw new Error(`${PROGRAMS[plan].program} offers no models on this plan.`);
			await self.tx(async (tx) => {
				(await tx.draft(kept)).models[plan] = models;
			}, BACKGROUND_CONTEXT);
			refreshed.set({ ...refreshed.value, [plan]: epochNow() });
		};

		const install = async (plan: PlanId): Promise<void> => {
			const { installer } = ASKS[plan];
			const { program } = PROGRAMS[plan];
			if (process.platform === "win32")
				throw new Error(`Install ${program} yourself first, as its maker says, then press Connect again.`);
			set(plan, { doing: "installing" });
			// The maker's own installer, as its page says to run it.
			const script = `set -o pipefail; curl -fsSL ${installer} | bash`;
			const { code, error } = await run("bash", ["-c", script], { timeoutMs: INSTALL_LASTS });
			if (code !== 0 || (await findCli(plan)) === undefined)
				throw new Error(`${program} couldn’t be installed: ${lastLine(error) || "its installer stopped."}`);
		};

		/** Has the program sign in: it says where, the person comes back with a code. `false`: they stopped. */
		const signIn = async (plan: PlanId, command: string, way: Way): Promise<boolean> => {
			set(plan, { doing: "signingIn", link: "" });
			const child = spawn(command, ASKS[plan].signIn(way), {
				// The browser is the person's, not this machine's.
				env: { ...cliEnv(), BROWSER: "true" },
				stdio: ["pipe", "pipe", "pipe"],
				timeout: SIGN_IN_LASTS,
				killSignal: "SIGKILL",
			});
			const mine: SignIn = { child, stopped: false };
			signIns.set(plan, mine);
			child.stdin.on("error", () => undefined);
			let said = "";
			const hear = (chunk: Buffer) => {
				said = `${said}${chunk}`.slice(-20_000);
				const link = /https:\/\/\S+(?=\s)/.exec(said)?.[0];
				if (link !== undefined && now.value[plan].link === "") set(plan, { link });
				// It asks again after a code it can't use.
				const again = lastLine(said).split("> ").at(-1) ?? "";
				if (/full code|invalid|try again/i.test(again)) set(plan, { problem: again });
			};
			child.stdout.on("data", hear);
			child.stderr.on("data", hear);
			const code = await new Promise<number>((resolve, reject) => {
				child.once("error", reject);
				child.once("close", (ended) => resolve(ended ?? 1));
			}).finally(() => signIns.delete(plan));
			set(plan, { link: "" });
			if (mine.stopped) {
				set(plan, { problem: "" });
				return false;
			}
			if (code !== 0) throw new Error(lastLine(said) || "The sign-in didn’t finish. Try again.");
			return true;
		};

		/** The plan as a model provider in the Blocklings place, shown to every bot. */
		const offer = async (plan: PlanId): Promise<void> => {
			await root(async (ctx) => {
				if (kept.value.things[plan] === undefined) {
					const { home } = await store.read({}, ctx);
					const by = { kind: "plugin", plugin: blocklingsPlugin.name } as const;
					// By its key it is the same provider when it is connected again: bots have their model back.
					const make = { workspace: home as WorkspaceId, name: PROGRAMS[plan].maker, input: {}, by, key: plan };
					const { thing } = await makeThing(await ctx.get(Things, {}), PLAN_KINDS[plan], make, ctx);
					await self.tx(async (tx) => {
						(await tx.draft(kept)).things[plan] = thing;
					}, ctx);
				}
				await showToBots(store, ctx);
			});
			set(plan, { on: true });
		};

		const connect = async (plan: PlanId, way: Way, again: boolean): Promise<void> => {
			let ready = await look(plan);
			if (ready === undefined || again) {
				if (now.value[plan].program === "missing") {
					await install(plan);
					ready = await look(plan);
				}
				if (ready === undefined || again) {
					const command = await findCli(plan);
					if (command === undefined || !(await signIn(plan, command, way))) return;
					ready = await look(plan);
				}
			}
			if (ready === undefined) throw new Error("The sign-in didn’t finish. Try again.");
			set(plan, { doing: "finishing", problem: "" });
			await list(plan, ready);
			await offer(plan);
		};

		self.open(
			async () => {
				for (const plan of PLANS) {
					if (kept.value.things[plan] === undefined) continue;
					set(plan, { on: true });
					void look(plan).catch(() => undefined);
				}
				void sweepChats().catch((error: unknown) => console.warn("blocklings: old chats weren't cleared:", error));
			},
			() => {
				for (const signingIn of signIns.values()) {
					signingIn.stopped = true;
					signingIn.child.kill();
				}
			},
		);

		const refresh = async (plan: PlanId): Promise<void> => {
			const command = await look(plan);
			const { maker } = PROGRAMS[plan];
			if (command === undefined) throw invalid("args", `${maker} is signed out. Connect it again under Connectors.`);
			await list(plan, command);
		};
		const infosOf = (plan: PlanId) =>
			modelRows(
				self,
				self.derive([kept], ([{ models }]) => (models[plan] ?? []).map(infoOf)),
			);

		return {
			states: self.derive([now], ([all]) => all),
			claude: infosOf("claude"),
			antigravity: infosOf("antigravity"),
			refreshedAt: self.derive([refreshed, kept], ([at, { models }]) =>
				Object.fromEntries(
					PLANS.map((plan): [PlanId, ModelsRefreshedAt] => {
						const last = at[plan];
						if (last !== undefined) return [plan, { kind: "refreshed", at: last }];
						return [plan, { kind: models[plan] === undefined ? "none" : "never" }];
					}),
				),
			),
			look: async () => {
				await Promise.all(
					PLANS.filter((plan) => now.value[plan].doing === "nothing").map((plan) =>
						look(plan).catch((error: unknown) => set(plan, { problem: wordsOf(error) })),
					),
				);
				return null;
			},
			connect: async ({ plan, way, again }) => {
				if (now.value[plan].doing !== "nothing") return null;
				set(plan, { doing: "finishing", problem: "", link: "" });
				// Not waited for: the page follows how it goes.
				void connect(plan, way, again)
					.catch((error: unknown) => set(plan, { problem: wordsOf(error) }))
					.finally(() => set(plan, { doing: "nothing", link: "" }));
				return null;
			},
			code: async ({ plan, code }) => {
				const signingIn = signIns.get(plan);
				if (signingIn === undefined) throw invalid("args", "This sign-in ended. Start it again.");
				set(plan, { problem: "" });
				signingIn.child.stdin?.write(`${code.trim()}\n`);
				return null;
			},
			cancel: async ({ plan }) => {
				const signingIn = signIns.get(plan);
				if (signingIn === undefined) return null;
				signingIn.stopped = true;
				signingIn.child.kill();
				return null;
			},
			disconnect: async ({ plan }, ctx) => {
				const thing = kept.value.things[plan];
				if (thing !== undefined) await (await ctx.get(Things, {})).remove({ thing: thing as ThingId }, ctx);
				return null;
			},
			gone: async ({ plan, thing }, ctx) => {
				if (kept.value.things[plan] !== thing) return null;
				await self.tx(async (tx) => {
					delete (await tx.draft(kept)).things[plan];
				}, ctx);
				set(plan, { on: false });
				return null;
			},
			refresh: async ({ plan }) => {
				await refresh(plan);
				return null;
			},
			definition: async ({ plan, model }) => {
				const found = kept.value.models[plan]?.find(({ id }) => id === model);
				return found === undefined ? null : modelDefinition(definitionOf(plan, found) as never);
			},
		};
	});

	for (const plan of PLANS) servePlanKind(host, plan);
}

function servePlanKind(host: FacetHost<PiRoamPrincipal>, plan: PlanId): void {
	const Kind = PLAN_KINDS[plan];
	const PromptCacheValue = blocklingsPlugin.thingValue(Kind, `${plan}-prompt-cache`, {
		version: 1,
		schema: PromptCache,
		empty: DEFAULT_PROMPT_CACHE,
	});
	thingServer(host, Kind, {
		policy: { restrict: {} },
		values: [PromptCacheValue],
		implement: ({ thing, self }) => {
			const plans = self.get(Plans, {});
			const promptCache = PromptCacheValue.at(self, thing);
			return {
				info: self.derive(
					[plans.states],
					([states]): ModelProviderInfo => ({
						providerType: plan as ModelProviderInfo["providerType"],
						providerName: PROGRAMS[plan].maker,
						method: "oauth",
						status: ["signedOut", "missing"].includes(states[plan]?.program ?? "") ? "signInAgain" : "signedIn",
						catalog: { kind: "listed" },
					}),
				),
				models: self.list("models", plans[plan]).value,
				// The program is signed in by itself; Pi only wants to hear that there is something to ask with.
				authorize: async () => ({ auth: { apiKey: "signed-in-by-itself" }, source: PROGRAMS[plan].program }),
				signInAgain: async () => {
					throw invalid("args", `${PROGRAMS[plan].maker} signs in under Bots, Connectors.`);
				},
				modelsRefreshedAt: self.derive([plans.refreshedAt], ([at]) => at[plan] ?? { kind: "none" }),
				refreshModels: (_args, ctx) => plans.refresh({ plan }, ctx),
				promptCache: promptCache.value,
				setPromptCache: (change, ctx) => setPromptCache(promptCache, change, ctx),
			};
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(Plans, {})).gone({ plan, thing }, ctx);
		},
	});
}

/** How a session gets a plan's model. */
export const PLAN_DEFINITIONS = PLANS.map((plan) => ({
	kind: PLAN_KINDS[plan].name,
	definition: async (_thing: unknown, model: string, ctx: ServerCtx) =>
		((await (await ctx.get(Plans, {})).definition({ plan, model }, ctx)) ?? undefined) as never,
}));

const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 400);
const lastLine = (text: string) =>
	text
		.trim()
		.split("\n")
		.at(-1)!
		.replace(/^error: /i, "")
		.trim();

/** Clears what the programs' chats left behind (`plan-runs.ts`), once nobody went on with them for long. */
async function sweepChats(): Promise<void> {
	const [seen, chats] = [join(dataFolder(), "plans", "seen"), join(dataFolder(), "plans", "chats")];
	const inside = (folder: string) => readdir(folder).catch(() => [] as string[]);
	const used = new Set<string>();
	for (const name of await inside(seen)) {
		const path = join(seen, name);
		if (Date.now() - (await stat(path)).mtimeMs > CHAT_LASTS) await rm(path, { force: true });
		else used.add((JSON.parse(await readFile(path, "utf8")) as { folder: string }).folder);
	}
	for (const name of await inside(chats)) {
		const path = join(chats, name);
		const old = Date.now() - (await stat(path)).mtimeMs > CHAT_LASTS;
		if (old && !used.has(path)) await rm(path, { recursive: true, force: true });
	}
}
