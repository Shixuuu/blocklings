// What the page does with the bots, for the Pi's owners alone: every method is a person's own act, done as them.

import {
	type Ctx,
	epochNow,
	type FacetHost,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	type ThingId,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import { admitOwner, makeThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { connectApp, removeApp, setAppBots, showToBots } from "./apps.ts";
import { Hub, MarkEntry, RoomChat } from "./contract.ts";
import { isHere, openInBrowser } from "./links.ts";
import { dayOf, type Memory } from "./memory.ts";
import { type Bot, DEFAULT_SETTINGS, LOGINS, type Room, type RoomMember, settingsOf } from "./model.ts";
import { BotSecrets, Computers, OwnApps, Plans, type Snapshot, Store } from "./own.server.ts";
import {
	chooseModel,
	defaultModel,
	isThere,
	makeBotPlace,
	makeBotSession,
	makeHome,
	removePlace,
	renamePlace,
	sessionsOf,
	settle,
	showToBot,
} from "./places.ts";
import { remembering } from "./profile.ts";
import { START_FRESH } from "./prompt.ts";
import { continueRoom, roomOf, sayInRoom, stopRoom } from "./rooms.ts";
import { addRoutine, ready, runNow } from "./routines.ts";
import { sendAsPlugin, type Words } from "./say.ts";
import { checkTrigger, nextOf } from "./schedule.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;
type StoreRef = Reference<typeof Store>;

const LANDED =
	"You were just made and this is the start of your chat with the person. They haven't written yet. Greet them in one " +
	"short line, then ask your first question about how you should work. One question only.";

export function serveHub(host: FacetHost<PiRoamPrincipal>, memory: Memory): void {
	/** One opening at a time: two pages opening at once make one Home. */
	let opening: Promise<unknown> = Promise.resolve();
	/** Bots seen to work in their own folder since the server started. */
	const settled = new Set<string>();

	host.serve(
		Hub,
		(_params, principal, _admitted, self) => {
			const store = self.get(Store, {});
			const computers = self.get(Computers, {});
			const ownApps = self.get(OwnApps, {});
			const secrets = self.get(BotSecrets, {});
			const plans = self.get(Plans, {});
			const usersOf = async (app: string, ctx: ServerCtx) =>
				(await store.read({}, ctx)).apps.find((other) => other.id === app)?.bots ?? [];
			/** Computers that are on follow a change of what their bots were given at once. */
			const refresh = async (bots: Iterable<string>, ctx: ServerCtx) => {
				await Promise.all([...new Set(bots)].map((bot) => computers.refresh({ bot }, ctx)));
			};
			const runtime = self.registry(ServerRuntime);
			const person = (): PersonId => {
				if (principal.kind !== "person") throw invalid("args", "Only a person does this.");
				return principal.person;
			};
			const botOf = async (id: string, ctx: ServerCtx): Promise<Bot> => {
				const bot = (await store.read({}, ctx)).bots.find((other) => other.id === id);
				if (bot === undefined) throw invalid("args", "This bot is gone.");
				return bot;
			};

			// A session takes the plugin's words from the server alone, never under a person's call.
			const say = (words: Words, ctx: Ctx<PiRoamPrincipal>) =>
				runtime.value.host.root((root) => sendAsPlugin(words, root), ctx);

			return {
				home: self.derive([self.liveQuery(store.homes.one, {}, { first: 1 })], ([home]) => home.rows[0] ?? ""),
				bots: self.list("bots", [[store.bots.all, {}]], { first: 500 }).value,
				routines: self.list("routines", [[store.routines.all, {}]], { first: 1000 }).value,
				runs: self.list("runs", [[store.runs.recent, {}]], { first: 200 }).value,
				rooms: self.list("rooms", [[store.rooms.all, {}]], { first: 200 }).value,
				apps: self.list("apps", [[store.apps.all, {}]], { first: 200 }).value,
				allowed: self.list("allowed", [[store.allowed.all, {}]], { first: 2000 }).value,
				settings: self.derive(
					[self.liveQuery(store.settings.one, {}, { first: 1 })],
					([settings]) => settings.rows[0] ?? DEFAULT_SETTINGS,
				),
				computers: computers.states,
				computerSupport: computers.support,
				ownApps: ownApps.made,
				signedIn: ownApps.signedIn,
				secrets: secrets.list,
				plans: plans.states,

				open: async (_args, ctx) => {
					const by = person();
					const work = opening.then(async () => {
						await memory.prepare();
						await homeOf(store, by, ctx);
						await showToBots(store, ctx);
						// Once: where a bot goes to work from there is its own affair.
						const all = await store.read({}, ctx);
						for (const bot of all.bots) {
							if (settled.has(bot.id) || !(await isThere(bot.place, ctx))) continue;
							await settle(all, bot, ctx);
							settled.add(bot.id);
						}
					});
					opening = work.catch(() => undefined);
					await work;
					return null;
				},

				makeBot: async ({ name, piece, tint, purpose, own = {}, model }, ctx) => {
					const by = person();
					const home = await homeOf(store, by, ctx);
					const id = uuidv7();
					const slug = await memory.addBot(name, purpose);
					const now = epochNow();
					const place = await makeBotPlace({ home, bot: id, name, person: by }, ctx);
					const bot: Bot = {
						id,
						name,
						slug,
						piece,
						tint,
						purpose,
						place,
						session: "",
						background: "",
						computer: "",
						own,
						createdAt: now,
					};
					try {
						await showToBot(place, new Set(), ctx);
						const { settings } = await store.read({}, ctx);
						const session = await makeBotSession(
							{ place, name, model: settingsOf(own, settings).model, otherwise: model ?? null, bot: id },
							ctx,
						);
						const made = { ...bot, session };
						await store.putBot(made, ctx);
						return made;
					} catch (error) {
						// No half-made bot stays behind.
						await removePlace(place, ctx);
						await memory.archiveBot(slug, dayOf(new Date()));
						throw error;
					}
				},
				greet: async ({ id }, ctx) => {
					const { name, session } = await botOf(id, ctx);
					const entry = { kind: MarkEntry.kind, data: { text: `${name} landed` } };
					await say({ session, text: LANDED, requestId: `${id}:landed`, entry }, ctx);
					return null;
				},
				changeBot: async ({ id, ...set }, ctx) => {
					const bot = await botOf(id, ctx);
					await store.patchBot({ id, set }, ctx);
					if (set.name !== undefined && set.name !== bot.name)
						for (const workspace of [bot.place, bot.session]) await renamePlace(workspace, set.name, ctx);
					if (set.own !== undefined && !same(set.own.model, bot.own.model))
						await think({ ...bot, own: set.own }, await store.read({}, ctx), ctx);
					return null;
				},
				removeBot: async ({ id }, ctx) => {
					const bot = await botOf(id, ctx);
					if (bot.computer !== "") await computers.reset({ bot: id }, ctx);
					await removePlace(bot.place, ctx);
					await memory.archiveBot(bot.slug, dayOf(new Date()));
					return store.dropBot({ id }, ctx);
				},
				setSettings: async (settings, ctx) => {
					const before = await store.read({}, ctx);
					await store.putSettings(settings, ctx);
					if (!same(settings.defaults.model, before.settings.defaults.model))
						for (const bot of before.bots)
							if (bot.own.model === undefined) await think(bot, { ...before, settings }, ctx);
					return null;
				},
				startFresh: async ({ id }, ctx) => {
					const bot = await botOf(id, ctx);
					const entry = { kind: MarkEntry.kind, data: { text: "Starting fresh" } };
					await say({ session: bot.session, text: START_FRESH, requestId: uuidv7(), entry }, ctx);
					return null;
				},

				memoryFiles: async ({ bot }, ctx) => memory.list((await botOf(bot, ctx)).slug),
				readMemory: async ({ bot, path }, ctx) => remembering(memory.read((await botOf(bot, ctx)).slug, path)),
				writeMemory: async ({ bot, path, text }, ctx) => {
					await remembering(memory.writeAsPerson((await botOf(bot, ctx)).slug, path, text));
					return null;
				},

				makeRoutine: async ({ bot, ...input }, ctx) => {
					await botOf(bot, ctx);
					return addRoutine(store, bot, input, ctx);
				},
				changeRoutine: async ({ id, ...set }, ctx) => {
					const all = await store.read({}, ctx);
					const routine = all.routines.find((other) => other.id === id);
					if (routine === undefined) throw invalid("args", "This routine is gone.");
					const now = epochNow();
					// A webhook that stays one keeps its address: someone else's service has it.
					const keeps =
						set.trigger === undefined || (set.trigger.kind === "webhook" && routine.trigger.kind === "webhook");
					const trigger = keeps || set.trigger === undefined ? routine.trigger : ready(set.trigger);
					const on = set.on ?? routine.on;
					if (set.trigger !== undefined || (on && !routine.on)) checkTrigger(trigger, all, now);
					const nextAt = on ? nextOf(trigger, now) : null;
					await store.patchRoutine({ id, set: { ...set, trigger, on, nextAt } }, ctx);
					return null;
				},
				removeRoutine: ({ id }, ctx) => store.dropRoutine({ id }, ctx),
				runRoutine: async ({ id }, ctx) => {
					await runNow(store, id, ctx);
					return null;
				},

				makeRoom: async ({ name, bots, lead }, ctx) => {
					const now = epochNow();
					const room: Room = {
						id: uuidv7(),
						name,
						members: await membersFor(store, bots, [], ctx),
						lead: bots.includes(lead) ? lead : bots[0]!,
						createdAt: now,
						seq: 0,
						round: 0,
						state: "idle",
						turns: [],
						next: [],
						asked: null,
						last: { at: now, text: "" },
					};
					await store.putRoom(room, ctx);
					return room;
				},
				changeRoom: async ({ id, name, bots, lead }, ctx) => {
					const room = roomOf(await store.read({}, ctx), id);
					const members = bots === undefined ? room.members : await membersFor(store, bots, room.members, ctx);
					const leads = lead ?? room.lead;
					const known = members.some((member) => member.bot === leads);
					await store.patchRoom(
						{ id, set: { name: name ?? room.name, members, lead: known ? leads : (members[0]?.bot ?? "") } },
						ctx,
					);
					return null;
				},
				removeRoom: async ({ id }, ctx) => {
					const room = roomOf(await store.read({}, ctx), id);
					await store.dropRoom({ id }, ctx);
					for (const { session } of room.members) await removePlace(session, ctx);
					return null;
				},
				say: async ({ room, text }, ctx) => {
					await sayInRoom(store, room, text, ctx);
					return null;
				},
				continueRoom: async ({ id }, ctx) => {
					await continueRoom(store, id, ctx);
					return null;
				},
				stopRoom: async ({ id }, ctx) => {
					await stopRoom(store, id, ctx);
					return null;
				},

				connectApp: async (asked, ctx) => {
					const by = person();
					return connectApp(store, asked, { home: await homeOf(store, by, ctx), person: by }, ctx);
				},
				setOwnApp: ({ id, secret }, ctx) => ownApps.setGoogle({ id, secret }, ctx),
				startSignIn: async ({ app }, ctx) => {
					// The address the person's own page is at: where the browser can come back to.
					const origin = ctx.admittedOrigin;
					if (origin === undefined || origin === null) throw invalid("args", "Open Pi in a browser to sign in.");
					return ownApps.start({ app, origin }, ctx);
				},
				setAppBots: async ({ id, bots }, ctx) => {
					const before = await usersOf(id, ctx);
					await setAppBots(store, id, bots, ctx);
					await refresh([...before, ...bots], ctx);
					return null;
				},
				removeApp: async ({ id }, ctx) => {
					const before = await usersOf(id, ctx);
					await ownApps.forget({ id }, ctx);
					await removeApp(store, id, ctx);
					await refresh(before, ctx);
					return null;
				},
				lookAtPlans: (_args, ctx) => plans.look({}, ctx),
				connectPlan: async ({ plan, way, again }, ctx) => {
					await homeOf(store, person(), ctx);
					return plans.connect({ plan, way, again }, ctx);
				},
				finishPlan: ({ plan, code }, ctx) => plans.code({ plan, code }, ctx),
				cancelPlan: ({ plan }, ctx) => plans.cancel({ plan }, ctx),
				disconnectPlan: ({ plan }, ctx) => plans.disconnect({ plan }, ctx),
				connectLogin: async ({ provider, attempt }, ctx) => {
					const by = person();
					const make = {
						workspace: (await homeOf(store, by, ctx)) as WorkspaceId,
						name: LOGINS[provider],
						input: { attempt },
						by: { kind: "person", person: by } as const,
					};
					await makeThing(await ctx.get(Things, {}), builtInKindOf(provider)!, make, ctx);
					await showToBots(store, ctx);
					return null;
				},
				disconnectLogin: async ({ provider }, ctx) => {
					const workspace = (await homeOf(store, person(), ctx)) as WorkspaceId;
					const list = await ctx.get(ThingsList, { workspace, kind: builtInKindOf(provider)!.name, from: "here" });
					const { rows } = await until(list.list, () => true, ctx);
					const things = await ctx.get(Things, {});
					for (const { thing } of rows) await things.remove({ thing: thing as ThingId }, ctx);
					return null;
				},
				saveSecret: async ({ id = "", name, sites, value = "" }, ctx) => {
					const saved = await secrets.save({ id, name, sites, value }, ctx);
					await refresh(saved.bots, ctx);
					return saved;
				},
				setSecretBots: async ({ id, bots }, ctx) => {
					const before = secrets.list.value.find((secret) => secret.id === id)?.bots ?? [];
					await secrets.setBots({ id, bots }, ctx);
					await refresh([...before, ...bots], ctx);
					return null;
				},
				removeSecret: async ({ id }, ctx) => {
					const before = secrets.list.value.find((secret) => secret.id === id)?.bots ?? [];
					await secrets.drop({ id }, ctx);
					await refresh(before, ctx);
					return null;
				},
				disallow: ({ id }, ctx) => store.disallow({ id }, ctx),

				wakeComputer: async ({ bot }, ctx) => {
					await computers.start({ bot }, ctx);
					return null;
				},
				openLink: async ({ url }, ctx) => ({
					opened: isHere(ctx.admittedOrigin) && (await openInBrowser(url)),
				}),
				openScreen: ({ bot }, ctx) => computers.screen({ bot }, ctx),
				takeOver: ({ bot }, ctx) => computers.takeOver({ bot }, ctx),
				handBack: ({ bot }, ctx) => computers.handBack({ bot }, ctx),
				sleepComputer: ({ bot }, ctx) => computers.sleep({ bot }, ctx),
				resetComputer: ({ bot }, ctx) => computers.reset({ bot }, ctx),
			};
		},
		{ admit: admitOwner },
	);

	host.serve(
		RoomChat,
		({ room }, _principal, _admitted, self) => {
			const store = self.get(Store, {});
			return { messages: self.list("messages", [[store.roomMessages.of, { room }]], { first: 200 }).value };
		},
		{ admit: admitOwner },
	);
}

/** The Blocklings place, made when there is none (or the person deleted it). */
async function homeOf(store: StoreRef, person: PersonId, ctx: ServerCtx): Promise<string> {
	const { home } = await store.read({}, ctx);
	if (await isThere(home, ctx)) return home;
	const made = await makeHome(person, ctx);
	await store.putHome({ workspace: made }, ctx);
	return made;
}

const same = (a: ModelChoice | null | undefined, b: ModelChoice | null | undefined) =>
	JSON.stringify(a) === JSON.stringify(b);

/** Has a bot think with the model its settings name now (none: Pi's own), in its chat, its routines and its rooms. */
async function think(bot: Bot, all: Snapshot, ctx: ServerCtx): Promise<void> {
	const model = settingsOf(bot.own, all.settings).model ?? (await defaultModel(all.home, ctx));
	if (model === null) return;
	for (const session of sessionsOf(all, bot)) await chooseModel(session, model, ctx);
}

/** A room's members from its bots' ids, those there already with their sessions. */
async function membersFor(
	store: StoreRef,
	ids: readonly string[],
	before: readonly RoomMember[],
	ctx: ServerCtx,
): Promise<RoomMember[]> {
	const { bots } = await store.read({}, ctx);
	return [...new Set(ids)].map((bot) => {
		if (!bots.some((other) => other.id === bot)) throw invalid("args", "One of these bots is gone.");
		return before.find((member) => member.bot === bot) ?? { bot, session: "", seen: 0 };
	});
}
