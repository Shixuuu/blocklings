// A run's models on the server: what it begins with, and who goes on when a provider fails. The run stays in its
// session, so the next model sees what was done already.

import {
	type Ctx,
	type EpochMs,
	epochNow,
	type PiRoamPrincipal,
	sleep,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import type { Bot, Run } from "../model.ts";
import { chatModel, chooseModel, endOf } from "../places.ts";
import { sendAsPlugin } from "../say.ts";
import type { AutoBookRef } from "./book.ts";
import { chainAmong, firstTry, isOffered, modelAt, nextTry, passedOver } from "./chain.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

/** How long a look at the providers' lists may hold the other runs up. */
const MODELS_WITHIN = 3000;
/** A run waits so long for a provider that doesn't tell its models; then it takes those that did. */
const LISTS_WITHIN = 60_000;

/**
 * The models a run of `bot` goes by: its routine's own, then those of every run. One no provider offers any more is left
 * out, as a session refuses it. `undefined`: the providers haven't told theirs yet; `"gone"`: none of them is offered.
 */
async function chainFor(
	auto: AutoBookRef,
	bot: Bot,
	run: Run,
	ctx: ServerCtx,
): Promise<ModelChoice[] | "gone" | undefined> {
	const own = auto.routineModels.value[run.routine];
	const { models } = auto.settings.value;
	const wanted = (rows: readonly ProviderRows[]) => {
		const shared = models ?? chainAmong(rows);
		if (own === undefined) return [...shared];
		return [own, ...shared.filter(({ provider, model }) => provider !== own.provider || model !== own.model)];
	};
	const list = await ctx.get(SessionModels, { workspace: bot.session as WorkspaceId, agents: "own" });
	const now = await list.list!({}, ctx);
	const sure = wanted(now);
	// What a person chose needs no other provider's list.
	if (models !== null && sure.every((choice) => isOffered(now, choice))) return sure;
	const came = await Promise.race([
		until(list.complete, (complete) => complete, ctx).then(() => true),
		sleep(MODELS_WITHIN, ctx).then(() => false),
	]);
	if (!came && epochNow() - run.at < LISTS_WITHIN) return undefined;
	const rows = await list.list!({}, ctx);
	const all = wanted(rows);
	const there = all.filter((choice) => isOffered(rows, choice));
	// Never the bot's own model in their place: it may cost more.
	return there.length === 0 && all.length > 0 ? "gone" : there;
}

/** The model a run begins with, noted down; `null`: what its bot talks with; `undefined`: not known yet; `"gone"`. */
export async function begin(
	auto: AutoBookRef,
	bot: Bot,
	run: Run,
	ctx: ServerCtx,
): Promise<ModelChoice | "gone" | null | undefined> {
	const chain = await chainFor(auto, bot, run, ctx);
	if (chain === undefined || chain === "gone") return chain;
	const first = firstTry(chain, auto.resting.value, Date.now());
	if (first === undefined) return chatModel(bot.session, ctx);
	const trying = { chain, step: first.step, spent: [], at: epochNow(), rests: null };
	await auto.put({ run: run.id, trying }, ctx);
	return modelAt(first);
}

/** Has the next model go on with a run whose session ended without an answer; why not, when none does. */
export async function goOn(auto: AutoBookRef, session: string, run: Run, ctx: ServerCtx): Promise<string | undefined> {
	const end = await endOf(session, ctx);
	// Someone stopped it, or it had nothing to say: no provider's fault.
	if (end?.kind !== "failed") return end?.kind === "stopped" ? "It was stopped." : "It stopped without an answer.";
	const why = end.detail || end.reason;
	const now = epochNow();
	const trying = auto.tries.value[run.id];
	if (trying === undefined) return why;
	const { provider, model } = modelAt(trying);
	await auto.failed({ provider, until: now + passedOver(why) }, ctx);
	const next = nextTry(trying, why);
	console.warn(
		`blocklings: ${model} failed "${run.title}" (${next === undefined ? "the last" : "the next goes on"}): ${why}`,
	);
	if (next === undefined) return `No model could do it. The last said: ${why}`;
	const rests = next.rest === 0 ? null : ((now + next.rest) as EpochMs);
	const chain = [...trying.chain];
	const after = { chain, step: next.try.step, spent: [...next.try.spent], at: now, rests };
	await auto.put({ run: run.id, trying: after }, ctx);
	if (rests === null) await ask(session, run, after, ctx);
	return undefined;
}

/** Whether a run rests between two models; once that is over the next is asked. */
export async function rests(auto: AutoBookRef, session: string, run: Run, ctx: ServerCtx): Promise<boolean> {
	const trying = auto.tries.value[run.id];
	if (trying === undefined || trying.rests === null) return false;
	const now = epochNow();
	if (trying.rests > now) return true;
	const after = { ...trying, chain: [...trying.chain], spent: [...trying.spent], at: now, rests: null };
	await auto.put({ run: run.id, trying: after }, ctx);
	await ask(session, run, after, ctx);
	return true;
}

type Asked = { readonly chain: readonly ModelChoice[]; readonly step: number; readonly spent: readonly string[] };
async function ask(session: string, run: Run, trying: Asked, ctx: ServerCtx): Promise<void> {
	await chooseModel(session, modelAt(trying), ctx);
	const text =
		"The model that worked on this was cut off by its provider, and you go on in its place. What stands above is done: " +
		"look at what was sent, written or changed already and don't do it again. Do the rest, then end with finish.";
	await sendAsPlugin({ session, text, requestId: `${run.id}:try:${trying.step}`, name: run.title }, ctx);
}
