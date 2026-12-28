// What the tests of notifications share: a Pi whose messages go to a push service on this computer.

import { Alerts } from "../alerts/contract.ts";
import { type Phone, pushService } from "./push-service.ts";
import { type World, world } from "./world.ts";

type More = { readonly was?: string; readonly kind?: "android" | "iphone"; readonly signIn?: string };

export type AlertWorld = World & {
	phone(name: string): Phone;
	/** Has `phone` told; its id. */
	subscribe(phone: Phone, more?: More): Promise<string>;
	devices(): Promise<readonly string[]>;
};

export async function alertWorld(script: readonly string[]): Promise<AlertWorld> {
	const service = await pushService();
	process.env.BLOCKLINGS_PUSH_SERVICE = service.origin;
	const w = await world(script);
	return {
		...w,
		phone: service.phone,
		subscribe: (phone, more = {}) =>
			w.as(async (ctx) => {
				const alerts = await ctx.get(Alerts, {});
				await alerts.ready({}, ctx);
				return (await alerts.add({ kind: "iphone", name: "iPhone", ...phone.address, ...more }, ctx)).id;
			}),
		devices: () =>
			w.as(async (ctx) => (await (await ctx.get(Alerts, {})).devices.watch(ctx)).value.map(({ id }) => id)),
		close: async () => {
			delete process.env.BLOCKLINGS_PUSH_SERVICE;
			await w.close();
			await service.close();
		},
	};
}

/** Long enough for the watch over Pi to have begun: what stood before is no news. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 2500));
