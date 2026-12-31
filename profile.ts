// A bot's profile on the server: what its sessions read of it and may do as it. Its ticks let in the bot's own agents;
// what a session may do beyond that depends on which of the bot's sessions it is (`Role`).

import {
	type Ctx,
	epochNow,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	str,
} from "@earendil-works/pi-roam/v1";
import { People, ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { setAppBots } from "./apps.ts";
import { changeBot, freshLook, greet, makeBot, removeBot } from "./bots.ts";
import { catalogApp } from "./catalog.ts";
import { appNamed, botsNamed, cardsOf, groupNamed, otherBot } from "./chief.ts";
import { MarkEntry, type Opening, type Profile, ProfileKind, type Role } from "./contract.ts";
import { type Memory, MemoryRefusal } from "./memory.ts";
import {
	type App,
	type Bot,
	DEFAULT_SETTINGS,
	type Routine,
	type Side,
	type SpaceSource,
	settingsOf,
} from "./model.ts";
import { peersOf, reachOf } from "./network.ts";
import { BotSecrets, Computers, Imports, type Snapshot, Spaces, Store, Visuals } from "./own.server.ts";
import { PhoneBook } from "./phone/book.ts";
import { type PhonePart, partOf } from "./phone/contract.ts";
import { modelOf } from "./places.ts";
import { blocklingsPlugin } from "./plugin.ts";
import { CONDENSE_ASK, STILL_THERE } from "./prompt.ts";
import { changeRoom, joinRoom, makeRoom, settleSent, showAnswer, showSent, takeTurn } from "./rooms.ts";
import { addRoutine, changeRoutine } from "./routines.ts";
import { sendAsPlugin } from "./say.ts";
import { agentTasks } from "./tasks/agents.ts";
import { TaskBook } from "./tasks/book.ts";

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
			const spaces = self.get(Spaces, {});
			const visuals = self.get(Visuals, {});
			const tasks = self.get(TaskBook, {});
			const phone = self.get(PhoneBook, {});
			const runtime = self.registry(ServerRuntime);
			const session = caller.kind === "agent" ? String(caller.session) : "";
			const first = { first: 500 } as const;

			const profile = self.derive(
				[
					id,
					self.liveQuery(store.bots.all, {}, first),
					self.liveQuery(store.rooms.all, {}, first),
					self.liveQuery(store.sides.open, {}, first),
					self.liveQuery(store.chiefs.all, {}, first),
					self.liveQuery(store.settings.one, {}, { first: 1 }),
					self.liveQuery(store.allowed.all, {}, { first: 2000 }),
					self.liveQuery(store.connectorApprovals.all, {}, { first: 2000 }),
					self.liveQuery(store.apps.all, {}, first),
					computers.states,
				],
				([bot, bots, rooms, sides, chiefs, settings, allowed, approvals, apps, states]): Profile => {
					const row = bots.rows.find((other) => other.id === bot);
					const groups = { bots: bots.rows, rooms: rooms.rows, sides: sides.rows, chiefs: chiefs.rows };
					const chief = chiefs.rows.includes(bot);
					return {
						bot,
						name: row?.name ?? "",
						settings:
							row === undefined ? EMPTY_SETTINGS : settingsOf(row.own, settings.rows[0] ?? DEFAULT_SETTINGS),
						allowed: allowed.rows.filter((rule) => rule.bot === bot).map((rule) => rule.tool),
						connectors: apps.rows.flatMap(({ id, server, bots: users }) => {
							const set = approvals.rows.find((one) => one.bot === bot && one.app === id);
							return set === undefined || server === "" || !users.includes(bot)
								? []
								: [{ server, approvals: set.approvals }];
						}),
						held: states[bot]?.state === "held",
						computer: row?.computer ?? "",
						role: row === undefined ? "none" : roleOf(row, sides.rows, session),
						peers: peersOf(groups, bot),
						reach: reachOf(groups, bot),
						chief,
						phone: phoneOf(apps.rows, bot),
						direct: bots.rows
							.filter(({ id }) => id !== bot && (chief || chiefs.rows.includes(id)))
							.map(({ id, name, purpose, session }) => ({
								...{ id, name, purpose, session },
								chief: chiefs.rows.includes(id),
							})),
					};
				},
			);

			const board = self.derive([id, self.liveQuery(tasks.tasks.all, {}, first)], ([bot, { rows }]) => {
				const mine = rows.filter((task) => task.bot === bot);
				return {
					active: mine.some(({ active, state }) => active && (state === "open" || state === "waiting")),
					taken: mine
						.filter(({ endedAt, steps }) => endedAt !== null && steps.at(-1)?.you === true)
						.toSorted((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
						.slice(0, 5)
						.map(({ id: task, title, state, endedAt }) => ({
							...{ id: task, title, done: state === "done" },
							at: endedAt ?? epochNow(),
						})),
				};
			});

			const bot = async (ctx: Parameters<typeof store.read>[1]) => {
				const all = await store.read({}, ctx);
				const row = all.bots.find((other) => other.id === id.value);
				if (row === undefined) throw forbidden("This bot is gone.");
				return { all, row };
			};

			/** The bot, where a person can tell it to do something: in a side chat, and in its chat, where what they say in a group chat is too. */
			const told = async (ctx: Parameters<typeof store.read>[1]) => {
				const found = await bot(ctx);
				const role = roleOf(found.row, found.all.sides, session);
				if (role !== "main" && role !== "side") throw forbidden("Only when a person tells you to, in your chat.");
				return { ...found, role };
			};

			/** A Chief, asked again at each call; `acts`: where a person can tell it to change something. */
			const chief = async (ctx: Parameters<typeof store.read>[1], acts = true) => {
				const found = acts ? await told(ctx) : await bot(ctx);
				if (!found.all.chiefs.includes(found.row.id)) throw forbidden("Only a Chief may. The person makes one.");
				return found;
			};
			/** Refuses a bot that wasn't given `part`: asked again at each call, whatever tools its session still shows. */
			const reads = async (part: PhonePart, ctx: Parameters<typeof store.read>[1]) => {
				const { all, row } = await bot(ctx);
				if (!phoneOf(all.apps, row.id).includes(part))
					throw forbidden("You weren't given this connector. The person switches it on for you under Connectors.");
			};
			/** Does what a bot's own agents may not, once `chief` let it through. */
			const { servedBy, ...boards } = agentTasks(tasks, async (ctx) => {
				const { all, row } = await bot(ctx);
				// Its background session does one run at a time.
				const run =
					session !== "" && session === row.background
						? (await store.openRuns({}, ctx)).find((open) => open.bot === row.id && open.state === "running")
						: undefined;
				return { all, bot: row, chief: all.chiefs.includes(row.id), routine: run?.routine ?? "" };
			});
			/** Makes a routine and puts it to the task it serves, if any; a task that isn't there stops it first. */
			const serving = async (
				task: string | undefined,
				make: () => Promise<Routine>,
				ctx: Parameters<typeof store.read>[1],
			) => {
				if (task === undefined) return make();
				const has = await servedBy(task, ctx);
				const routine = await make();
				await boards.changeTask({ id: task, routines: [...has, routine.id] }, ctx);
				return routine;
			};
			const asServer = <T>(
				work: (root: Ctx<PiRoamPrincipal>) => Promise<T>,
				ctx: Parameters<typeof store.read>[1],
			) => runtime.value.host.root(work, ctx);

			return {
				profile: () => profile,
				board: () => board,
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
				makeRoutine: async (input, ctx) => {
					const { row } = await bot(ctx);
					return serving(input.forTask, () => addRoutine(store, row.id, input, ctx), ctx);
				},
				removeRoutine: async ({ id: routine }, ctx) => {
					const { all, row } = await bot(ctx);
					if (!all.routines.some((other) => other.id === routine && other.bot === row.id))
						throw invalid("args", "You have no such routine.");
					return store.dropRoutine({ id: routine }, ctx);
				},
				spaces: async (_args, ctx) => {
					await bot(ctx);
					return spaces.list({}, ctx);
				},
				readSpace: async ({ id: space }, ctx) => {
					await bot(ctx);
					const { space: found, body } = await spaces.read({ id: space }, ctx);
					return { space: found, html: body.html, data: body.data, saved: body.saved };
				},
				makeSpace: async (input, ctx) => {
					const { all, row } = await bot(ctx);
					checkSource(input.source, all);
					const { id: space } = await spaces.make({ ...input, bot: row.id }, ctx);
					if (input.source.kind === "script") await spaces.refresh({ id: space }, ctx);
					return (await spaces.read({ id: space }, ctx)).space;
				},
				changeSpace: async ({ id: space, html, edits, data, source, ...words }, ctx) => {
					const { all } = await bot(ctx);
					if (source !== undefined) checkSource(source, all);
					const { body } = await spaces.read({ id: space }, ctx);
					const page = edits === undefined ? html : edited(html ?? body.html, edits);
					const set = { ...words, ...(source === undefined ? {} : { source }) };
					await spaces.change(
						{
							id: space,
							set,
							...(page === undefined ? {} : { html: page }),
							...(data === undefined ? {} : { data }),
						},
						ctx,
					);
					if (source?.kind === "script") await spaces.refresh({ id: space }, ctx);
					return (await spaces.read({ id: space }, ctx)).space;
				},
				removeSpace: async ({ id: space }, ctx) => {
					await bot(ctx);
					return spaces.drop({ id: space }, ctx);
				},
				...boards,
				show: async ({ height, ...input }, ctx) =>
					visuals.make({ ...input, height: height ?? 0, bot: (await bot(ctx)).row.id }, ctx),
				shown: async ({ id: visual }, ctx) => {
					const { row } = await bot(ctx);
					const found = await visuals.read({ id: visual }, ctx);
					if (found.bot !== row.id) throw invalid("args", "You showed no such thing.");
					return found;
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

				turn: async ({ began }, ctx) => {
					await takeTurn(store, { bot: (await bot(ctx)).row, began }, ctx);
					return null;
				},
				sending: async (sent, ctx) => showSent(store, { ...sent, bot: (await bot(ctx)).row }, ctx),
				sent: async (sent, ctx) => {
					await settleSent(store, { ...sent, bot: (await bot(ctx)).row }, ctx);
					return null;
				},
				answered: async (answer, ctx) => {
					await showAnswer(store, { ...answer, bot: (await bot(ctx)).row }, ctx);
					return null;
				},
				spoke: async ({ text }, ctx) => {
					const { row } = await told(ctx);
					await store.putLine({ id: session, bot: row.id, text }, ctx);
					return null;
				},
				makeBot: async ({ name, purpose }, ctx) => {
					const { all, row, role } = await told(ctx);
					if (all.bots.some((other) => sameName(other.name, name)))
						throw invalid("args", "There is a bot of this name already.");
					// Making one is the server's to do, in the owner's name.
					return runtime.value.host.root(async (root) => {
						const { person } = await (await root.get(People, {})).owner({}, root);
						const model = await modelOf(row.session, root);
						const asked = { name, purpose, ...freshLook(all.bots), model };
						const made = await makeBot({ store, memory }, asked, person, root);
						// Told to in a group chat: the one its chat is at work for.
						const room =
							role === "main"
								? all.rooms.find(({ members }) =>
										members.some((member) => member.bot === row.id && member.turn),
									)
								: undefined;
						const joined = room !== undefined && (await joinRoom(store, room.id, made.id, root));
						await greet(made, root);
						return { name, room: joined ? room.name : "", id: made.id, session: made.session };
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
					await runtime.value.host.root(
						(root) => removeBot({ store, memory, computers, visuals, tasks }, named[0]!, root),
						ctx,
					);
					return null;
				},

				phoneStatus: async (_args, ctx) => {
					const { all, row } = await bot(ctx);
					return phone.status({ parts: phoneOf(all.apps, row.id) }, ctx);
				},
				phoneNotifications: async (asked, ctx) => {
					await reads("notifications", ctx);
					return phone.notifications(asked, ctx);
				},
				phoneHealth: async (asked, ctx) => {
					await reads("health", ctx);
					return phone.health(asked, ctx);
				},
				phoneHealthSummary: async (asked, ctx) => {
					await reads("health", ctx);
					return phone.summary(asked, ctx);
				},

				bots: async (_args, ctx) => {
					const { all, row } = await chief(ctx, false);
					return asServer((root) => cardsOf(all, row.id, root), ctx);
				},
				readOther: async ({ bot: named, path }, ctx) => {
					const { all, row } = await chief(ctx, false);
					const { slug } = otherBot(all, row.id, named);
					if (path !== undefined) return remembering(memory.read(slug, path));
					return (await memory.list(slug)).map((file) => `${file.path} - ${file.title}`).join("\n");
				},
				changeOther: async ({ bot: named, name, purpose, settings }, ctx) => {
					const { all, row } = await chief(ctx);
					const other = otherBot(all, row.id, named);
					if (name !== undefined && all.bots.some(({ id, name: has }) => id !== other.id && sameName(has, name)))
						throw invalid("args", "There is a bot of this name already.");
					const set = {
						...(name === undefined ? {} : { name }),
						...(purpose === undefined ? {} : { purpose }),
						...(settings === undefined ? {} : { own: { ...other.own, ...settings } }),
					};
					await asServer((root) => changeBot(store, other, set, root), ctx);
					return null;
				},
				makeOthersRoutine: async ({ bot: named, routine }, ctx) => {
					const { all, row } = await chief(ctx);
					const { id: other } = otherBot(all, row.id, named);
					return serving(routine.forTask, () => addRoutine(store, other, routine, ctx), ctx);
				},
				changeOthersRoutine: async (change, ctx) => {
					await chief(ctx);
					await changeRoutine(store, change, ctx);
					return null;
				},
				removeOthersRoutine: async ({ id: routine, bot: named, title }, ctx) => {
					const { all, row } = await chief(ctx);
					const { id: other } = otherBot(all, row.id, named);
					if (!all.routines.some((one) => one.id === routine && one.bot === other && one.title === title))
						throw invalid("args", "That bot has no such routine: give its id, bot and title as they are listed.");
					return store.dropRoutine({ id: routine }, ctx);
				},
				makeGroup: async ({ name, bots, lead }, ctx) => {
					const { all } = await chief(ctx);
					const members = groupOf(botsNamed(all, bots));
					const asked = { name, bots: members, lead: botsNamed(all, [lead])[0]! };
					return asServer((root) => makeRoom(store, asked, root), ctx);
				},
				changeGroup: async ({ group, name, bots, lead }, ctx) => {
					const { all } = await chief(ctx);
					const change = {
						id: groupNamed(all, group).id,
						...(name === undefined ? {} : { name }),
						...(bots === undefined ? {} : { bots: groupOf(botsNamed(all, bots)) }),
						...(lead === undefined ? {} : { lead: botsNamed(all, [lead])[0]! }),
					};
					await asServer((root) => changeRoom(store, change, root), ctx);
					return null;
				},
				setConnector: async ({ connector, bot: named, on }, ctx) => {
					const { all, row } = await chief(ctx);
					const app = appNamed(all, connector);
					const { id: other } = otherBot(all, row.id, named);
					const others = app.bots.filter((one) => one !== other);
					await asServer(async (root) => {
						await setAppBots(store, app.id, on ? [...others, other] : others, root);
						await computers.refresh({ bot: other }, root);
					}, ctx);
					return null;
				},
				writeOthersSoul: async ({ bot: named, text }, ctx) => {
					const { all, row } = await chief(ctx);
					await remembering(memory.writeSoul(otherBot(all, row.id, named).slug, text));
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

/** What `bot` may read of the person's phone. */
export function phoneOf(apps: readonly App[], bot: string): PhonePart[] {
	return apps.flatMap((app) => {
		const part = partOf(app.app);
		return part === undefined || !app.bots.includes(bot) ? [] : [part];
	});
}

function checkSource(source: SpaceSource, { routines }: Pick<Snapshot, "routines">): void {
	if (source.kind === "routine" && !routines.some(({ id }) => id === source.routine))
		throw invalid("args", "There is no such routine. Make it first, then name its id.");
}

/** `html` with each replacement made; its old text has to be there exactly once. */
export function edited(html: string, edits: readonly { readonly old: string; readonly new: string }[]): string {
	return edits.reduce((page, { old, new: next }) => {
		const pieces = page.split(old);
		if (pieces.length !== 2)
			throw invalid("args", `In the page ${pieces.length - 1} times, not once: ${old.slice(0, 80)}`);
		return pieces.join(next);
	}, html);
}

/** A group chat's bots: two of them at least, each named once. */
function groupOf(bots: string[]): string[] {
	if (bots.length < 2) throw invalid("args", "A group chat has two bots at least.");
	return bots;
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** What session `session` is to `bot`. */
export function roleOf(bot: Bot, sides: readonly Side[], session: string): Role {
	if (session === "") return "none";
	if (session === bot.session) return "main";
	if (session === bot.background) return "background";
	for (const side of sides) {
		if (side.bot !== bot.id) continue;
		if (session === side.session) return "side";
		if (session === side.helper) return side.state === "summing" ? "scribe" : "filer";
	}
	return "none";
}
