// Tailscale on the server: the seeded thing over the loop that keeps Pi on the tailnet, and, while it is there, the
// address Pi answers on and gives in its invites and device links. Pi's own sign-in stays in front: being on the
// tailnet lets nobody in.

import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Http, PublicAddresses, thingServer } from "@earendil-works/pi-roam/v1/server";
import { blocklingsPlugin } from "../plugin.ts";
import { TailscaleKind } from "./contract.ts";
import { serveTailnet, Tailnet } from "./store.ts";

export function serveTailscale(host: FacetHost<PiRoamPrincipal>): void {
	serveTailnet(host);
	thingServer(host, TailscaleKind, {
		implement: ({ self }) => {
			const tailnet = self.get(Tailnet, {});
			return {
				status: () => tailnet.status,
				link: () => tailnet.link,
				joined: () => tailnet.joined,
				connect: async (_, ctx) => tailnet.set({ on: true, leave: false }, ctx),
				disconnect: async (_, ctx) => tailnet.set({ on: false, leave: false }, ctx),
				leave: async (_, ctx) => tailnet.set({ on: false, leave: true }, ctx),
			};
		},
	});
	contribute(host, blocklingsPlugin.id("tailnet-address"), (self) => {
		const tailnet = self.get(Tailnet, {});
		const origin = self.derive([tailnet.status], ([status]) => status.origin);
		self.contribute(
			Http,
			self.derive([origin], ([at]) => ({ hosts: at === "" ? [] : [new URL(at).host] })),
		);
		self.contribute(
			PublicAddresses,
			self.derive([origin], ([at]) => (at === "" ? null : { kind: "host", origin: at })),
		);
	});
}
