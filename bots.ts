// Making and removing a bot on the server, for the page and for a bot that was told to.

import {
	type Ctx,
	epochNow,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { MarkEntry } from "./contract.ts";
import { dayOf, type Memory } from "./memory.ts";
import { type Bot, type BotOverrides, PIECES, settingsOf, TINTS } from "./model.ts";
import { showToBots } from "./network.ts";
import type { Computers, Snapshot, Store, Visuals } from "./own.server.ts";
import {
	chooseModel,
	defaultModel,
	isThere,
	makeBotPlace,
	makeBotSession,
	makeHome,
	removePlace,
	renamePlace,
	showToBot,
} from "./places.ts";
import { sendAsPlugin } from "./say.ts";
import type { TaskBookRef } from "./tasks/book.ts";
import { sessionsOf } from "./turns.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;
type StoreRef = Reference<typeof Store>;

const LANDED =
	"You were just made and this is the start of your chat with the person. They haven't written yet. Greet them in one " +
	"short line, then ask your first question about how you should work. One question only.";

export type NewBot = Pick<Bot, "name" | "piece" | "tint" | "purpose"> & {
	readonly own?: BotOverrides;
	/** What it thinks with while neither its settings, the section nor Pi names a model. */
	readonly model?: ModelChoice | null;
};

export async function makeBot(
	{ store, memory }: { readonly store: StoreRef; readonly memory: Memory },
	{ name, piece, tint, purpose, own = {}, model }: NewBot,
	by: PersonId,
	ctx: ServerCtx,
): Promise<Bot> {
	const home = await homeOf(store, by, ctx);
	const id = uuidv7();
	const slug = await memory.addBot(name, purpose);
	const createdAt = epochNow();
	const place = await makeBotPlace({ home, bot: id, name, person: by }, ctx);
	try {
		await showToBot(place, new Set(), ctx);
		const { settings, chiefs } = await store.read({}, ctx);
		const session = await makeBotSession(
			{ place, name, model: settingsOf(own, settings).model, otherwise: model ?? null, bot: id },
			ctx,
		);
		const look = { id, name, slug, piece, tint, purpose };
		const made: Bot = { ...look, place, session, background: "", computer: "", own, createdAt };
		await store.putBot(made, ctx);
		// A Chief reaches it from the start.
		if (chiefs.length > 0) await showToBots(store, ctx);
		return made;
	} catch (error) {
		// No half-made bot stays behind.
		await removePlace(place, ctx);
		await memory.archiveBot(slug, dayOf(new Date()));
		throw error;
	}
}

/** Changes a bot, those left out kept; its settings (`own`) are replaced whole. */
export async function changeBot(
	store: StoreRef,
	bot: Bot,
	set: Partial<Pick<Bot, "name" | "piece" | "tint" | "purpose" | "own">>,
	ctx: ServerCtx,
): Promise<void> {
	await store.patchBot({ id: bot.id, set }, ctx);
	if (set.name !== undefined && set.name !== bot.name)
		for (const workspace of [bot.place, bot.session]) await renamePlace(workspace, set.name, ctx);
	if (set.own !== undefined && !sameModel(set.own.model, bot.own.model))
		await think({ ...bot, own: set.own }, await store.read({}, ctx), ctx);
}

export const sameModel = (a: ModelChoice | null | undefined, b: ModelChoice | null | undefined) =>
	JSON.stringify(a) === JSON.stringify(b);

/** Has a bot think with the model its settings name now (none: Pi's own), in its chats and its routines. */
export async function think(bot: Bot, all: Snapshot, ctx: ServerCtx): Promise<void> {
	const model = settingsOf(bot.own, all.settings).model ?? (await defaultModel(all.home, ctx));
	if (model === null) return;
	for (const session of sessionsOf(bot, all.sides)) await chooseModel(session, model, ctx);
}

/** Has a bot just made write first; once, however often it is asked. `ctx`: the server's. */
export async function greet({ id, name, session }: Bot, ctx: ServerCtx): Promise<void> {
	const entry = { kind: MarkEntry.kind, data: { text: `${name} landed` } };
	await sendAsPlugin({ session, text: LANDED, requestId: `${id}:landed`, entry }, ctx);
}

/** Removes a bot, its chat with what it showed there, its places in rooms and its computer; its memory goes to `_archive/`. */
export async function removeBot(
	{
		store,
		memory,
		computers,
		visuals,
		tasks,
	}: {
		readonly store: StoreRef;
		readonly memory: Memory;
		readonly computers: Reference<typeof Computers>;
		readonly visuals: Reference<typeof Visuals>;
		readonly tasks: TaskBookRef;
	},
	bot: Bot,
	ctx: ServerCtx,
): Promise<void> {
	if (bot.computer !== "") await computers.reset({ bot: bot.id }, ctx);
	await removePlace(bot.place, ctx);
	await visuals.dropBot({ bot: bot.id }, ctx);
	await tasks.dropBot({ bot: bot.id }, ctx);
	await memory.archiveBot(bot.slug, dayOf(new Date()));
	await store.dropBot({ id: bot.id }, ctx);
	await showToBots(store, ctx);
}

/** A look no bot has yet, or the one worn least lately. */
export function freshLook(bots: readonly Pick<Bot, "piece" | "tint">[]): Pick<Bot, "piece" | "tint"> {
	const count = bots.length;
	const piece = PIECES.find((one) => !bots.some((bot) => bot.piece === one)) ?? PIECES[count % PIECES.length]!;
	const tint = TINTS.find((one) => !bots.some((bot) => bot.tint === one)) ?? TINTS[count % TINTS.length]!;
	return { piece, tint };
}

/** The Blocklings place, made when there is none (or the person deleted it). */
export async function homeOf(store: StoreRef, person: PersonId, ctx: ServerCtx): Promise<string> {
	const { home } = await store.read({}, ctx);
	if (await isThere(home, ctx)) return home;
	const made = await makeHome(person, ctx);
	await store.putHome({ workspace: made }, ctx);
	return made;
}
