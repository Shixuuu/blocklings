// What the bots think with when nobody is there: every run that begins by itself goes by one list of models, whatever
// the bots talk with. The first is used; when its provider fails the next goes on, and after a rest all are tried once
// more. Plain data in and out.

import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";

/** What is used until a person chooses, of the providers connected: by a provider's own name or its maker's. */
export const WANTED = [
	{ provider: "opendesign", model: "deepseek-v4.1-flash-eco-1214", thinking: "medium" },
	{ provider: "OpenCode Go", model: "deepseek-v4.1-flash", thinking: "medium" },
] as const;
export const MODELS_MAX = 4;

/** Those of `WANTED` there are, in its order. */
export function chainAmong(rows: readonly ProviderRows[]): ModelChoice[] {
	return WANTED.flatMap(({ provider, model, thinking }) => {
		const named = (name: string) => name.toLowerCase() === provider.toLowerCase();
		const row = rows.findLast(
			({ name, providerName, models }) =>
				(named(name) || named(providerName)) &&
				models.some((one) => one.model === model && one.thinkingLevels.includes(thinking)),
		);
		return row === undefined ? [] : [{ provider: row.provider, model, thinking } as ModelChoice];
	});
}

/** Whether one of `rows` has the model of `choice`. */
export const isOffered = (rows: readonly ProviderRows[], { provider, model }: ModelChoice): boolean =>
	rows.some((row) => row.provider === provider && row.models.some((one) => one.model === model));

/** How a run stands with its models. */
export type Try = {
	/** The models it began with: a change meanwhile is for the next run. */
	readonly chain: readonly ModelChoice[];
	/** Counts on through both rounds. */
	readonly step: number;
	/** The providers there is no use in asking again now: an empty limit, a refused sign-in. */
	readonly spent: readonly string[];
};

const ROUNDS = 2;
/** Between the rounds: Pi has asked each provider several times within seconds by then. */
export const REST = 3 * 60_000;
/** A provider that failed is passed over so long by the runs that begin meanwhile. */
const PASSED_OVER = 15 * 60_000;
const PASSED_OVER_SPENT = 60 * 60_000;

const SPENT =
	/usage ?limit|quota|billing|balance|budget|credit|payment|unauthori[sz]ed|forbidden|api.?key|sign.?in|(?<![a-z0-9])40[123](?![a-z0-9])/i;
/** Whether a provider's words say that asking again soon is of no use. */
export const isSpent = (why: string): boolean => SPENT.test(why);
export const passedOver = (why: string): number => (isSpent(why) ? PASSED_OVER_SPENT : PASSED_OVER);

export const modelAt = ({ chain, step }: Try): ModelChoice => chain[step % chain.length]!;

/** Where a run begins: with the first provider that isn't passed over at `now`, else with the first. */
export function firstTry(
	chain: readonly ModelChoice[],
	resting: Readonly<Record<string, number>>,
	now: number,
): Try | undefined {
	if (chain.length === 0) return undefined;
	const step = chain.findIndex(({ provider }) => (resting[provider] ?? 0) <= now);
	return { chain, step: Math.max(0, step), spent: [] };
}

/** What comes after the model of `last` failed with the words `why`, and how long to rest first; `undefined`: nothing. */
export function nextTry(last: Try, why: string): { readonly try: Try; readonly rest: number } | undefined {
	const failed = modelAt(last).provider;
	const spent = isSpent(why) ? [...last.spent, failed] : last.spent;
	const { length } = last.chain;
	for (let step = last.step + 1; step < length * ROUNDS; step++) {
		const next = { ...last, step, spent };
		if (spent.includes(modelAt(next).provider)) continue;
		return { try: next, rest: Math.floor(step / length) > Math.floor(last.step / length) ? REST : 0 };
	}
	return undefined;
}
