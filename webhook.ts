// A routine's own address: another service calls it to set the routine off. Its long random token is all that guards
// it, so it only ever starts work a person or bot wrote down; what the call carries is told as information.

import { timingSafeEqual } from "node:crypto";
import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Http, type HttpResponse, hashToken, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Store } from "./own.server.ts";
import { blocklingsPlugin } from "./plugin.ts";
import { queueRun } from "./routines.ts";

export const HOOK_PATH = `/x/${blocklingsPlugin.name}/hook`;
const BODY_MAX = 64 * 1024;
/** Calls taken per address in a minute; more are answered 429. */
const PER_MINUTE = 10;

export function serveWebhooks(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, blocklingsPlugin.id("webhooks"), (self) => {
		const store = self.get(Store, {});
		const runtime = self.registry(ServerRuntime);
		const calls = new Map<string, number[]>();
		self.contribute(Http, {
			routes: {
				[`POST ${HOOK_PATH}/:token`]: {
					crossSite: true,
					handler: async (request, ctx): Promise<HttpResponse> => {
						const asked = Buffer.from(hashToken(request.params.token ?? ""));
						const { routines } = await runtime.value.host.root((root) => store.read({}, root), ctx);
						const routine = routines.find(({ trigger }) => {
							if (trigger.kind !== "webhook") return false;
							const own = Buffer.from(hashToken(trigger.token));
							return own.length === asked.length && timingSafeEqual(own, asked);
						});
						if (routine === undefined) return { kind: "error", status: 404 };
						if (!routine.on) return { kind: "json", value: { queued: false } };
						const since = Date.now() - 60_000;
						const recent = (calls.get(routine.id) ?? []).filter((at) => at > since);
						if (recent.length >= PER_MINUTE) return { kind: "error", status: 429 };
						calls.set(routine.id, [...recent, Date.now()]);
						const chunks: Uint8Array[] = [];
						for await (const chunk of request.body(BODY_MAX)) chunks.push(chunk);
						const cause = Buffer.concat(chunks).toString("utf8");
						await runtime.value.host.root((root) => queueRun(store, routine, cause, 0, root), ctx);
						return { kind: "json", value: { queued: true } };
					},
				},
			},
		});
		return {};
	});
}
