// What the page does with the bots, for the Pi's owners alone: every method is a person's own act, done as them.

import {
	BACKGROUND_CONTEXT,
	type Ctx,
	epochNow,
	type FacetHost,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	type ThingId,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import { admitOwner, makeThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { connectApp, removeApp, setAppBots } from "./apps.ts";
import { greet, homeOf, makeBot, removeBot } from "./bots.ts";
import { Hub, MarkEntry, RoomChat, SpacePage } from "./contract.ts";
import { fillLines } from "./lines.ts";
import { isHere, openInBrowser } from "./links.ts";
import type { Memory } from "./memory.ts";
import { type Bot, DEFAULT_SETTINGS, LOGINS, settingsOf } from "./model.ts";
import { showToBots } from "./network.ts";
import {
	BotSecrets,
	Computers,
	Imports,
	OwnApps,
	Plans,
	type Snapshot,
	Spaces,
	Store,
	Usage,
	Visuals,
} from "./own.server.ts";
import { chooseModel, defaultModel, isThere, renamePlace, settle } from "./places.ts";
import { remembering } from "./profile.ts";
import { START_FRESH } from "./prompt.ts";
import { changeRoom, makeRoom, removeRoom, sayInRoom, settleRoom, stopRoom } from "./rooms.ts";
import { addRoutine, ready, runNow } from "./routines.ts";
import { sendAsPlugin } from "./say.ts";
import { checkTrigger, nextOf } from "./schedule.ts";
import { leaveSide, makeSide, settleSide } from "./sides.ts";
import { sessionsOf } from "./turns.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

export function serveHub(host: FacetHost<PiRoamPrincipal>, memory: Memory): void {
	/** One opening at a time: two pages opening at once make one Home. */
	let opening: Promise<unknown> = Promise.resolve();
	/** Bots seen to work in their own folder, and rooms seen to have no sessions of their own left, since the server started. */
	const settled = new Set<string>();
	/** Whether chats from before there were lines got theirs, since the server started. */
	let lined = false;

	host.serve(
		Hub,
		(_params, principal, _admitted, self) => {
			const store = self.get(Store, {});
			const computers = self.get(Computers, {});
			const ownApps = self.get(OwnApps, {});
			const imports = self.get(Imports, {});
			const secrets = self.get(BotSecrets, {});
			const plans = self.get(Plans, {});
			const spaces = self.get(Spaces, {});
			const usage = self.get(Usage, {});
			const visuals = self.get(Visuals, {});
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

			// A session takes words from the server alone, never under a person's call.
			const asServer = <T>(work: (root: ServerCtx) => Promise<T>, ctx: ServerCtx) =>
				runtime.value.host.root(work, ctx);

			return {
				home: self.derive([self.liveQuery(store.homes.one, {}, { first: 1 })], ([home]) => home.rows[0] ?? ""),
				bots: self.list("bots", [[store.bots.all, {}]], { first: 500 }).value,
				routines: self.list("routines", [[store.routines.all, {}]], { first: 1000 }).value,
				runs: self.list("runs", [[store.runs.recent, {}]], { first: 200 }).value,
				rooms: self.list("rooms", [[store.rooms.all, {}]], { first: 200 }).value,
				sides: self.list("sides", [[store.sides.recent, {}]], { first: 200 }).value,
				lines: self.list("lines", [[store.lines.all, {}]], { first: 500 }).value,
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
				imported: imports.from,
				onMachine: imports.onMachine,
				machine: imports.here,
				composio: imports.composio,
				secrets: secrets.list,
				plans: plans.states,
				spaces: self.list("spaces", [[spaces.rows.all, {}]], { first: 500 }).value,
				spacesBusy: spaces.busy,
				usage: usage.all,
				usageBusy: usage.busy,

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
							await settle(bot, ctx);
							settled.add(bot.id);
						}
						for (const { id } of all.rooms) {
							if (settled.has(id)) continue;
							await settleRoom(store, id, ctx);
							settled.add(id);
						}
					});
					opening = work.catch(() => undefined);
					await work;
					// Not waited for, so not through this page's own hold: what it finds shows as it comes.
					void runtime.value.host
						.root(async (root) => (await root.get(Imports, {})).look({}, root), BACKGROUND_CONTEXT)
						.catch((error: unknown) => console.warn("blocklings: connectors here weren't looked for:", error));
					// Once, and not waited for either: it reads chats.
					if (!lined) {
						lined = true;
						void runtime.value.host
							.root(async (root) => fillLines(await root.get(Store, {}), root), BACKGROUND_CONTEXT)
							.catch((error: unknown) => console.warn("blocklings: the list's lines weren't read:", error));
					}
					return null;
				},

				makeBot: (asked, ctx) => makeBot({ store, memory }, asked, person(), ctx),
				greet: async ({ id }, ctx) => {
					const bot = await botOf(id, ctx);
					await asServer((root) => greet(bot, root), ctx);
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
					await removeBot({ store, memory, computers, visuals }, await botOf(id, ctx), ctx);
					return null;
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
					const words = { session: bot.session, text: START_FRESH, requestId: uuidv7(), entry };
					await asServer((root) => sendAsPlugin(words, root), ctx);
					return null;
				},

				makeSide: async ({ bot }, ctx) => makeSide(store, await botOf(bot, ctx), ctx),
				settleSide: async ({ id }, ctx) => ({ gone: await asServer((root) => settleSide(store, id, root), ctx) }),
				leaveSide: async ({ id }, ctx) => {
					await asServer((root) => leaveSide(store, id, root), ctx);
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

				askForSpace: async ({ bot, wish }, ctx) => {
					const { session } = await botOf(bot, ctx);
					const conversation = ROOT_MAIN;
					const chat = await ctx.get(AgentConversation, { session: session as SessionId, conversation });
					const send = withTicks(chat, "send");
					if (send === undefined) throw invalid("args", "This bot takes no messages now.");
					const parts = [`Make me a space: ${wish}`];
					await send.submit({ parts, whenBusy: "followUp", requestId: uuidv7() }, ctx);
					return null;
				},
				refreshSpace: ({ id }, ctx) => spaces.refresh({ id }, ctx),
				removeSpace: ({ id }, ctx) => spaces.drop({ id }, ctx),
				lookAtUsage: (asked, ctx) => usage.look(asked, ctx),

				makeRoom: (asked, ctx) => makeRoom(store, asked, ctx),
				changeRoom: async (change, ctx) => {
					await changeRoom(store, change, ctx);
					return null;
				},
				removeRoom: async ({ id }, ctx) => {
					await removeRoom(store, id, ctx);
					return null;
				},
				say: async (said, ctx) => {
					const by = { person: person(), name: principal.kind === "person" ? principal.name : "" };
					await asServer((root) => sayInRoom(store, said, by, root), ctx);
					return null;
				},
				stopRoom: async ({ id }, ctx) => {
					await asServer((root) => stopRoom(store, id, root), ctx);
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
				signInAsMachine: ({ id }, ctx) => imports.use({ id }, ctx),
				setAppBots: async ({ id, bots }, ctx) => {
					const before = await usersOf(id, ctx);
					await setAppBots(store, id, bots, ctx);
					await refresh([...before, ...bots], ctx);
					return null;
				},
				removeApp: async ({ id }, ctx) => {
					const before = await usersOf(id, ctx);
					await imports.leave({ id }, ctx);
					await ownApps.forget({ id }, ctx);
					await removeApp(store, id, imports.from.value[id] === "pi", ctx);
					await imports.gone({ id }, ctx);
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

/** Serves a space's page to the owners' pages. */
export function serveSpacePage(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		SpacePage,
		({ space: id }, _principal, _admitted, self) => {
			const spaces = self.get(Spaces, {});
			const body = self.liveQuery(spaces.bodies.one, { id }, { first: 1 });
			return {
				data: self.derive([body], ([{ rows }]) => rows[0]?.data ?? "null"),
				saved: self.derive([body], ([{ rows }]) => rows[0]?.saved ?? "{}"),
				open: (_args, ctx) => spaces.ticket({ id }, ctx),
				save: ({ change }, ctx) => spaces.save({ id, change }, ctx),
				trouble: async ({ version, text }, ctx) => {
					// Of an older page: it says nothing about the one there is now.
					const { space } = await spaces.read({ id }, ctx);
					if (space.version === version && space.trouble !== text)
						await spaces.change({ id, set: { trouble: text } }, ctx);
					return null;
				},
			};
		},
		{ admit: admitOwner },
	);
}

const same = (a: ModelChoice | null | undefined, b: ModelChoice | null | undefined) =>
	JSON.stringify(a) === JSON.stringify(b);

/** Has a bot think with the model its settings name now (none: Pi's own), in its chats and its routines. */
async function think(bot: Bot, all: Snapshot, ctx: ServerCtx): Promise<void> {
	const model = settingsOf(bot.own, all.settings).model ?? (await defaultModel(all.home, ctx));
	if (model === null) return;
	for (const session of sessionsOf(bot, all.sides)) await chooseModel(session, model, ctx);
}
