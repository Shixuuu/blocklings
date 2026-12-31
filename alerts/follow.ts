// The watch over Pi for each person with a device: what they may see, read as them, turned into messages for their
// devices. It stands only while there is a device to tell.

import {
	type Context,
	type Ctx,
	contribute,
	type FacetHost,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Reference,
	RequestInbox,
	SelectionList,
	type SessionId,
	sleep,
} from "@earendil-works/pi-roam/v1";
import { callerKey, OwnerAccess, ServerRuntime, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { ReadAt, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import type { ComputerState } from "../contract.ts";
import type { Bot, Room, Side, Space } from "../model.ts";
import { Computers, type Snapshot, Spaces, Store } from "../own.server.ts";
import { blocklingsPlugin } from "../plugin.ts";
import { TaskBook } from "../tasks/book.ts";
import { boardStands } from "../tasks/widget.ts";
import { chatAt } from "../turns.ts";
import { type Stands, WidgetNews } from "../widgets/news.ts";
import { WidgetBook } from "../widgets/serve.ts";
import { Looking, type Message } from "./contract.ts";
import { faceOf } from "./faces.ts";
import { type Source, Watcher } from "./news.ts";
import { AlertBook, type Kept, wantsOf } from "./store.ts";
import { push, wire } from "./webpush.ts";
import { plain } from "./words.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;
type Row = Reference<typeof SelectionList>["list"]["value"]["rows"][number];
type Ask = Awaited<ReturnType<Reference<typeof RequestInbox>["page"]>>["rows"][number];

const TICK = 1000;
/** After a failure, before the watch begins again. */
const REST = 10_000;

/** Every session a person sees, the ones used last first: the list a watch reads holds its first page. */
const Sessions = blocklingsPlugin.selection("alert-sessions", {
	kinds: [SessionWorkspace],
	depth: "everything",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** Sends `message` to `devices`, forgetting those that are gone. */
export async function tell(
	book: Reference<typeof AlertBook>,
	devices: readonly Kept[],
	message: Message,
	ctx: Context,
): Promise<void> {
	if (devices.length === 0) return;
	const keys = await book.keys({}, ctx);
	const topic = "widgets" in message ? "widgets" : "seen" in message ? message.seen : message.tag;
	await Promise.all(
		devices.map(async (device) => {
			const sent = await push(wire(message, device.kind), device, keys, topic, ctx.abortSignal);
			if (sent.kind === "gone") await book.drop({ id: device.id }, ctx);
			else await book.trouble({ id: device.id, why: sent.kind === "failed" ? sent.why : "" }, ctx);
		}),
	);
}

export function serveFollowing(host: FacetHost<PiRoamPrincipal>): void {
	serveSelections(host, [Sessions]);
	contribute(host, blocklingsPlugin.id("alerts-watch"), (self) => {
		const book = self.get(AlertBook, {});
		const store = self.get(Store, {});
		const computers = self.get(Computers, {});
		const widgets = self.get(WidgetBook, {});
		const spaces = self.liveQuery(self.get(Spaces, {}).rows.all, {}, { first: 500 });
		const boards = self.get(TaskBook, {});
		const tasks = self.liveQuery(boards.tasks.all, {}, { first: 500 });
		const goals = self.liveQuery(boards.goals.all, {}, { first: 200 });
		const runtime = self.registry(ServerRuntime);
		/** What every person's pages show now. */
		const looking = self.derive([host.references(Looking)], ([references]) =>
			references.flatMap(({ params, principal }) =>
				principal?.kind === "person" ? [{ person: principal.person, at: params.at }] : [],
			),
		);

		/** Follows `person` until they have no device left or `end`. */
		const follow = async (person: string, end: Context): Promise<void> => {
			const mine = () => book.devices.value.filter((device) => device.person === person);
			const principal: PiRoamPrincipal = { kind: "person", person: person as PersonId, name: "" };
			const asServer = <T>(work: (ctx: ServerCtx) => Promise<T>) => runtime.value.host.root(work, end);
			await runtime.value.host.root(
				async (ctx) => {
					const list = await ctx.get(SelectionList, {
						screen: blocklingsPlugin.id("alerts"),
						selection: Sessions.name,
						workspace: PI_WORKSPACE,
					});
					const inbox = await ctx.get(RequestInbox, {});
					const signIns = await ctx.get(MySignIns, {});
					const owner = await ctx.get(OwnerAccess, { callerKey: callerKey(principal) });
					const sessions = await list.list.watch(ctx);
					const signed = await signIns.list.watch(ctx);
					const revision = await inbox.revision.watch(ctx);
					for (const watch of [sessions, signed, revision]) watch.start(async () => {});
					const watcher = new Watcher();
					const news = new Map<string, WidgetNews>();
					const began = Date.now();
					let asks: readonly Ask[] = [];
					let read: string | undefined;
					while (mine().length > 0) {
						// A phone that was signed out hears nothing more.
						if (!signed.value.moreAfter) {
							const still = new Set<string>(signed.value.rows.map(({ signIn }) => signIn));
							for (const { id, signIn } of mine())
								if (signIn !== "" && !still.has(signIn)) await book.drop({ id }, ctx);
						}
						if (read !== revision.value) {
							const now = revision.value;
							asks = (await inbox.page({ limit: 50, closed: false }, ctx)).rows;
							read = now;
						}
						// The bots are the owners' alone.
						const all = owner.owner.value ? await asServer((root) => store.read({}, root)) : undefined;
						const rows = sessions.value.rows;
						const stand = { rows, asks, all, computers: all === undefined ? {} : computers.states.value, began };
						const eyes = looking.value.filter((one) => one.person === person).map(({ at }) => at);
						const wants = wantsOf(book.wants.value, person);
						const { tell: due, clear } = watcher.look(sourcesOf(stand), eyes, Date.now(), wants);
						for (const source of due) {
							const message = await asServer((root) => messageOf(source, stand, store, root));
							if (message !== undefined) await tell(book, mine(), message, ctx);
						}
						// A browser has to show something for every message, a phone's app has not.
						const quiet = mine().filter(({ kind }) => kind === "android");
						for (const tag of clear) await tell(book, quiet, { seen: tag }, ctx);
						if (all !== undefined) {
							const now = widgetStands(asks, computers.states.value, spaces.value.rows);
							const board = boardStands(tasks.value.rows, goals.value.rows);
							const stands = { ...now, spaces: `${now.spaces}|${board}` };
							for (const [hash, { person: whose, device }] of Object.entries(widgets.keys.value)) {
								const phone = quiet.find(({ id }) => whose === person && id === device);
								if (phone === undefined) continue;
								const one = news.get(hash) ?? new WidgetNews();
								news.set(hash, one);
								const kinds = one.look(stands, widgets.asked.value[hash] ?? {}, Date.now());
								if (kinds.length > 0) await tell(book, [phone], { widgets: kinds }, ctx);
							}
						}
						await sleep(TICK, ctx);
					}
				},
				end,
				{ principal },
			);
		};

		self.onLive(async (live) => {
			const followed = new Map<string, Promise<void>>();
			while (!live.abortSignal?.aborted) {
				for (const { person } of book.devices.value) {
					if (followed.has(person)) continue;
					const watch = follow(person, live)
						.catch(async (error: unknown) => {
							if (live.abortSignal?.aborted) return;
							console.warn("blocklings: the watch for notifications ended:", error);
							await sleep(REST, live);
						})
						.catch(() => undefined)
						.finally(() => followed.delete(person));
					followed.set(person, watch);
				}
				try {
					await sleep(TICK, live);
				} catch {
					break;
				}
			}
			await Promise.allSettled(followed.values());
		});
		return {};
	});
}

type Stand = {
	readonly rows: readonly Row[];
	readonly asks: readonly Ask[];
	/** The bots; `undefined`: not this person's to see. */
	readonly all: Snapshot | undefined;
	readonly computers: Readonly<Record<string, ComputerState>>;
	/** When the watch began: what is older is no news, also of a session that enters the list later. */
	readonly began: number;
};

const FAILED = "failed:";
const ROOM = "room:";
const ASK = "ask:";
const COMPUTER = "computer:";

function sourcesOf({ rows, asks, all, computers, began }: Stand): Source[] {
	const sources: Source[] = [];
	for (const row of rows) {
		const id = row.row as string;
		const chat = chatIn(id, all);
		// What a bot does in the background, and to settle a side chat, is told of elsewhere.
		if (chat === undefined && isBots(row, all)) continue;
		const about = chat === undefined ? "sessions" : "bots";
		const places = chat === undefined ? [id] : [chat.path, id];
		const answered = Number(row.summary?.answeredAt ?? 0);
		const seen = Math.max(Number(row.marks[ReadAt.name] ?? 0), began);
		sources.push({ tag: id, about, mark: answered, seen, places });
		if (row.attention === "failed")
			sources.push({ tag: FAILED + id, about, mark: 1, seen: row.touchedAt < began ? 1 : 0, places });
	}
	for (const ask of asks) {
		if (!ask.canAnswer || ask.youAnswered) continue;
		const home = placeOf(ask, all);
		const places = [ask.request, ask.workspace, ...(home === undefined ? [] : [home.path])];
		sources.push({ tag: ASK + ask.request, about: "asks", mark: 1, seen: 0, places });
	}
	for (const room of all?.rooms ?? [])
		sources.push({ tag: ROOM + room.id, about: "bots", mark: room.told, seen: 0, places: [roomPath(room)] });
	for (const bot of all?.bots ?? [])
		if ((computers[bot.id]?.asks ?? "") !== "")
			sources.push({ tag: COMPUTER + bot.id, about: "asks", mark: 1, seen: 0, places: [chatPath(bot)] });
	return sources;
}

/** What the widgets would show, as one text a kind: another text is news. */
function widgetStands(
	asks: readonly Ask[],
	computers: Readonly<Record<string, ComputerState>>,
	spaces: readonly Space[],
): Stands {
	const waiting = asks.filter(({ canAnswer, youAnswered }) => canAnswer && !youAnswered).map(({ request }) => request);
	const overs = Object.values(computers).flatMap(({ bot, asks: why }) => (why === "" ? [] : [bot]));
	return {
		inbox: [...waiting, ...overs].join(),
		spaces: spaces.map(({ id, version, freshAt }) => `${id}:${version}:${freshAt}`).join(),
	};
}

async function messageOf(
	{ tag }: Source,
	{ rows, asks, all, computers }: Stand,
	store: Reference<typeof Store>,
	ctx: ServerCtx,
): Promise<Message | undefined> {
	if (tag.startsWith(ROOM)) {
		const room = all?.rooms.find((other) => ROOM + other.id === tag);
		if (room === undefined) return undefined;
		const [last] = await store.said({ room: room.id, after: room.told - 1 }, ctx);
		if (last === undefined) return undefined;
		const bot = all?.bots.find((other) => other.id === last.from);
		const body = `${last.name}: ${plain(last.text)}`;
		return { title: room.name, body, tag, path: roomPath(room) + APP, ...faceIn(bot) };
	}
	if (tag.startsWith(COMPUTER)) {
		const bot = all?.bots.find((other) => COMPUTER + other.id === tag);
		if (bot === undefined) return undefined;
		const body = plain(computers[bot.id]?.asks ?? "") || "Asks you to take over its computer.";
		return { title: bot.name, body, tag, path: chatPath(bot) + APP, urgent: true, ...faceIn(bot) };
	}
	if (tag.startsWith(ASK)) {
		const ask = asks.find((other) => ASK + other.request === tag);
		if (ask === undefined) return undefined;
		const home = placeOf(ask, all);
		const body = plain(wordsOf(ask)) || "Waits for your answer.";
		const path = home === undefined ? `/-/~inbox/${ask.request}?app=pi.coding.app` : home.path + APP;
		return { title: home?.name ?? (ask.place || ask.asker), body, tag, path, urgent: true, ...faceIn(home?.bot) };
	}
	const failed = tag.startsWith(FAILED);
	const id = failed ? tag.slice(FAILED.length) : tag;
	const row = rows.find((other) => other.row === id);
	if (row === undefined) return undefined;
	const chat = chatIn(id, all);
	const bot = chat?.bot;
	const title =
		chat === undefined ? row.name : chat.side === undefined ? chat.bot.name : `${chat.bot.name}: ${row.name}`;
	const at = { title, tag, path: chat === undefined ? `/at/w/${id}` : chat.path + APP };
	if (failed) return { ...at, body: "Got stuck and needs a look.", ...faceIn(bot) };
	const control = await ctx.get(SessionControl, { session: id as SessionId });
	const { state, answers } = await control.answer({}, ctx);
	// What a bot answered for a group chat is told of there.
	const forRoom =
		chat?.side === undefined &&
		all?.rooms.some(({ members }) => members.some((one) => one.bot === bot?.id && one.turn)) === true;
	if (forRoom && state === "idle") return undefined;
	return { ...at, body: plain(answers.at(-1)?.text ?? "") || "Finished.", ...faceIn(bot) };
}

const APP = `?app=${blocklingsPlugin.id("bots")}`;
const chatPath = (bot: Pick<Bot, "id">) => `/-/bot/${bot.id}`;
const roomPath = (room: Pick<Room, "id">) => `/-/room/${room.id}`;
const faceIn = (bot: Bot | undefined) => (bot === undefined ? {} : { face: faceOf(bot) });

/** Whether a session is in a bot's place: one that is no chat of its is its own business. */
function isBots({ parent }: Row, all: Snapshot | undefined): boolean {
	return all?.bots.some(({ place }) => place === parent) === true;
}

/** The chat a session is, a bot's main one or a side chat, and where it shows. */
function chatIn(session: string, all: Snapshot | undefined) {
	const found = all === undefined ? undefined : chatAt(all, session);
	if (found === undefined || (found.side === undefined && found.bot.session !== session)) return undefined;
	return { ...found, path: pathOf(found) };
}
const pathOf = ({ bot, side }: { readonly bot: Bot; readonly side: Side | undefined }) =>
	side === undefined ? chatPath(bot) : `/-/side/${side.id}`;

/** The chat a request shows in, and who asks there. */
function placeOf(ask: Ask, all: Snapshot | undefined) {
	const found = all === undefined ? undefined : chatAt(all, ask.workspace);
	return found === undefined ? undefined : { name: found.bot.name, path: pathOf(found), bot: found.bot };
}

/** The question itself, else what the kind of request says of it. */
function wordsOf({ why, description, input }: Ask): string {
	const asked = typeof input === "object" && input !== null && !Array.isArray(input) ? input.question : undefined;
	return typeof asked === "string" ? asked : description || why;
}
