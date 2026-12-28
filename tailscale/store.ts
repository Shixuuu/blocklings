// Pi's place on the tailnet on the server: whether a person switched it on and whether a Tailscale of the plugin's own
// has a place there, which outlast restarts, and the loop that keeps it there meanwhile. Server only; the thing admits its callers.

import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
	BACKGROUND_CONTEXT,
	bool,
	type FacetHost,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	str,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { blocklingsPlugin } from "../plugin.ts";
import { TailnetState } from "./contract.ts";
import { LEAVE, type Now, stayOn } from "./tailnet.ts";

const Switch = blocklingsPlugin.document("tailnet-switch", {
	schema: obj({ on: bool(), joined: bool() }),
	version: 1,
	persist: true,
	checkpointWhen: () => true,
	initial: () => ({ on: false, joined: false }),
});

export const Tailnet = blocklingsPlugin.local("tailnet-loop", {
	version: 1,
	params: {},
	members: {
		status: TailnetState,
		link: str(),
		joined: bool(),
		set: method(obj({ on: bool(), leave: bool() }), nul()),
	},
});

const SETTLED: ReadonlySet<Now["phase"]> = new Set(["on", "signIn", "failed"]);
const OFF: Now = { phase: "off", detail: "", link: "", origin: "" };

export function serveTailnet(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Tailnet, (_params, self) => {
		const kept = self.document(Switch);
		const runtime = self.registry(ServerRuntime);
		const now = self.writable<Now>(OFF);
		const state = () => join(runtime.value.dataDir, "tailscale");
		/** Notes that a Tailscale of the plugin's own joined a tailnet: the computer's own keeps no state here. */
		const noteJoined = () => {
			if (kept.value.joined || !existsSync(join(state(), "tailscaled.state"))) return;
			void kept
				.change((draft) => {
					draft.joined = true;
				}, BACKGROUND_CONTEXT)
				.catch((error: unknown) => console.warn("tailscale: its place wasn't noted:", error));
		};
		let running: { readonly end: AbortController; readonly done: Promise<void> } | undefined;

		const start = () => {
			if (running !== undefined) return;
			const end = new AbortController();
			const keep = async () => {
				let port = runtime.value.listening()?.port;
				while (port === undefined && !end.signal.aborted) {
					await sleep(200);
					port = runtime.value.listening()?.port;
				}
				if (port === undefined) return;
				const { BLOCKLINGS_TAILSCALE_SERVER: server = "", BLOCKLINGS_TAILSCALE_PORTS: ports = "" } = process.env;
				await stayOn(
					{
						state: state(),
						cache: join(runtime.value.cacheDir, "tailscale"),
						port,
						tell: (next) => {
							if (end.signal.aborted) return;
							now.set(next);
							if (next.phase === "on") noteJoined();
						},
						...(server === "" ? {} : { server, ports: ports.split(",").filter(Boolean).map(Number) }),
					},
					end.signal,
				);
			};
			now.set({ ...OFF, phase: "starting" });
			running = {
				end,
				done: keep().catch((error: unknown) => {
					console.warn("tailscale: the connection's loop ended:", error);
				}),
			};
		};
		const stop = async (reason?: symbol) => {
			const was = running;
			running = undefined;
			was?.end.abort(reason);
			await was?.done;
		};
		// One change at a time, so an off never overtakes the on before it.
		let turn: Promise<unknown> = Promise.resolve();
		const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
			const next = turn.then(work, work);
			turn = next.catch(() => undefined);
			return next;
		};

		self.open(
			async () => {
				if (kept.value.on) start();
			},
			() => inTurn(() => stop()),
		);

		return {
			status: self.derive([now], ([{ phase, detail, origin }]) => ({ phase, detail, origin })),
			link: self.derive([now], ([{ link }]) => link),
			joined: self.derive([kept], ([{ joined }]) => joined),
			set: ({ on, leave }, ctx) =>
				inTurn(async () => {
					await kept.change((draft) => {
						draft.on = on;
					}, ctx);
					if (on) {
						start();
						return null;
					}
					// Leaving takes a Tailscale that runs, to tell the tailnet so.
					if (leave && running === undefined && kept.value.joined) {
						start();
						for (let i = 0; i < 150 && !SETTLED.has(now.value.phase); i += 1) await sleep(200);
					}
					await stop(leave ? LEAVE : undefined);
					if (leave) await rm(state(), { recursive: true, force: true });
					now.set(OFF);
					if (leave)
						await kept.change((draft) => {
							draft.joined = false;
						}, ctx);
					return null;
				}),
		};
	});
}
