// Side chats: sessions of a bot's own beside its one main chat, each for one matter. A settled one is summed up by a
// model of its own, the bot decides with its main model what of that goes into its memory, and the chat is put away.
// Both steps run in a session made for them and removed after. Each is a row's state, so a restart goes on where it was,
// and one that fails leaves the chat open with the reason (docs/design.md, "Side chats").

import {
	type Ctx,
	contribute,
	epochNow,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	sleep,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { dayOf } from "./memory.ts";
import type { Bot, Side } from "./model.ts";
import { type Snapshot, Store } from "./own.server.ts";
import { archivePlace, chatModel, isThere, makeBotSession, removePlace, whyStopped } from "./places.ts";
import { blocklingsPlugin } from "./plugin.ts";
import { sendAsPlugin } from "./say.ts";
import { type ChatEntry, chatText, fileText, isSpoken, SUMMARY_MAX, sumUpText } from "./side-words.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;
type StoreRef = Reference<typeof Store>;

/** What sums side chats up: this model of this provider, thinking this hard, whatever the bots think with. */
export const SCRIBE = { providerName: "OpenCode Go", model: "hy4", thinking: "high" } as const;
/** A side chat's name until its first message gives it one. */
export const UNNAMED = "Side chat";
/** More at once than anyone follows; each may keep a process awake. */
const OPEN_MAX = 20;

const TICK = 2000;
/** How long a step's session may look idle first: its input may not have started a turn yet. */
const SETTLE = 15_000;
const LONGEST = 15 * 60_000;
const MODELS_WITHIN = 20_000;
const REST_WITHIN = 2000;
const PAGE = 100;

/** The model that sums up, among those a bot may use; else why there is none. */
export function scribeAmong(rows: readonly ProviderRows[]): ModelChoice | string {
	const provider = rows.findLast(({ providerName }) => providerName === SCRIBE.providerName);
	if (provider === undefined) return `${SCRIBE.providerName} isn't connected, and its Hy4 sums side chats up.`;
	const model = provider.models.find((one) => one.model === SCRIBE.model);
	if (model === undefined) return `${SCRIBE.providerName} offers no Hy4 now, which sums side chats up.`;
	if (!model.thinkingLevels.includes(SCRIBE.thinking)) return `Hy4 can't think on "${SCRIBE.thinking}" now.`;
	return { provider: provider.provider, model: model.model, thinking: SCRIBE.thinking };
}

async function scribe(session: string, ctx: ServerCtx): Promise<ModelChoice> {
	// A test has a model of its own here, and not the internet's.
	const standIn = process.env.BLOCKLINGS_SCRIBE;
	if (standIn !== undefined) return JSON.parse(standIn) as ModelChoice;
	const list = await ctx.get(SessionModels, { workspace: session as WorkspaceId, agents: "own" });
	const came = await Promise.race([
		until(list.complete, (complete) => complete, ctx).then(() => true),
		sleep(MODELS_WITHIN, ctx).then(() => false),
	]);
	if (!came) throw new Error("The list of models didn't come.");
	const found = scribeAmong(await list.list!({ query: SCRIBE.model }, ctx));
	if (typeof found === "string") throw new Error(found);
	return found;
}

export async function makeSide(store: StoreRef, bot: Bot, ctx: ServerCtx): Promise<Side> {
	const { sides } = await store.read({}, ctx);
	if (sides.filter((side) => side.bot === bot.id).length >= OPEN_MAX)
		throw invalid("args", `${bot.name} has ${OPEN_MAX} side chats open. Settle some first.`);
	const make = {
		place: bot.place,
		name: UNNAMED,
		bot: bot.id,
		model: await chatModel(bot.session, ctx),
		unnamed: true,
	};
	const side: Side = {
		id: uuidv7(),
		bot: bot.id,
		session: await makeBotSession(make, ctx),
		title: UNNAMED,
		state: "open",
		helper: "",
		summary: "",
		trouble: "",
		outcome: "",
		createdAt: epochNow(),
		startedAt: null,
		settledAt: null,
	};
	await store.putSide(side, ctx);
	return side;
}

/** Begins to settle a side chat; whether it is gone at once, as one nobody wrote in is. `ctx`: the server's. */
export async function settleSide(store: StoreRef, id: string, ctx: ServerCtx): Promise<boolean> {
	const side = await openSide(store, id, ctx);
	// Settled from two devices, or pressed twice.
	if (side.state !== "open") return false;
	if (!(await isThere(side.session, ctx))) {
		await store.dropSide({ id }, ctx);
		return true;
	}
	const { info, activity } = await ctx.get(Workspace, { workspace: side.session as WorkspaceId });
	const rests = ({ attention }: { readonly attention: string }) =>
		attention !== "working" && attention !== "needs-you";
	// Pi says a moment late that an answer the person sees was the end of it.
	const rested = await Promise.race([
		until(activity!, rests, ctx).then(() => true),
		sleep(REST_WITHIN, ctx).then(() => false),
	]);
	if (!rested)
		throw invalid("args", "The bot is still at work in this side chat. Let it finish or stop it, then settle.");
	if (!isSpoken(await pageOf(side.session, 1, ctx))) {
		await removePlace(side.session, ctx);
		await store.dropSide({ id }, ctx);
		return true;
	}
	const title = info.value.name.slice(0, 200) || UNNAMED;
	const set = { state: "summing", title, helper: "", summary: "", trouble: "", startedAt: null } as const;
	await store.patchSide({ id, from: "open", set }, ctx);
	return false;
}

/** Puts a side chat away as it is, nothing of it kept in memory. */
export async function leaveSide(store: StoreRef, id: string, ctx: ServerCtx): Promise<void> {
	const side = await openSide(store, id, ctx);
	if (side.state !== "open") throw invalid("args", "This side chat is being settled.");
	await putAway(store, side, "Put away without saving anything.", ctx);
}

async function openSide(store: StoreRef, id: string, ctx: ServerCtx): Promise<Side> {
	const side = (await store.read({}, ctx)).sides.find((other) => other.id === id);
	if (side === undefined) throw invalid("args", "This side chat is settled already.");
	return side;
}

/** Archived rather than removed: a person can restore it in Pi. */
async function putAway(store: StoreRef, side: Side, outcome: string, ctx: ServerCtx): Promise<void> {
	const named = (await isThere(side.session, ctx))
		? (await ctx.get(Workspace, { workspace: side.session as WorkspaceId })).info.value.name.slice(0, 200)
		: "";
	await archivePlace(side.session, ctx);
	const done = { state: "settled", helper: "", summary: "", trouble: "", settledAt: epochNow() } as const;
	await store.patchSide({ id: side.id, set: { ...done, title: named || side.title, outcome } }, ctx);
}

export function serveSides(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, blocklingsPlugin.id("sides"), (self) => {
		const store = self.get(Store, {});
		const runtime = self.registry(ServerRuntime);
		self.onLive(async (live) => {
			while (!live.abortSignal?.aborted) {
				try {
					await runtime.value.host.root(async (ctx) => {
						const all = await store.read({}, ctx);
						const going = all.sides.filter(({ state }) => state === "summing" || state === "filing");
						// One that waits for something holds up no other.
						await Promise.all(going.map((side) => goOn(store, all, side, ctx)));
					}, live);
				} catch (error) {
					if (live.abortSignal?.aborted) return;
					console.warn("blocklings: side chats:", error);
				}
				try {
					await sleep(TICK, live);
				} catch {
					return;
				}
			}
		});
		return {};
	});
}

/** Takes a side chat that is being settled a step further. */
async function goOn(store: StoreRef, all: Snapshot, side: Side, ctx: ServerCtx): Promise<void> {
	const bot = all.bots.find(({ id }) => id === side.bot);
	if (bot === undefined) return;
	try {
		if (side.helper === "") return await start(store, bot, side, ctx);
		const answer = await answerOf(side, ctx);
		if (answer === undefined) return;
		if (side.state === "summing") {
			const summary = answer.slice(0, SUMMARY_MAX);
			await store.patchSide({ id: side.id, set: { state: "filing", summary, helper: "", startedAt: null } }, ctx);
		} else await putAway(store, side, answer.slice(0, 1000), ctx);
		await removePlace(side.helper, ctx);
	} catch (error) {
		// Pi stops: it goes on from here when it is back.
		if (ctx.abortSignal?.aborted) throw error;
		const why = error instanceof Error ? error.message : String(error);
		console.warn(`blocklings: a side chat wasn't settled (${side.state}):`, error);
		const trouble = `${side.state === "summing" ? "It wasn't summed up" : "Nothing was saved"}: ${why}`.slice(
			0,
			1000,
		);
		await store.patchSide({ id: side.id, set: { state: "open", helper: "", startedAt: null, trouble } }, ctx);
		if (side.helper !== "") await removePlace(side.helper, ctx);
	}
}

async function start(store: StoreRef, bot: Bot, side: Side, ctx: ServerCtx): Promise<void> {
	const about = { bot: bot.name, title: side.title, day: dayOf(new Date(side.createdAt)) };
	const sums = side.state === "summing";
	const model = sums ? await scribe(bot.session, ctx) : await chatModel(bot.session, ctx);
	const text = sums
		? sumUpText(about, chatText(await entriesOf(side.session, ctx), bot.name))
		: fileText(about, side.summary);
	const name = `${sums ? "Summing up" : "Filing"}: ${side.title}`.slice(0, 200);
	const helper = await makeBotSession({ place: bot.place, name, bot: bot.id, model }, ctx);
	// Known as this step's before it says a word: what it may use follows from that (`Role`).
	await store.patchSide({ id: side.id, set: { helper, startedAt: epochNow() } }, ctx);
	await sendAsPlugin({ session: helper, text, requestId: `${helper}:ask` }, ctx);
}

/** What a step's session answered; `undefined`: it is still at it. */
async function answerOf({ helper, startedAt }: Side, ctx: ServerCtx): Promise<string | undefined> {
	if (!(await isThere(helper, ctx))) throw new Error("Its session was removed.");
	const since = epochNow() - (startedAt ?? 0);
	const control = await ctx.get(SessionControl, { session: helper as SessionId });
	const { state, answers } = await control.answer({}, ctx);
	if (state === "working") {
		if (since < LONGEST) return undefined;
		await control.stop({}, ctx);
		throw new Error("It took too long.");
	}
	const text = answers.at(-1)?.text.trim() ?? "";
	if (text !== "") return text;
	if (since < SETTLE) return undefined;
	throw new Error((await whyStopped(helper, ctx)) || "It stopped without an answer.");
}

async function pageOf(session: string, minEntry: number, ctx: ServerCtx): Promise<ChatEntry[]> {
	const chat = await ctx.get(AgentConversation, { session: session as SessionId, conversation: ROOT_MAIN });
	const read = withTicks(chat, "read");
	if (read === undefined) throw new Error("The chat can't be read.");
	const query = { minEntry: minEntry as never, order: "ascending", limit: PAGE } as const;
	// Durable's entries, sent as plain data.
	return (await read.entries(query, ctx)).items as ChatEntry[];
}

async function entriesOf(session: string, ctx: ServerCtx): Promise<ChatEntry[]> {
	const all: ChatEntry[] = [];
	for (;;) {
		const page = await pageOf(session, (all.at(-1)?.id ?? 0) + 1, ctx);
		if (page.length === 0) return all;
		all.push(...page);
	}
}
