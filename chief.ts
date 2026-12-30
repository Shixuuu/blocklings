// The Chief: a bot the person lets write to every other bot and manage them, group chat or not. Who is one is a row only
// the person's own page writes (`Hub.setChief`): no tool grants it, and nothing a bot may change holds it. What a Chief
// asks for is checked here again at each call, on the server (docs/design.md, "Chief").

import {
	type Ctx,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { BotCard } from "./contract.ts";
import { type App, type Bot, type Room, settingsOf } from "./model.ts";
import { showToBots } from "./network.ts";
import type { Snapshot, Store } from "./own.server.ts";
import { chatModel, isThere } from "./places.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

/** Makes a bot a Chief or no longer one, and lets the bots reach each other as that asks. */
export async function setChief(
	store: Reference<typeof Store>,
	{ id, on }: { readonly id: string; readonly on: boolean },
	ctx: ServerCtx,
): Promise<void> {
	await store.setChief({ id, on }, ctx);
	await showToBots(store, ctx);
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The one of `all` that `named` is the id or the name of. */
function oneOf<T extends { readonly id: string; readonly name: string }>(
	all: readonly T[],
	named: string,
	what: string,
): T {
	const byId = all.find(({ id }) => id === named);
	if (byId !== undefined) return byId;
	const found = all.filter(({ name }) => same(name, named));
	if (found.length === 1) return found[0]!;
	throw invalid("args", found.length === 0 ? `There is no such ${what}.` : `More than one ${what} has this name.`);
}

/** Another bot than `self`, by its id or name. */
export function otherBot({ bots }: Pick<Snapshot, "bots">, self: string, named: string): Bot {
	const bot = oneOf(bots, named, "bot");
	if (bot.id === self) throw invalid("args", "That is you. The person changes that in your settings.");
	return bot;
}

export const groupNamed = ({ rooms }: Pick<Snapshot, "rooms">, named: string): Room =>
	oneOf(rooms, named, "group chat");

/** By name alone: it is what the person reads when they are asked. */
export function appNamed({ apps }: Pick<Snapshot, "apps">, name: string): App {
	const found = apps.filter((app) => same(app.name, name));
	if (found.length === 1) return found[0]!;
	throw invalid("args", found.length === 0 ? "There is no such connector." : "More than one connector has this name.");
}

/** The bots `named` by id or name, each once. */
export const botsNamed = ({ bots }: Pick<Snapshot, "bots">, named: readonly string[]): string[] => [
	...new Set(named.map((one) => oneOf(bots, one, "bot").id)),
];

const STATES = { working: "working", "needs-you": "waiting", failed: "stuck", none: "idle" } as const;

/** Every bot as a Chief sees it. `ctx`: the server's. */
export async function cardsOf(all: Snapshot, self: string, ctx: ServerCtx): Promise<BotCard[]> {
	return Promise.all(
		all.bots.map(async (bot) => {
			const { id, session, name, purpose, own } = bot;
			const there = await isThere(session, ctx);
			const activity = there
				? (await ctx.get(Workspace, { workspace: session as WorkspaceId })).activity
				: undefined;
			const attention = activity === undefined ? "none" : (await until(activity, () => true, ctx)).attention;
			return {
				...{ id, session, name, purpose },
				you: id === self,
				chief: all.chiefs.includes(id),
				state: STATES[attention],
				model: there ? await chatModel(session, ctx) : null,
				settings: settingsOf(own, all.settings),
				routines: all.routines
					.filter((routine) => routine.bot === id)
					// A webhook's address is a key to it.
					.map(({ id: routine, title, on, nextAt, trigger }) => ({
						id: routine,
						title,
						on,
						nextAt,
						trigger: trigger.kind,
					})),
				groups: all.rooms
					.filter(({ members }) => members.some(({ bot: one }) => one === id))
					.map((room) => room.name),
				connectors: all.apps.filter(({ bots }) => bots.includes(id)).map((app) => app.name),
				sideChats: all.sides.filter((side) => side.bot === id).length,
			};
		}),
	);
}
