// Where a bot's turn belongs. A bot has one chat; what it does there was begun by the person in that chat, by the
// person in a group chat, or by another bot. From that follows whether its answer is shown in a group chat, and in
// which (docs/design.md, "Rooms"). Plain data in and out.

import { lit, obj, type Static, str, union } from "@earendil-works/pi-roam/v1";
import type { Bot, Room, RoomMessage, Side } from "./model.ts";

/** What came into a run from outside the bot's own chat. */
export const Began = union([
	/** The person said it in a group chat. */
	obj({ kind: lit("room"), room: str() }),
	/** Another bot's session sent it. */
	obj({ kind: lit("bot"), session: str() }),
]);
export type Began = Static<typeof Began>;

type Groups = { readonly bots: readonly Bot[]; readonly rooms: readonly Room[]; readonly sides: readonly OfBot[] };
type OfBot = Pick<Side, "bot" | "session">;

/** The sessions a bot works in: its chat, its background work and, of `sides`, its own side chats. */
export const sessionsOf = (bot: Pick<Bot, "id" | "session" | "background">, sides: readonly OfBot[]): string[] => [
	...[bot.session, bot.background].filter((session) => session !== ""),
	...sides.filter((side) => side.bot === bot.id).map(({ session }) => session),
];

export const botAt = ({ bots, sides }: Pick<Groups, "bots" | "sides">, session: string): Bot | undefined =>
	bots.find((bot) => sessionsOf(bot, sides).includes(session));

/** The bot a workspace of a bot's is of, with the side chat it is; `undefined`: no bot's. */
export function chatAt<B extends Pick<Bot, "id" | "session" | "background" | "place">, S extends OfBot>(
	{ bots, sides }: { readonly bots: readonly B[]; readonly sides: readonly S[] },
	workspace: string,
): { readonly bot: B; readonly side: S | undefined } | undefined {
	const side = sides.find(({ session }) => session === workspace);
	const bot = bots.find((one) =>
		side === undefined ? [one.session, one.background, one.place].includes(workspace) : one.id === side.bot,
	);
	return bot === undefined ? undefined : { bot, side };
}

/** The rooms all of `ids` are in, the one last spoken in first. */
export function sharedRooms({ rooms }: Pick<Groups, "rooms">, ids: readonly string[]): Room[] {
	return rooms
		.filter(({ members }) => ids.every((id) => members.some(({ bot }) => bot === id)))
		.sort((a, b) => b.last.at - a.last.at);
}

/**
 * The room a run of `bot` belongs to, by all that came into it, oldest first; `""`: its own chat. The newest that leads
 * to a room counts: the person may add a word in the bot's own chat while it works for a group. `said`: the rooms'
 * messages, oldest first.
 */
export function placeOf(all: Groups, bot: string, began: readonly Began[], said: readonly RoomMessage[]): string {
	for (const from of began.toReversed()) {
		const room = from.kind === "room" ? from.room : askedIn(all, bot, from.session, said);
		if (sharedRooms(all, [bot]).some(({ id }) => id === room)) return room;
	}
	return "";
}

/** The room of the newest message session `session` sent `bot`; `""` when it answers what `bot` asked from its own chat. */
function askedIn(all: Groups, bot: string, session: string, said: readonly RoomMessage[]): string {
	const peer = botAt(all, session)?.id;
	const between = said
		.filter(({ from, to }) => (from === peer && to.includes(bot)) || (from === bot && to.includes(peer ?? "")))
		.sort((a, b) => a.at - b.at);
	const at = between.findLastIndex(({ from }) => from === peer);
	const [before, message] = [between[at - 1], between[at]];
	if (message === undefined) return "";
	return before?.from === bot && before.own ? "" : message.room;
}
