// A bot's profile on the server: what its sessions read of it and may do as it. Its ticks let in the bot's own agents;
// what a session may do beyond that depends on which of the bot's sessions it is (`Role`).

import {
	epochNow,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	str,
} from "@earendil-works/pi-roam/v1";
import { People, ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { freshLook, greet, makeBot, removeBot } from "./bots.ts";
import { catalogApp } from "./catalog.ts";
import { MarkEntry, type Opening, type Profile, ProfileKind, type Role } from "./contract.ts";
import { type Memory, MemoryRefusal } from "./memory.ts";
import { type App, type Bot, DEFAULT_SETTINGS, type Room, settingsOf } from "./model.ts";
import { peersOf, reachOf } from "./network.ts";
import { BotSecrets, Computers, Imports, Store } from "./own.server.ts";
import { modelOf } from "./places.ts";
import { blocklingsPlugin } from "./plugin.ts";
import { CONDENSE_ASK, STILL_THERE } from "./prompt.ts";
import { joinRoom, showAnswer, showSent } from "./rooms.ts";
import { addRoutine } from "./routines.ts";
import { sendAsPlugin } from "./say.ts";

/** The bot a profile is of. */
const BotId = blocklingsPlugin.thingValue(ProfileKind, "bot", { version: 1, schema: str(), empty: "" });

const EMPTY_SETTINGS = DEFAULT_SETTINGS.defaults;

/** Runs `work`, a refusal of the memory folder's told to the agent as what it is. */
export async function remembering<T>(work: Promise<T>): Promise<T> {
	try {
		return await work;
	} catch (error) {
		if (error instanceof MemoryRefusal) throw invalid("args", error.message);
		throw error;
	}
}

export function serveProfile(host: FacetHost<PiRoamPrincipal>, memory: Memory): void {
	thingServer(host, ProfileKind, {
		values: [BotId],
		making: async ({ thing, input }, ctx) => {
			await BotId.start(thing, input.bot, ctx);
		},
		implement: ({ thing, caller, self }) => {
			const id = BotId.at(self, thing).value;
			const store: Reference<typeof Store> = self.get(Store, {});
			const computers = self.get(Computers, {});
			const secrets = self.get(BotSecrets, {});
			const imports = self.get(Imports, {});
			const runtime = self.registry(ServerRuntime);
			const session = caller.kind === "agent" ? String(caller.session) : "";
			const first = { first: 500 } as const;

			const profile = self.derive(
				[
					id,
					self.liveQuery(store.bots.all, {}, first),
					self.liveQuery(store.rooms.all, {}, first),
					self.liveQuery(store.settings.one, {}, { first: 1 }),
					self.liveQuery(store.allowed.all, {}, { first: 2000 }),
					computers.states,
				],
				([bot, bots, rooms, settings, allowed, states]): Profile => {
					const row = bots.rows.find((other) => other.id === bot);
					const groups = { bots: bots.rows, rooms: rooms.rows };
					return {
						bot,
						name: row?.name ?? "",
						settings:
							row === undefined ? EMPTY_SETTINGS : settingsOf(row.own, settings.rows[0] ?? DEFAULT_SETTINGS),
						allowed: allowed.rows.filter((rule) => rule.bot === bot).map((rule) => rule.tool),
						held: states[bot]?.state === "held",
						computer: row?.computer ?? "",
						role: row === undefined ? "none" : roleOf(row, rooms.rows, session),
						room: roomAt(rooms.rows, session)?.name ?? "",
						peers: peersOf(groups, bot).filter((peer) => peer.session !== ""),
						reach: reachOf(groups, bot),
					};
				},
			);

			const bot = async (ctx: Parameters<typeof store.read>[1]) => {
				const all = await store.read({}, ctx);
				const row = all.bots.find((other) => other.id === id.value);
				if (row === undefined) throw forbidden("This bot is gone.");
				return { all, row };
			};

			/** The bot, where a person can tell it to do something: in its chat or a group chat. */
			const told = async (ctx: Parameters<typeof store.read>[1]) => {
				const found = await bot(ctx);
				const role = roleOf(found.row, found.all.rooms, session);
				if (role !== "main" && role !== "room") throw forbidden("Only when a person tells you to, in a chat.");
				return found;
			};

			return {
				profile: () => profile,
				opening: async (_args, ctx): Promise<Opening> => {
					const { all, row } = await bot(ctx);
					return {
						...(await memory.standing(row.slug)),
						others: all.bots
							.filter((other) => other.id !== row.id)
							.map(({ name, purpose }) => ({ name, purpose })),
						apps: givenApps(all.apps, row.id, imports.onMachine.value),
						secrets: secrets.list.value
							.filter((secret) => secret.bots.includes(row.id))
							.map(({ name, sites }) => ({ name, sites })),
					};
				},
				listMemory: async (_args, ctx) => memory.list((await bot(ctx)).row.slug),
				readMemory: async ({ path }, ctx) => remembering(memory.read((await bot(ctx)).row.slug, path)),
				searchMemory: async ({ query }, ctx) => memory.search((await bot(ctx)).row.slug, query, 40),
				mapMemory: async (_args, ctx) => memory.map((await bot(ctx)).row.slug),
				remember: async ({ claim, source }, ctx) =>
					memory.capture((await bot(ctx)).row.slug, claim, source, new Date()),
				writeMemory: async ({ path, text }, ctx) => {
					await remembering(memory.write((await bot(ctx)).row.slug, path, text));
					return null;
				},
				checkMemory: async (_args, ctx) => memory.check((await bot(ctx)).row.slug),
				writeSoul: async ({ text }, ctx) => {
					await remembering(memory.writeSoul((await bot(ctx)).row.slug, text));
					return null;
				},

				routines: async (_args, ctx) => {
					const { all, row } = await bot(ctx);
					return all.routines.filter((routine) => routine.bot === row.id);
				},
				makeRoutine: async (input, ctx) => addRoutine(store, (await bot(ctx)).row.id, input, ctx),
				removeRoutine: async ({ id: routine }, ctx) => {
					const { all, row } = await bot(ctx);
					if (!all.routines.some((other) => other.id === routine && other.bot === row.id))
						throw invalid("args", "You have no such routine.");
					return store.dropRoutine({ id: routine }, ctx);
				},
				finish: async ({ outcome, tell }, ctx) => {
					const { row } = await bot(ctx);
					if (row.background !== session) throw forbidden("Only a routine's own run can finish it.");
					const run = (await store.openRuns({}, ctx)).find(
						(open) => open.bot === row.id && open.state === "running",
					);
					if (run === undefined) throw invalid("args", "No routine is running now.");
					await store.patchRun(
						{
							id: run.id,
							set:
								tell === null
									? { state: "quiet", outcome, endedAt: epochNow() }
									: { state: "telling", outcome, news: tell },
						},
						ctx,
					);
					return null;
				},
				wakeComputer: async (_args, ctx) => computers.wake({ bot: (await bot(ctx)).row.id }, ctx),
				runThere: async (args, ctx) => computers.run({ bot: (await bot(ctx)).row.id, ...args }, ctx),
				act: async ({ step }, ctx) =>
					computers.act({ bot: (await bot(ctx)).row.id, step: JSON.stringify(step) }, ctx),
				askTakeOver: async ({ why }, ctx) => computers.ask({ bot: (await bot(ctx)).row.id, why }, ctx),
				askToCondense: async ({ why, after }, ctx) => {
					await bot(ctx);
					const full = why === "full";
					const entry = { kind: MarkEntry.kind, data: { text: full ? "Making room" : "Clearing its view" } };
					const words = {
						session,
						text: full ? CONDENSE_ASK : STILL_THERE,
						requestId: `condense:${after}`,
						entry,
					};
					// A session's chat is the server's to write in, not an agent's.
					await runtime.value.host.root((root) => sendAsPlugin(words, root), ctx);
					return null;
				},
				allowAlways: async ({ tool }, ctx) => store.allow({ bot: (await bot(ctx)).row.id, tool }, ctx),

				sent: async ({ to, text, key }, ctx) => {
					await showSent(store, { bot: (await bot(ctx)).row, from: session, to, text, key }, ctx);
					return null;
				},
				answered: async ({ text, key }, ctx) => {
					await showAnswer(store, { bot: (await bot(ctx)).row, from: session, text, key }, ctx);
					return null;
				},
				makeBot: async ({ name, purpose }, ctx) => {
					const { all, row } = await told(ctx);
					if (all.bots.some((other) => sameName(other.name, name)))
						throw invalid("args", "There is a bot of this name already.");
					// Making one is the server's to do, in the owner's name.
					return runtime.value.host.root(async (root) => {
						const { person } = await (await root.get(People, {})).owner({}, root);
						const model = await modelOf(row.session, root);
						const asked = { name, purpose, ...freshLook(all.bots), model };
						const made = await makeBot({ store, memory }, asked, person, root);
						const room = roomAt(all.rooms, session);
						const joined = room !== undefined && (await joinRoom(store, room.id, made.id, root));
						await greet(made, root);
						return { name, room: joined ? room.name : "" };
					}, ctx);
				},
				removeBot: async ({ name }, ctx) => {
					const { all, row } = await told(ctx);
					const named = all.bots.filter((other) => sameName(other.name, name));
					if (named.length !== 1)
						throw invalid(
							"args",
							named.length === 0 ? "There is no such bot." : "More than one bot has this name.",
						);
					if (named[0]!.id === row.id)
						throw invalid("args", "You can't remove yourself. The person can, in your settings.");
					await runtime.value.host.root((root) => removeBot({ store, memory, computers }, named[0]!, root), ctx);
					return null;
				},
			};
		},
	});
}

/** The apps `bot` was given, with how to use those on its computer. */
function givenApps(apps: readonly App[], bot: string, onMachine: readonly string[]): Opening["apps"] {
	return apps
		.filter((app) => app.bots.includes(bot))
		.map(({ id, name, app }) => {
			const way = catalogApp(app)?.way;
			if (way?.kind !== "computer") return { name, use: "", here: false };
			const here = onMachine.includes(id);
			return { name, use: here ? way.useHere : way.use, here };
		});
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The room session `session` is a seat in. */
const roomAt = (rooms: readonly Room[], session: string) =>
	session === "" ? undefined : rooms.find(({ members }) => members.some((member) => member.session === session));

/** What session `session` is to `bot`. */
export function roleOf(bot: Bot, rooms: readonly Room[], session: string): Role {
	if (session === "") return "none";
	if (session === bot.session) return "main";
	if (session === bot.background) return "background";
	if (rooms.some((room) => room.members.some((member) => member.bot === bot.id && member.session === session)))
		return "room";
	return "none";
}
