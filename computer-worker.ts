// A bot's computer in its sessions: Pi's file and shell tools reach it through these connections, one per computer.
// Every piece of work asks the server first, which wakes the computer or refuses while a person has it.

import { type Context, contribute, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	Connection,
	type ConnectionFetch,
	chord,
	connectionFetch,
	openProcess,
	RemoteExecutionEnv,
	remoteUploadsDir,
} from "@earendil-works/pi-roam/v1/worker";
import { MachineEnvs } from "@earendil-works/pi-roam/v1/worker/environments";
import { type ComputerId, ComputerKind, ComputerTarget } from "./contract.ts";
import { filesOf } from "./guest.ts";
import { blocklingsPlugin } from "./plugin.ts";

type Kept = { command: readonly string[]; readonly connection: Connection; readonly http: ConnectionFetch };

/** What a connection does with the computer itself; the rest is bookkeeping. */
const REACHES: ReadonlySet<PropertyKey> = new Set(["request", "session", "info"]);

class ComputerConnections {
	readonly #kept = new Map<string, Kept>();
	#closed = false;

	/** The connection to a computer, once the server had it on and let this bot at it. */
	async to(machine: string, workspace: WorkspaceId, context: Context): Promise<Kept> {
		const command = await chord(
			async (ctx) => (await ctx.get(ComputerTarget, { workspace, machine: machine as ComputerId })).command({}, ctx),
			context,
		);
		if (this.#closed) throw new Error("The session's connections closed.");
		const kept = this.#of(machine);
		kept.command = command;
		return kept;
	}

	/**
	 * The connection for an environment, which asks for the computer only when something is done there. Pi makes an
	 * environment for every answer, and an answer without file work leaves a sleeping computer asleep.
	 */
	later(machine: string, workspace: WorkspaceId, context: Context): Connection {
		return new Proxy(this.#of(machine).connection, {
			get: (connection, key) => {
				const value: unknown = Reflect.get(connection, key, connection);
				if (typeof value !== "function") return value;
				if (!REACHES.has(key)) return value.bind(connection);
				return async (...args: unknown[]) => {
					await this.to(machine, workspace, context);
					return value.apply(connection, args);
				};
			},
		});
	}

	close(): void {
		this.#closed = true;
		for (const { connection, http } of this.#kept.values()) {
			http.close();
			void connection.close();
		}
		this.#kept.clear();
	}

	#of(machine: string): Kept {
		const known = this.#kept.get(machine);
		if (known !== undefined) return known;
		const connection = new Connection({ command: async () => [...kept.command] });
		const kept: Kept = { command: [], connection, http: connectionFetch(connection) };
		this.#kept.set(machine, kept);
		return kept;
	}
}

export function contributeComputers(host: Parameters<typeof contribute>[0]): void {
	contribute(host, blocklingsPlugin.id("computer-envs"), (part) => {
		const connections = part.open(
			async () => new ComputerConnections(),
			(opened) => opened.close(),
		);
		part.contribute(MachineEnvs, [
			{
				kind: ComputerKind.name,
				env: async (machine, workspace, location, context) =>
					new RemoteExecutionEnv({
						connection: connections.value.later(machine, workspace, context),
						id: filesOf(machine),
						cwd: location.folder,
					}),
				process: async (machine, workspace, location, options, context) =>
					openProcess((await connections.value.to(machine, workspace, context)).connection, {
						...options,
						cwd: location.folder,
					}),
				fetch: async (machine, workspace, input, init, context) =>
					(await connections.value.to(machine, workspace, context)).http.fetch(input, init),
				uploads: async (machine, workspace, context) =>
					remoteUploadsDir(
						await (await connections.value.to(machine, workspace, context)).connection.info(context.abortSignal),
					),
			},
		]);
	});
}
