// The plans' models in a session: each kind's request code is its maker's own program, run by `PlanRuns`.

import { contribute, type defineFacet, type Provider } from "@earendil-works/pi-roam/v1";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { PLAN_KINDS } from "./contract.ts";
import { EFFORTS, PLANS, type PlanId } from "./model.ts";
import { PROGRAMS } from "./plan-program.ts";
import { PlanRuns } from "./plan-runs.ts";
import { blocklingsPlugin } from "./plugin.ts";

type Levels = Readonly<Record<string, string | null | undefined>>;

/** The program's word for a thinking level: the nearest it has, a harder one first. */
export function effortOf(levels: Levels | undefined, wanted: string | undefined): string {
	const has = EFFORTS.filter((effort) => typeof levels?.[effort] === "string");
	const from = (EFFORTS as readonly (string | undefined)[]).indexOf(wanted);
	return has.find((effort) => EFFORTS.indexOf(effort) >= from) ?? has.at(-1) ?? "";
}

type Facet = Parameters<Parameters<typeof defineFacet>[0]>[1];

/** A plan as pi-ai's provider. */
export function planProvider(plan: PlanId, runs: PlanRuns): Provider {
	type Asked = Parameters<Provider["streamSimple"]>;
	const ask = (model: Asked[0], { messages }: Asked[1], wanted: string | undefined, signal: AbortSignal | undefined) =>
		runs.stream({
			plan,
			model: model.id,
			effort: effortOf(model.thinkingLevelMap, wanted),
			messages,
			signal,
			message: {
				role: "assistant",
				content: [],
				api: model.api,
				provider: model.provider,
				model: model.id,
				usage: {
					input: 0,
					output: 0,
					cacheRead: 0,
					cacheWrite: 0,
					totalTokens: 0,
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
				},
				stopReason: "stop",
				timestamp: Date.now(),
			},
		});
	return {
		id: plan,
		name: PROGRAMS[plan].maker,
		// The program signs in by itself: there is nothing of it here.
		auth: { apiKey: { name: PROGRAMS[plan].program, resolve: async () => ({ auth: {} }) } },
		getModels: () => [],
		stream: (model, context, options) => ask(model, context, undefined, options?.signal),
		streamSimple: (model, context, options) => ask(model, context, options?.reasoning, options?.signal),
	};
}

/**
 * The kinds' request code, there from the facet's first moment: Pi gives a session its providers once and leaves out one
 * whose code isn't in yet, which after an update in the middle of a chat was all of these.
 */
export function contributePlans(host: Parameters<typeof contribute>[0], own: Facet): void {
	const runs = new PlanRuns();
	own.contribute(
		ModelProviderCode,
		PLANS.map((plan) => ({ kind: PLAN_KINDS[plan].name, load: async () => planProvider(plan, runs) })),
	);
	contribute(host, blocklingsPlugin.id("plan-runs"), (part) => {
		part.open(
			async () => runs,
			(opened) => opened.close(),
		);
	});
}
