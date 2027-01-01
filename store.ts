// The plugin's tables and every write to them. One row per bot, routine, run, room, room message, side chat, Chief, connected app,
// allowed action and approval set for a connector, each a JSON value beside the columns it is found by. No caller is checked here (`own.server.ts`).

import {
	and,
	type Ctx,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	gt,
	int,
	json,
	lt,
	type PiRoamPrincipal,
	query,
	str,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import {
	Allowed,
	App,
	Bot,
	ConnectorApproval,
	DEFAULT_SETTINGS,
	Line,
	Room,
	RoomMessage,
	Routine,
	Run,
	SharedSettings,
	Side,
} from "./model.ts";
import {
	messageNow,
	messageV2,
	RoomMessageV1,
	RoomMessageV2,
	RoomV1,
	RoomV2,
	roomNow,
	roomV2,
	SharedSettingsV1,
	settingsNow,
} from "./model-before.ts";
import { Store } from "./own.server.ts";
import { blocklingsPlugin } from "./plugin.ts";

/** More than one Pi will hold of any of these. */
const ALL = 5000;
/** How far back a bot's last run of something is looked for. */
const LAST_WITHIN = 14 * 24 * 3_600_000;
/** What a run holds of its cause (`Run`). */
const CAUSE_MAX = 20_000;
/** The one row of a table that holds one. */
const ONLY = "one";

const BotRows = blocklingsPlugin.table("bots", {
	version: 1,
	columns: { id: str(), createdAt: EpochMs, data: json(Bot, { version: 1 }) },
	key: ["id"],
	indexes: { by_created: ["createdAt"] },
});
const RoutineRows = blocklingsPlugin.table("routines", {
	version: 1,
	columns: { id: str(), bot: str(), createdAt: EpochMs, data: json(Routine, { version: 1 }) },
	key: ["id"],
	indexes: { by_created: ["createdAt"], by_bot: ["bot"] },
});
const RunRows = blocklingsPlugin.table("runs", {
	version: 1,
	columns: { id: str(), bot: str(), at: EpochMs, ended: int(), data: json(Run, { version: 1 }) },
	key: ["id"],
	indexes: { by_at: ["at"], by_open: ["ended", "at"], by_bot: ["bot"] },
});
const RoomRowsV1 = blocklingsPlugin.table("rooms", {
	version: 1,
	columns: { id: str(), createdAt: EpochMs, data: json(RoomV1, { version: 1 }) },
	key: ["id"],
	indexes: { by_created: ["createdAt"] },
});
/** Version 2: bots reach each other by themselves, so no room keeps whose turn it is. */
const RoomRowsV2 = evolveTable(RoomRowsV1, (t) => t.json("data", json(RoomV2, { version: 2, migrate: roomV2 })));
/** Version 3: a room is a view of its bots' own chats, so no member has a session for it. */
const RoomRows = evolveTable(RoomRowsV2, (t) => t.json("data", json(Room, { version: 3, migrate: roomNow })));
const MessageRowsV1 = blocklingsPlugin.table("room-messages", {
	version: 1,
	columns: { id: str(), room: str(), seq: int(), data: json(RoomMessageV1, { version: 1 }) },
	key: ["id"],
	indexes: { by_room: ["room", "seq"] },
});
/** Version 2: a message says which bots it was sent to. */
const MessageRowsV2 = evolveTable(MessageRowsV1, (t) =>
	t.json("data", json(RoomMessageV2, { version: 2, migrate: messageV2 })),
);
/** Version 3: a message says whether its bot asked from its own chat. */
const MessageRows = evolveTable(MessageRowsV2, (t) =>
	t.json("data", json(RoomMessage, { version: 3, migrate: messageNow })),
);
const SideRows = blocklingsPlugin.table("sides", {
	version: 1,
	columns: { id: str(), bot: str(), createdAt: EpochMs, settled: int(), data: json(Side, { version: 1 }) },
	key: ["id"],
	indexes: { by_created: ["createdAt"], by_settled: ["settled", "createdAt"], by_bot: ["bot"] },
});
/** Who is a Chief: a table of its own, so that no change of a bot's row can make it one. */
const ChiefRows = blocklingsPlugin.table("chiefs", { version: 1, columns: { id: str() }, key: ["id"] });
const AppRows = blocklingsPlugin.table("apps", {
	version: 1,
	columns: { id: str(), createdAt: EpochMs, data: json(App, { version: 1 }) },
	key: ["id"],
	indexes: { by_created: ["createdAt"] },
});
const AllowedRows = blocklingsPlugin.table("allowed", {
	version: 1,
	columns: { id: str(), bot: str(), at: EpochMs, data: json(Allowed, { version: 1 }) },
	key: ["id"],
	indexes: { by_at: ["at"], by_bot: ["bot"] },
});
/** A table of its own, as `ChiefRows` is: no change of a bot's row, a Chief's too, can touch it. */
const ConnectorApprovalRows = blocklingsPlugin.table("connector-approvals", {
	version: 1,
	columns: { id: str(), bot: str(), app: str(), data: json(ConnectorApproval, { version: 1 }) },
	key: ["id"],
	indexes: { by_bot: ["bot"], by_app: ["app"] },
});
const SettingsRowsV1 = blocklingsPlugin.table("settings", {
	version: 1,
	columns: { id: str(), data: json(SharedSettingsV1, { version: 1 }) },
	key: ["id"],
});
/** Version 2: group chats have no limit of rounds. */
const SettingsRows = evolveTable(SettingsRowsV1, (t) =>
	t.json("data", json(SharedSettings, { version: 2, migrate: settingsNow })),
);

const LineRows = blocklingsPlugin.table("lines", {
	version: 1,
	columns: { id: str(), bot: str(), data: json(Line, { version: 1 }) },
	key: ["id"],
	indexes: { by_bot: ["bot"] },
});

const HomeRows = blocklingsPlugin.table("home", {
	version: 1,
	columns: { id: str(), workspace: str() },
	key: ["id"],
});

const lastOf = ({ at, name, text }: RoomMessage): Room["last"] => ({ at, text: `${name}: ${text}`.slice(0, 200) });

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve<typeof Store>(Store, (_params, self) => {
		const bots = self.table(BotRows);
		const routines = self.table(RoutineRows);
		const runs = self.table(RunRows);
		const rooms = self.table(RoomRows);
		const messages = self.table(MessageRows);
		const sides = self.table(SideRows);
		const chiefs = self.table(ChiefRows);
		const apps = self.table(AppRows);
		const allowed = self.table(AllowedRows);
		const connectorApprovals = self.table(ConnectorApprovalRows);
		const settings = self.table(SettingsRows);
		const homes = self.table(HomeRows);
		const lines = self.table(LineRows);
		/** Runs `work` in one transaction; answers a method that has nothing to say. */
		const write = async (work: (tx: Tx) => unknown, ctx: Ctx<PiRoamPrincipal>): Promise<null> => {
			await self.tx(async (tx) => void (await work(tx)), ctx);
			return null;
		};

		const settingsIn = async (tx: Tx) => (await tx.get(settings, { id: ONLY }))?.data ?? DEFAULT_SETTINGS;
		const putRoom = (tx: Tx, room: Room) => tx.put(rooms, { id: room.id, createdAt: room.createdAt, data: room });
		const putRun = (tx: Tx, run: Run) =>
			tx.put(runs, {
				id: run.id,
				bot: run.bot,
				at: run.at,
				ended: run.endedAt !== null && run.followed ? 1 : 0,
				data: run,
			});
		const putBot = (tx: Tx, bot: Bot) => tx.put(bots, { id: bot.id, createdAt: bot.createdAt, data: bot });
		const putRoutine = (tx: Tx, routine: Routine) =>
			tx.put(routines, { id: routine.id, bot: routine.bot, createdAt: routine.createdAt, data: routine });
		const putSide = (tx: Tx, side: Side) =>
			tx.put(sides, {
				id: side.id,
				bot: side.bot,
				createdAt: side.createdAt,
				settled: side.state === "settled" ? 1 : 0,
				data: side,
			});
		const putLine = (tx: Tx, line: Line) => tx.put(lines, { id: line.id, bot: line.bot, data: line });
		const openSides = () =>
			query(SideRows)
				.where((r) => eq(r.settled, 0))
				.orderBy((r) => r.createdAt, "asc");
		const putApp = (tx: Tx, app: App) => tx.put(apps, { id: app.id, createdAt: app.createdAt, data: app });

		return {
			bots: self.queries(
				bots,
				{ map: ({ data }) => data, reads: ["data"] },
				{ all: (_args) => query(BotRows).orderBy((r) => r.createdAt, "asc") },
			),
			routines: self.queries(
				routines,
				{ map: ({ data }) => data, reads: ["data"] },
				{ all: (_args) => query(RoutineRows).orderBy((r) => r.createdAt, "asc") },
			),
			runs: self.queries(
				runs,
				{ map: ({ data }) => data, reads: ["data"] },
				{ recent: (_args) => query(RunRows).orderBy((r) => r.at, "desc") },
			),
			rooms: self.queries(
				rooms,
				{ map: ({ data }) => data, reads: ["data"] },
				{ all: (_args) => query(RoomRows).orderBy((r) => r.createdAt, "asc") },
			),
			sides: self.queries(
				sides,
				{ map: ({ data }) => data, reads: ["data"] },
				{
					recent: (_args) => query(SideRows).orderBy((r) => r.createdAt, "desc"),
					open: (_args) => openSides(),
				},
			),
			lines: self.queries(
				lines,
				{ map: ({ data }) => data, reads: ["data"] },
				{ all: (_args) => query(LineRows).orderBy((r) => r.bot, "asc") },
			),
			roomMessages: self.queries(
				messages,
				{ map: ({ data }) => data, reads: ["data"] },
				{
					of: ({ room }) =>
						query(MessageRows)
							.where((r) => eq(r.room, room))
							.orderBy((r) => r.seq, "desc"),
				},
			),
			apps: self.queries(
				apps,
				{ map: ({ data }) => data, reads: ["data"] },
				{ all: (_args) => query(AppRows).orderBy((r) => r.createdAt, "asc") },
			),
			allowed: self.queries(
				allowed,
				{ map: ({ data }) => data, reads: ["data"] },
				{ all: (_args) => query(AllowedRows).orderBy((r) => r.at, "desc") },
			),
			connectorApprovals: self.queries(
				connectorApprovals,
				{ map: ({ data }) => data, reads: ["data"] },
				{ all: (_args) => query(ConnectorApprovalRows).orderBy((r) => r.id, "asc") },
			),
			settings: self.queries(
				settings,
				{ map: ({ data }) => data, reads: ["data"] },
				{ one: (_args) => query(SettingsRows).where((r) => eq(r.id, ONLY)) },
			),
			chiefs: self.queries(
				chiefs,
				{ map: ({ id }) => id, reads: ["id"] },
				{ all: (_args) => query(ChiefRows).orderBy((r) => r.id, "asc") },
			),
			homes: self.queries(
				homes,
				{ map: ({ workspace }) => workspace, reads: ["workspace"] },
				{ one: (_args) => query(HomeRows).where((r) => eq(r.id, ONLY)) },
			),

			read: (_args, ctx) =>
				self.tx(
					async (tx) => ({
						bots: (await tx.page(bots, query(BotRows), ALL)).items.map((row) => row.data),
						routines: (await tx.page(routines, query(RoutineRows), ALL)).items.map((row) => row.data),
						rooms: (await tx.page(rooms, query(RoomRows), ALL)).items.map((row) => row.data),
						chiefs: (await tx.page(chiefs, query(ChiefRows), ALL)).items.map((row) => row.id),
						sides: (await tx.page(sides, openSides(), ALL)).items.map((row) => row.data),
						apps: (await tx.page(apps, query(AppRows), ALL)).items.map((row) => row.data),
						allowed: (await tx.page(allowed, query(AllowedRows), ALL)).items.map((row) => row.data),
						connectorApprovals: (await tx.page(connectorApprovals, query(ConnectorApprovalRows), ALL)).items.map(
							(row) => row.data,
						),
						settings: await settingsIn(tx),
						home: (await tx.get(homes, { id: ONLY }))?.workspace ?? "",
					}),
					ctx,
				),

			putBot: (bot, ctx) => write((tx) => putBot(tx, bot), ctx),
			patchBot: ({ id, set }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(bots, { id });
					if (row === undefined) return null;
					const next = { ...row.data, ...set };
					putBot(tx, next);
					return next;
				}, ctx),
			dropBot: ({ id }, ctx) =>
				write(async (tx) => {
					tx.delete(bots, { id });
					tx.delete(chiefs, { id });
					for (const row of (
						await tx.page(
							routines,
							query(RoutineRows).where((r) => eq(r.bot, id)),
							ALL,
						)
					).items)
						tx.delete(routines, { id: row.id });
					for (const row of (
						await tx.page(
							runs,
							query(RunRows).where((r) => eq(r.bot, id)),
							ALL,
						)
					).items)
						tx.delete(runs, { id: row.id });
					for (const row of (
						await tx.page(
							allowed,
							query(AllowedRows).where((r) => eq(r.bot, id)),
							ALL,
						)
					).items)
						tx.delete(allowed, { id: row.id });
					for (const row of (
						await tx.page(
							connectorApprovals,
							query(ConnectorApprovalRows).where((r) => eq(r.bot, id)),
							ALL,
						)
					).items)
						tx.delete(connectorApprovals, { id: row.id });
					for (const row of (
						await tx.page(
							sides,
							query(SideRows).where((r) => eq(r.bot, id)),
							ALL,
						)
					).items)
						tx.delete(sides, { id: row.id });
					for (const row of (
						await tx.page(
							lines,
							query(LineRows).where((r) => eq(r.bot, id)),
							ALL,
						)
					).items)
						tx.delete(lines, { id: row.id });
					for (const { data: room } of (await tx.page(rooms, query(RoomRows), ALL)).items) {
						const members = room.members.filter((member) => member.bot !== id);
						if (members.length === room.members.length) continue;
						putRoom(tx, {
							...room,
							members,
							lead: room.lead === id ? (members[0]?.bot ?? "") : room.lead,
						});
					}
					for (const { data: app } of (await tx.page(apps, query(AppRows), ALL)).items)
						if (app.bots.includes(id)) putApp(tx, { ...app, bots: app.bots.filter((bot) => bot !== id) });
				}, ctx),

			setChief: ({ id, on }, ctx) =>
				write(async (tx) => {
					if (!on) tx.delete(chiefs, { id });
					else if ((await tx.get(bots, { id })) !== undefined) tx.put(chiefs, { id });
				}, ctx),

			putRoutine: (routine, ctx) => write((tx) => putRoutine(tx, routine), ctx),
			patchRoutine: ({ id, set }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(routines, { id });
					if (row === undefined) return null;
					const next = { ...row.data, ...set };
					putRoutine(tx, next);
					return next;
				}, ctx),
			dropRoutine: ({ id }, ctx) => write((tx) => tx.delete(routines, { id }), ctx),

			putRun: (run, ctx) => write((tx) => putRun(tx, run), ctx),
			joinRun: (run, ctx) =>
				write(async (tx) => {
					const open = await tx.page(
						runs,
						query(RunRows).where((r) => eq(r.ended, 0)),
						ALL,
					);
					const there = open.items.find(
						({ data }) => data.state === "queued" && data.routine === run.routine && data.bot === run.bot,
					)?.data;
					// The newest are kept of more than a run holds.
					const cause = there === undefined ? run.cause : `${there.cause}\n${run.cause}`.slice(-CAUSE_MAX);
					putRun(tx, { ...(there ?? run), cause });
				}, ctx),
			patchRun: ({ id, set }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(runs, { id });
					if (row === undefined) return null;
					const next = { ...row.data, ...set };
					putRun(tx, next);
					return next;
				}, ctx),
			openRuns: (_args, ctx) =>
				self.tx(
					async (tx) =>
						(
							await tx.page(
								runs,
								query(RunRows)
									.where((r) => eq(r.ended, 0))
									.orderBy((r) => r.at, "asc"),
								ALL,
							)
						).items.map((row) => row.data),
					ctx,
				),
			lastRun: ({ routine, bot, before }, ctx) =>
				self.tx(async (tx) => {
					const its = query(RunRows)
						.where((r) => and(eq(r.bot, bot), gt(r.at, (before - LAST_WITHIN) as EpochMs), lt(r.at, before)))
						.orderBy((r) => r.at, "desc");
					const { items } = await tx.page(runs, its, ALL);
					return items.find(({ data }) => data.routine === routine)?.data ?? null;
				}, ctx),
			sweepRuns: ({ before }, ctx) =>
				write(async (tx) => {
					const old = await tx.page(
						runs,
						query(RunRows).where((r) => and(eq(r.ended, 1), lt(r.at, before))),
						ALL,
					);
					for (const row of old.items) tx.delete(runs, { id: row.id });
				}, ctx),

			putSide: (side, ctx) => write((tx) => putSide(tx, side), ctx),
			patchSide: ({ id, from, set }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(sides, { id });
					if (row === undefined || (from !== undefined && row.data.state !== from)) return null;
					const next = { ...row.data, ...set };
					putSide(tx, next);
					return next;
				}, ctx),
			dropSide: ({ id }, ctx) =>
				write(async (tx) => {
					const side = (await tx.get(sides, { id }))?.data;
					if (side !== undefined) tx.delete(lines, { id: side.session });
					tx.delete(sides, { id });
				}, ctx),

			putLine: (line, ctx) => write((tx) => putLine(tx, line), ctx),
			fillLine: (line, ctx) =>
				write(async (tx) => {
					if ((await tx.get(lines, { id: line.id })) === undefined) putLine(tx, line);
				}, ctx),
			lined: (_args, ctx) =>
				self.tx(async (tx) => (await tx.page(lines, query(LineRows), ALL)).items.map(({ id }) => id), ctx),

			putRoom: (room, ctx) => write((tx) => putRoom(tx, room), ctx),
			patchRoom: ({ id, set }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rooms, { id });
					if (row === undefined) return null;
					const next = { ...row.data, ...set };
					putRoom(tx, next);
					return next;
				}, ctx),
			dropRoom: ({ id }, ctx) =>
				write(async (tx) => {
					tx.delete(rooms, { id });
					const said = await tx.page(
						messages,
						query(MessageRows).where((r) => eq(r.room, id)),
						100_000,
					);
					for (const row of said.items) tx.delete(messages, { id: row.id });
				}, ctx),
			turn: ({ bot, room }, ctx) =>
				write(async (tx) => {
					for (const { data } of (await tx.page(rooms, query(RoomRows), ALL)).items) {
						const member = data.members.find((other) => other.bot === bot);
						const turn = data.id === room;
						if (member === undefined || member.turn === turn) continue;
						const members = data.members.map((other) => (other === member ? { ...other, turn } : other));
						putRoom(tx, { ...data, members });
					}
				}, ctx),
			caughtUp: ({ room: id, bot, seq }, ctx) =>
				write(async (tx) => {
					const room = (await tx.get(rooms, { id }))?.data;
					if (room === undefined) return;
					const seen = (member: Room["members"][number]) =>
						member.bot === bot ? { ...member, seen: Math.max(member.seen, seq) } : member;
					putRoom(tx, { ...room, members: room.members.map(seen) });
				}, ctx),
			say: ({ id: key, room: id, from, name, to, own, text }, ctx) =>
				self.tx(async (tx) => {
					const known = await tx.get(messages, { id: key });
					if (known !== undefined) return known.data;
					const row = await tx.get(rooms, { id });
					if (row === undefined) throw new Error("This room is gone.");
					const at = epochNow();
					const seq = row.data.seq + 1;
					const message: RoomMessage = { id: key, room: id, seq, from, name, to, own, text, at };
					tx.put(messages, { id: message.id, room: id, seq, data: message });
					const told = from !== "" && to.length === 0 ? seq : row.data.told;
					putRoom(tx, { ...row.data, seq, told, last: lastOf(message) });
					return message;
				}, ctx),
			unsay: ({ id }, ctx) =>
				write(async (tx) => {
					const message = (await tx.get(messages, { id }))?.data;
					if (message === undefined) return;
					tx.delete(messages, { id });
					const room = (await tx.get(rooms, { id: message.room }))?.data;
					if (room === undefined) return;
					const before = await tx.page(
						messages,
						query(MessageRows)
							.where((r) => eq(r.room, message.room))
							.orderBy((r) => r.seq, "desc"),
						1,
					);
					const newest = before.items[0]?.data;
					putRoom(tx, { ...room, last: newest === undefined ? { at: room.createdAt, text: "" } : lastOf(newest) });
				}, ctx),
			said: ({ room, after }, ctx) =>
				self.tx(
					async (tx) =>
						(
							await tx.page(
								messages,
								query(MessageRows)
									.where((r) => and(eq(r.room, room), gt(r.seq, after)))
									.orderBy((r) => r.seq, "asc"),
								1000,
							)
						).items.map((row) => row.data),
					ctx,
				),

			addApp: (app, ctx) =>
				self.tx(async (tx) => {
					const there = (await tx.page(apps, query(AppRows), ALL)).items.find(
						({ data }) =>
							(app.app !== "custom" && data.app === app.app) ||
							(app.server !== "" && data.server === app.server),
					);
					if (there !== undefined) return there.data;
					putApp(tx, app);
					return app;
				}, ctx),
			patchApp: ({ id, set }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(apps, { id });
					if (row === undefined) return null;
					const next = { ...row.data, ...set };
					putApp(tx, next);
					return next;
				}, ctx),
			dropApp: ({ id }, ctx) =>
				write(async (tx) => {
					tx.delete(apps, { id });
					for (const row of (
						await tx.page(
							connectorApprovals,
							query(ConnectorApprovalRows).where((r) => eq(r.app, id)),
							ALL,
						)
					).items)
						tx.delete(connectorApprovals, { id: row.id });
				}, ctx),

			allow: ({ bot, tool }, ctx) => {
				const id = `${bot}:${tool}`;
				const at = epochNow();
				return write((tx) => tx.put(allowed, { id, bot, at, data: { id, bot, tool, at } }), ctx);
			},
			disallow: ({ id }, ctx) => write((tx) => tx.delete(allowed, { id }), ctx),
			setConnectorApproval: ({ bot, app, approvals }, ctx) =>
				write(async (tx) => {
					const id = `${bot}:${app}`;
					if (approvals === null) tx.delete(connectorApprovals, { id });
					else if (
						(await tx.get(bots, { id: bot })) !== undefined &&
						(await tx.get(apps, { id: app })) !== undefined
					)
						tx.put(connectorApprovals, { id, bot, app, data: { id, bot, app, approvals } });
				}, ctx),
			putHome: ({ workspace }, ctx) => write((tx) => tx.put(homes, { id: ONLY, workspace }), ctx),
			putSettings: (next, ctx) => write((tx) => tx.put(settings, { id: ONLY, data: next }), ctx),
		};
	});
}
