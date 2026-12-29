// The bots' computers: one small virtual machine per bot (`engine.ts`, `guest.ts`), made when first needed, asleep when
// unused, its disk and sign-ins kept. It is for what needs a screen; a bot's own terminal
// is on This device. A computer is a machine of Pi's (`ComputerKind`), so Files and Terminals work there too; its screen is seen and worked by the bot's helper, or by a person who took over.
// While a person has it, nothing of the bot's reaches it: that is decided here, on the server.

import { randomBytes } from "node:crypto";
import { access, mkdir } from "node:fs/promises";
import { connect as connectSocket } from "node:net";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT,
	bool,
	type Context,
	type Ctx,
	contribute,
	type FacetHost,
	invalid,
	map,
	obj,
	type PiRoamPrincipal,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	Connection,
	connectionFetch,
	Http,
	makeThing,
	piEnvDaemons,
	placedFolder,
	RemoteExecutionEnv,
	remoteUploadsDir,
	ServerRuntime,
	Things,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import {
	keptTerminals,
	MachineHosts,
	machineGone,
	machineStatus,
	reconnectMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { CATALOG } from "./catalog.ts";
import { ComputerKind, type ComputerState, MarkEntry } from "./contract.ts";
import { dataFolder, engine, engineOrThrow, enginePath, insideCommand, installEngine, supportHere } from "./engine.ts";
import {
	ACT,
	ACT_SCRIPT,
	AT_HOME,
	DESKTOP,
	DESKTOP_SCRIPT,
	filesOf,
	HOME,
	IMAGE,
	INSTALLED,
	PI_ENV,
	SCREEN_SOCKET,
	SETUP,
} from "./guest.ts";
import { type Bot, settingsOf } from "./model.ts";
import { BotSecrets, Computers, Imports, type Snapshot, Store } from "./own.server.ts";
import { blocklingsPlugin } from "./plugin.ts";
import { sendAsPlugin } from "./say.ts";
import { ScreenGate } from "./screen-gate.ts";
import { sessionsOf } from "./turns.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

/** What outlasts a restart: whether the inside is set up, and whether a person has the computer. */
const Kept = blocklingsPlugin.document("computers", {
	version: 1,
	schema: obj({ made: map(obj({ ready: bool(), held: bool() })) }),
	initial: () => ({ made: {} }),
	persist: true,
	checkpointWhen: () => true,
});

type State = ComputerState["state"];
/** A computer as this server runs it. */
type Box = { state: State; detail: string; asks: string; used: number; waking: Promise<void> | undefined };

/** The states that take memory, so count against how many may be on. */
const TAKES: ReadonlySet<State> = new Set(["creating", "starting", "awake", "held"]);
const UP: ReadonlySet<State> = new Set(["awake", "held"]);
const LOOKS_EVERY = 30_000;
/** How long an idle computer is left alone before a waiting one may put it to sleep. */
const YIELDS_AFTER = 60_000;
const QUEUES_FOR = 15 * 60_000;
const TICKET_LASTS = 60_000;

export const SCREEN_PATH = `/x/${blocklingsPlugin.name}/screen`;

/** Single-use addresses of screens, by token. */
const tickets = new Map<string, { readonly bot: string; readonly at: number }>();

/** A bot's machine in the engine. */
export function machineName(bot: string): string {
	return `bot-${bot.replaceAll("-", "").slice(-12)}`;
}

function socketFile(bot: string): string {
	return join(dataFolder(), "screens", machineName(bot), "vnc.sock");
}

export function serveComputers(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Computers, (_params, self) => {
		const store = self.get(Store, {});
		const secrets = self.get(BotSecrets, {});
		const imports = self.get(Imports, {});
		const runtime = self.registry(ServerRuntime);
		const kept = self.document(Kept);
		const states = self.writable<Record<string, ComputerState>>({});
		const support = self.writable({ ok: true, why: "" });
		const boxes = new Map<string, Box>();
		/** Those waiting for a computer to go to sleep. */
		const waiting = new Set<() => void>();
		let ended = false;

		const root = <T>(work: (ctx: ServerCtx) => Promise<T>, context: Context = BACKGROUND_CONTEXT) =>
			runtime.value.host.root(work, context);

		const boxOf = (bot: string): Box => {
			const known = boxes.get(bot);
			if (known !== undefined) return known;
			const fresh: Box = { state: "none", detail: "", asks: "", used: 0, waking: undefined };
			boxes.set(bot, fresh);
			return fresh;
		};
		const set = (bot: string, change: Partial<Omit<Box, "used" | "waking">>) => {
			const box = boxOf(bot);
			Object.assign(box, change);
			states.set({ ...states.value, [bot]: { bot, state: box.state, detail: box.detail, asks: box.asks } });
			for (const wake of waiting) wake();
		};
		const keep = (bot: string, change: Partial<{ ready: boolean; held: boolean }>, context: Context) =>
			self.tx(async (tx) => {
				const { made } = await tx.draft(kept);
				const { ready = false, held = false } = made[bot] ?? {};
				made[bot] = { ready, held, ...change };
			}, context);
		const holds = (bot: string) => kept.value.made[bot]?.held === true;
		const isUp = (bot: string) => UP.has(boxOf(bot).state);
		const rowOf = async (bot: string, ctx: ServerCtx): Promise<{ all: Snapshot; row: Bot }> => {
			const all = await store.read({}, ctx);
			const row = all.bots.find((other) => other.id === bot);
			if (row === undefined) throw invalid("args", "This bot is gone.");
			return { all, row };
		};

		/** Whether any session of the bot's is at work. */
		const isBusy = async (all: Snapshot, row: Bot, ctx: ServerCtx): Promise<boolean> => {
			for (const session of sessionsOf(row, all.sides)) {
				const { activity } = await ctx.get(Workspace, { workspace: session as WorkspaceId });
				if (activity !== undefined && (await until(activity, () => true, ctx)).attention === "working") return true;
			}
			return false;
		};

		const rest = async (bot: string, ctx: ServerCtx): Promise<void> => {
			const box = boxOf(bot);
			if (!UP.has(box.state)) return;
			const { row } = await rowOf(bot, ctx);
			set(bot, { state: "asleep", detail: "" });
			if (row.computer !== "") await reconnectMachine(row.computer as never, ctx);
			await engineOrThrow(["stop", "--name", machineName(bot)]);
		};

		/** Takes one of the places for computers that are on, waiting for one when none is free. */
		const takePlace = async (bot: string, state: State, detail: string): Promise<void> => {
			const until = Date.now() + QUEUES_FOR;
			for (;;) {
				if (ended) throw new Error("Pi is stopping.");
				const { maxAwake } = (await root((ctx) => store.read({}, ctx))).settings;
				const on = [...boxes].filter(([other, box]) => other !== bot && TAKES.has(box.state));
				if (on.length < maxAwake) {
					set(bot, { state, detail });
					return;
				}
				const idle = on
					.filter(([, box]) => box.state === "awake" && Date.now() - box.used > YIELDS_AFTER)
					.toSorted(([, a], [, b]) => a.used - b.used);
				let freed = false;
				for (const [other] of idle) {
					freed = await root(async (ctx) => {
						const { all, row } = await rowOf(other, ctx);
						if (await isBusy(all, row, ctx)) return false;
						await rest(other, ctx);
						return true;
					});
					if (freed) break;
				}
				if (freed) continue;
				if (Date.now() > until) throw new Error("Every computer that may be on is busy. Try again later.");
				if (boxOf(bot).state !== "queued") set(bot, { state: "queued", detail: "" });
				await new Promise<void>((resolve) => {
					const go = () => {
						clearTimeout(timer);
						waiting.delete(go);
						resolve();
					};
					const timer = setTimeout(go, 5000);
					waiting.add(go);
				});
			}
		};

		/**
		 * Gives a machine its bot's secrets and takes the others away. Answers their values, for the engine that is
		 * about to start it: it keeps their names alone.
		 */
		const bind = async (bot: string): Promise<Record<string, string>> => {
			const name = machineName(bot);
			const own = await root((ctx) => secrets.of({ bot }, ctx));
			const env = Object.fromEntries(own.map((secret) => [secret.name, secret.value]));
			const gone = ((await machines()).get(name)?.secrets ?? []).filter((known) => env[known] === undefined);
			if (gone.length > 0) await engineOrThrow(["credentials", "remove", "--name", name, ...gone]);
			for (const secret of own)
				await engineOrThrow(
					[
						"credentials",
						"add",
						"--name",
						name,
						"--credential",
						`${secret.name}=${secret.name}@${secret.sites.join(",")}`,
					],
					{ env },
				);
			return env;
		};

		/** Installs the apps its bot was given there, and takes off the others. One that fails is tried at the next start. */
		const equip = async (bot: string): Promise<void> => {
			const inside = (script: string) =>
				engine(
					[
						"exec",
						"--name",
						machineName(bot),
						"-u",
						"bot",
						"--",
						"env",
						...AT_HOME,
						"sh",
						"-c",
						`cd && ${script}`,
					],
					{
						timeoutMs: 600_000,
					},
				);
			const { apps } = await root((ctx) => store.read({}, ctx));
			const there = (await inside(`mkdir -p ${INSTALLED} && ls ${INSTALLED}`)).output.toString().split("\n");
			for (const { id, name, way } of CATALOG) {
				if (way.kind !== "computer") continue;
				// One used on this machine is needed on no bot's computer.
				const given = apps.find((app) => app.app === id && app.bots.includes(bot));
				const wanted = given !== undefined && !imports.onMachine.value.includes(given.id);
				if (wanted === there.includes(id)) continue;
				const mark = `${INSTALLED}/${id}`;
				const { code, error } = await inside(
					wanted
						? `{ ${way.install}; } >/dev/null && touch ${mark}`
						: `{ ${way.remove}; } >/dev/null; rm -f ${mark}`,
				);
				if (code !== 0) console.warn(`blocklings: ${name} can't be installed on a bot's computer: ${error}`);
			}
		};

		/** Makes what is missing of a bot's computer and starts it. */
		const bring = async (bot: string): Promise<void> => {
			const name = machineName(bot);
			const here = await supportHere();
			if (!here.ok) throw new Error(here.why);
			if (!(await exists(enginePath()))) set(bot, { state: "installing", detail: "About 60 MB, once" });
			await installEngine();
			const ready = kept.value.made[bot]?.ready === true && (await machines()).has(name);
			if (ready) await takePlace(bot, "starting", "");
			else
				await takePlace(bot, "creating", "Downloading a small Linux desktop. The first time takes about a minute.");
			if (!(await machines()).has(name)) {
				await keep(bot, { ready: false }, BACKGROUND_CONTEXT);
				const socket = socketFile(bot);
				await mkdir(join(socket, ".."), { recursive: true, mode: 0o700 });
				const size = ["--cpus", "2", "--mem", "3072", "--storage", "12", "--overlay", "12"];
				// The internet, but nothing of this machine or its network.
				const net = ["--net", "--block-private", "--expose-socket", `${SCREEN_SOCKET}:${socket}`];
				await engineOrThrow(["create", "--name", name, "--image", IMAGE, ...net, ...size]);
			}
			if ((await machines()).get(name)?.state !== "running") {
				const env = await bind(bot);
				await engineOrThrow(["start", "--name", name], { timeoutMs: 300_000, env });
			}
			const inside = (program: readonly string[], options: { input?: string; timeoutMs?: number } = {}) =>
				engineOrThrow(["exec", "--name", name, "-i", "--", ...program], options);
			if (!ready) {
				await inside(["sh", "-c", SETUP], { timeoutMs: 1_200_000 });
				const daemon = piEnvDaemons().for({ platform: "linux", arch: process.arch === "arm64" ? "arm64" : "x64" });
				if (daemon === undefined) throw new Error("Pi has no helper program for this computer's system.");
				await engineOrThrow(["cp", "--mode", "755", daemon, `${name}:${PI_ENV}`]);
			}
			// Written on every start, so a new version of the plugin brings its own.
			for (const [path, text] of [
				[DESKTOP, DESKTOP_SCRIPT],
				[ACT, ACT_SCRIPT],
			] as const)
				await inside(["sh", "-c", `cat > ${path} && chmod 755 ${path}`], { input: text });
			if (!ready) await keep(bot, { ready: true }, BACKGROUND_CONTEXT);
			await equip(bot);
			await root(async (ctx) => {
				const { row } = await rowOf(bot, ctx);
				const machine = row.computer !== "" ? row.computer : await makeMachine(row, ctx);
				if (row.computer === "") await store.patchBot({ id: bot, set: { computer: machine } }, ctx);
				boxOf(bot).used = Date.now();
				set(bot, { state: holds(bot) ? "held" : "awake", detail: "" });
				await reconnectMachine(machine as never, ctx);
			});
		};

		const wake = async (bot: string): Promise<void> => {
			const box = boxOf(bot);
			box.used = Date.now();
			if (UP.has(box.state)) return;
			box.waking ??= bring(bot)
				.catch(async (error: unknown) => {
					const words = error instanceof Error ? error.message : String(error);
					set(bot, { state: "failed", detail: words.slice(0, 400) });
					console.warn(`blocklings: a computer didn't start: ${words}`);
					if (await exists(enginePath())) await engine(["stop", "--name", machineName(bot)]);
					throw invalid("args", `The computer didn't start: ${words.slice(0, 400)}`);
				})
				.finally(() => {
					box.waking = undefined;
				});
			await box.waking;
		};

		/** Has the desktop on: only the screen needs it, and it takes more memory than all else there. */
		const showDesktop = (bot: string) =>
			engineOrThrow([
				...["exec", "--name", machineName(bot), "-i", "--"],
				...[DESKTOP, Intl.DateTimeFormat().resolvedOptions().timeZone],
			]);

		/** Where the mouse is on a bot's screen; `undefined`: it wouldn't say. */
		const mouseOf = async (bot: string) => {
			const asks = ["env", "DISPLAY=:1", "xdotool", "getmouselocation"];
			const { output } = await engine(["exec", "--name", machineName(bot), "-i", "-u", "bot", "--", ...asks]);
			const told = /^x:(\d+) y:(\d+)/.exec(output.toString());
			return told === null ? undefined : { x: Number(told[1]), y: Number(told[2]) };
		};

		const refuseHeld = (bot: string) => {
			if (holds(bot))
				throw invalid("args", "The person has the computer now. Stop using it and wait until they hand it back.");
		};

		// What was on before this server started is still on: taken over as it is.
		self.open(
			async () => {
				support.set(await supportHere());
				for (const bot of Object.keys(kept.value.made)) set(bot, { state: "asleep" });
				if (await exists(enginePath())) {
					const known = await machines();
					for (const bot of Object.keys(kept.value.made)) {
						const state = known.get(machineName(bot))?.state;
						boxOf(bot).used = Date.now();
						if (state === undefined) set(bot, { state: "none" });
						else if (state === "running") set(bot, { state: holds(bot) ? "held" : "awake" });
					}
				}
				let looking = false;
				const look = async () => {
					for (const [bot, box] of boxes) {
						if (box.state !== "awake") continue;
						await root(async (ctx) => {
							const all = await store.read({}, ctx);
							const row = all.bots.find((other) => other.id === bot);
							if (row === undefined) return;
							if (await isBusy(all, row, ctx)) box.used = Date.now();
							const { sleepAfter } = settingsOf(row.own, all.settings);
							if (Date.now() - box.used > sleepAfter * 60_000) await rest(bot, ctx);
						});
					}
				};
				return setInterval(() => {
					if (looking) return;
					looking = true;
					look()
						.catch((error: unknown) => console.warn("blocklings: looking after the computers failed:", error))
						.finally(() => {
							looking = false;
						});
				}, LOOKS_EVERY);
			},
			async (timer) => {
				ended = true;
				clearInterval(timer);
				for (const wake of waiting) wake();
				// None stays on behind a Pi that stopped, but one a person is using.
				const on = [...boxes].filter(([, box]) => box.state === "awake").map(([bot]) => bot);
				await Promise.all(on.map((bot) => engine(["stop", "--name", machineName(bot)], { timeoutMs: 8000 })));
			},
		);

		return {
			// A native value serves nothing itself; one derived from it does.
			states: self.derive([states], ([now]) => now),
			support: self.derive([support], ([now]) => now),
			wake: async ({ bot }, _ctx) => {
				refuseHeld(bot);
				await wake(bot);
				return null;
			},
			start: async ({ bot }) => {
				// Not waited for: the page follows how it goes.
				void wake(bot).catch(() => undefined);
				return null;
			},
			sleep: async ({ bot }, ctx) => {
				await rest(bot, ctx);
				return null;
			},
			takeOver: async ({ bot }, ctx) => {
				if (!isUp(bot)) throw invalid("args", "The computer is off. Wake it first.");
				await keep(bot, { held: true }, ctx);
				set(bot, { state: "held", asks: "" });
				const { all, row } = await rowOf(bot, ctx);
				await root(async (server) => {
					for (const session of sessionsOf(row, all.sides))
						await (await server.get(SessionControl, { session: session as SessionId })).stop({}, server);
				}, ctx);
				// What the bot still had running there loses its connection.
				await engine(["exec", "--name", machineName(bot), "--", "pkill", "-f", PI_ENV]);
				return null;
			},
			handBack: async ({ bot }, ctx) => {
				if (!holds(bot)) return null;
				await keep(bot, { held: false }, ctx);
				boxOf(bot).used = Date.now();
				if (isUp(bot)) set(bot, { state: "awake" });
				const { row } = await rowOf(bot, ctx);
				const entry = { kind: MarkEntry.kind, data: { text: "You handed the computer back" } };
				await root(
					(server) =>
						sendAsPlugin(
							{ session: row.session, text: HANDED, requestId: randomBytes(12).toString("hex"), entry },
							server,
						),
					ctx,
				);
				return null;
			},
			ask: async ({ bot, why }) => {
				set(bot, { asks: why });
				return null;
			},
			reset: async ({ bot }, ctx) => {
				const name = machineName(bot);
				await boxOf(bot).waking?.catch(() => undefined);
				if (await exists(enginePath())) {
					await engine(["stop", "--name", name]);
					if ((await machines()).has(name)) await engineOrThrow(["delete", "--name", name, "--force"]);
				}
				await self.tx(async (tx) => {
					delete (await tx.draft(kept)).made[bot];
				}, ctx);
				set(bot, { state: "none", detail: "", asks: "" });
				return null;
			},
			act: async ({ bot, step }, _ctx) => {
				refuseHeld(bot);
				await wake(bot);
				if (boxOf(bot).asks !== "") set(bot, { asks: "" });
				await showDesktop(bot);
				const image = await engineOrThrow(["exec", "--name", machineName(bot), "-i", "-u", "bot", "--", ACT], {
					input: step,
				});
				refuseHeld(bot);
				return { image: new Uint8Array(image) };
			},
			run: async ({ bot, command, seconds }) => {
				refuseHeld(bot);
				await wake(bot);
				const zone = `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone}`;
				const inside = [
					"env",
					...AT_HOME,
					zone,
					"timeout",
					String(seconds),
					"sh",
					"-c",
					`cd; exec 2>&1; ${command}`,
				];
				const { code, output, error } = await engine(
					["exec", "--name", machineName(bot), "-i", "-u", "bot", "--", ...inside],
					{ timeoutMs: (seconds + 10) * 1000 },
				);
				boxOf(bot).used = Date.now();
				return { code, output: output.toString() || error };
			},
			command: async ({ machine }, ctx) => {
				const { bots } = await store.read({}, ctx);
				const bot = bots.find((other) => other.computer === machine);
				if (bot === undefined) throw invalid("args", "This computer is gone.");
				return { bot: bot.id, command: insideCommand(machineName(bot.id), ["env", ...AT_HOME, PI_ENV]) };
			},
			refresh: async ({ bot }) => {
				if (isUp(bot))
					void Promise.all([bind(bot), equip(bot)]).catch((error: unknown) =>
						console.warn("blocklings: a computer didn't take what its bot was given:", error),
					);
				return null;
			},
			screen: async ({ bot }) => {
				if (!isUp(bot)) throw invalid("args", "The computer is off.");
				await showDesktop(bot);
				for (const [token, { at }] of tickets) if (Date.now() - at > TICKET_LASTS) tickets.delete(token);
				const token = randomBytes(24).toString("base64url");
				tickets.set(token, { bot, at: Date.now() });
				const mouse = await mouseOf(bot);
				return { path: `${SCREEN_PATH}/${token}`, ...(mouse === undefined ? {} : { mouse }) };
			},
			touch: async ({ bot }) => {
				boxOf(bot).used = Date.now();
				return null;
			},
		};
	});

	thingServer(host, ComputerKind, {
		implement: ({ thing, self }) => ({ status: machineStatus(self, thing) }),
		deleted: (thing, ctx) => machineGone(thing, ctx),
	});

	contribute(host, blocklingsPlugin.id("computer-connector"), (self) => {
		const computers = self.get(Computers, {});
		const runtime = self.registry(ServerRuntime);
		self.contribute(MachineHosts, {
			kind: ComputerKind.name,
			connect: async (machine, context) => {
				const { bot, command } = await runtime.value.host.root(
					(ctx) => computers.command({ machine }, ctx),
					context,
				);
				// Pi looking around never wakes one: only its bot or a person does.
				if (!UP.has(computers.states.value[bot]?.state ?? "none")) throw new Error("This computer is asleep.");
				const connection = new Connection({ command });
				const env = new RemoteExecutionEnv({ connection, id: filesOf(machine), cwd: "/" });
				try {
					const info = await connection.info(context.abortSignal);
					const home = await placedFolder(env, HOME, context);
					if (!home.ok) throw home.error;
					const http = connectionFetch(connection);
					return {
						host: {
							env,
							hidden: [],
							platform: "posix",
							home: home.value,
							uploads: remoteUploadsDir(info),
							terminals: keptTerminals(connection),
							fetch: http.fetch,
						},
						close: () => {
							http.close();
							void connection.close();
						},
					};
				} catch (error) {
					void connection.close();
					throw error;
				}
			},
		});
	});

	contribute(host, blocklingsPlugin.id("computer-screens"), (self) => {
		const computers = self.get(Computers, {});
		const runtime = self.registry(ServerRuntime);
		self.contribute(Http, {
			sockets: {
				[`${SCREEN_PATH}/:ticket`]: {
					// The ticket is what lets one in: an owner got it a moment ago, for one use.
					public: true,
					handler: async (socket, request, context) => {
						const ticket = tickets.get(request.params.ticket ?? "");
						tickets.delete(request.params.ticket ?? "");
						if (ticket === undefined || Date.now() - ticket.at > TICKET_LASTS) return socket.close(4404, "gone");
						const { bot } = ticket;
						const stateOf = () => computers.states.value[bot]?.state ?? "none";
						const screen = connectSocket(socketFile(bot));
						const gate = new ScreenGate(() => stateOf() === "held");
						screen.on("data", (data) => {
							socket.send(data);
							// A page that can't keep up slows the screen, not the server's memory.
							if (socket.bufferedAmount > 4_000_000) {
								screen.pause();
								const ease = setInterval(() => {
									if (socket.readyState === socket.OPEN && socket.bufferedAmount > 1_000_000) return;
									clearInterval(ease);
									screen.resume();
								}, 50);
							}
						});
						screen.on("error", () => socket.close(4404, "gone"));
						screen.on("close", () => socket.close(4404, "gone"));
						let touched = 0;
						socket.on("message", (data: Buffer) => {
							const through = gate.pass(data);
							if (through === undefined) return socket.close(4400, "not a screen's client");
							if (through.length > 0) screen.write(through);
							if (stateOf() === "held" && Date.now() - touched > 30_000) {
								touched = Date.now();
								void runtime.value.host
									.root((ctx) => computers.touch({ bot }, ctx), context)
									.catch(() => undefined);
							}
						});
						socket.once("close", () => screen.destroy());
					},
				},
			},
		});
		return {};
	});
}

const HANDED =
	"The person had your computer and just handed it back; its screen may have changed. If you were in the middle of " +
	"something there, or waiting for them to do something on it, carry on. Otherwise answer with one short line.";

async function makeMachine(row: Bot, ctx: ServerCtx): Promise<string> {
	const things = await ctx.get(Things, {});
	const by = { kind: "plugin", plugin: blocklingsPlugin.name } as const;
	const make = { workspace: row.place as WorkspaceId, name: `${row.name}’s computer`, input: { bot: row.id }, by };
	return (await makeThing(things, ComputerKind, make, ctx)).thing;
}

type Known = { readonly state: string /** The secrets it is given, by name. */; readonly secrets: readonly string[] };

/** The engine's machines by name. */
async function machines(): Promise<Map<string, Known>> {
	const told = JSON.parse((await engineOrThrow(["ls", "--json"])).toString()) as readonly {
		readonly name: string;
		readonly state: string;
		readonly credentials?: readonly { readonly name: string }[];
	}[];
	return new Map(
		told.map(({ name, state, credentials = [] }) => [name, { state, secrets: credentials.map((one) => one.name) }]),
	);
}

const exists = (path: string) =>
	access(path).then(
		() => true,
		() => false,
	);
