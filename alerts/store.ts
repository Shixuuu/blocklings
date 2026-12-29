// Who is told where, as the server keeps it: this Pi's keys at the push services, each person's devices and wishes.
// Server only; `serve.ts` admits the callers. The private key is sealed with Pi's own.

import { createHash } from "node:crypto";
import {
	arr,
	type Context,
	type FacetHost,
	map,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Sealed, Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { blocklingsPlugin } from "../plugin.ts";
import { sealText } from "../sealing.ts";
import { DeviceKind, FIRST_WANTS, Wants } from "./contract.ts";
import { type Keys, newKeys } from "./webpush.ts";

export const Kept = obj({
	id: str(),
	person: str(),
	kind: DeviceKind,
	name: str(),
	endpoint: str(),
	p256dh: str(),
	auth: str(),
	/** The sign-in it is told under; `""`: none. */
	signIn: str(),
	trouble: str(),
});
export type Kept = Static<typeof Kept>;

const Book = blocklingsPlugin.document("alerts", {
	version: 1,
	schema: obj({
		keys: union([obj({ publicKey: str(), privateKey: Sealed }), nul()]),
		devices: map(Kept),
		wants: map(Wants),
	}),
	initial: () => ({ keys: null, devices: {}, wants: {} }),
	persist: true,
	checkpointWhen: () => true,
});

export const AlertBook = blocklingsPlugin.local("alert-book", {
	version: 1,
	params: {},
	members: {
		/** `""` until the first device asks. */
		key: str(),
		devices: arr(Kept),
		wants: map(Wants),
		/** The keys to send with, made when there are none. */
		keys: method(obj({}), obj({ publicKey: str(), privateKey: str() })),
		put: method(obj({ device: Kept, was: str() })),
		drop: method(obj({ id: str() })),
		trouble: method(obj({ id: str(), why: str() })),
		want: method(obj({ person: str(), wants: Wants })),
	},
});

/** The same address is the same device, however often it is added. */
export const deviceId = (endpoint: string) => createHash("sha256").update(endpoint).digest("base64url").slice(0, 22);

export const wantsOf = (wants: Readonly<Record<string, Wants>>, person: string): Wants => wants[person] ?? FIRST_WANTS;

export function serveAlertBook(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AlertBook, (_params, self) => {
		const book = self.document(Book);
		const sealing = self.get(Secrets, {});
		let open: Promise<Keys> | undefined;

		const read = async (ctx: Context): Promise<Keys> => {
			const kept = book.value.keys;
			if (kept !== null) {
				try {
					const bytes = await sealing.unseal({ sealed: kept.privateKey }, ctx);
					return { publicKey: kept.publicKey, privateKey: new TextDecoder().decode(bytes) };
				} catch (error) {
					// Restored on a machine without the key. Devices subscribed with the old one take nothing from a new one:
					// each asks anew as Pi opens there.
					console.warn("blocklings: the key for notifications can't be opened, making another:", error);
				}
			}
			const made = newKeys();
			const privateKey = await sealText(sealing, made.privateKey, ctx);
			await book.change((draft) => {
				draft.keys = { publicKey: made.publicKey, privateKey };
				draft.devices = {};
			}, ctx);
			return made;
		};

		return {
			key: self.derive([book], ([{ keys }]) => keys?.publicKey ?? ""),
			devices: self.derive([book], ([{ devices }]) => Object.values(devices)),
			wants: self.derive([book], ([{ wants }]) => wants),
			keys: (_args, ctx) => {
				open ??= read(ctx).catch((error: unknown) => {
					open = undefined;
					throw error;
				});
				return open;
			},
			put: async ({ device, was }, ctx) => {
				await book.change((draft) => {
					if (draft.devices[was]?.person === device.person) delete draft.devices[was];
					draft.devices[device.id] = device;
				}, ctx);
				return null;
			},
			drop: async ({ id }, ctx) => {
				await book.change((draft) => {
					delete draft.devices[id];
				}, ctx);
				return null;
			},
			trouble: async ({ id, why }, ctx) => {
				if ((book.value.devices[id]?.trouble ?? why) === why) return null;
				await book.change((draft) => {
					const device = draft.devices[id];
					if (device !== undefined) device.trouble = why;
				}, ctx);
				return null;
			},
			want: async ({ person, wants }, ctx) => {
				await book.change((draft) => {
					draft.wants[person] = wants;
				}, ctx);
				return null;
			},
		};
	});
}
