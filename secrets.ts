// Keys and tokens a person lets bots use without ever showing them (`BotSecrets`). A value is sealed with Pi's own key
// and leaves this server only for the computer engine, which gives the bot's computer a stand-in and swaps the real one
// in on the way to the sites it is for. No page, model or file on that computer ever holds it.

import {
	type Context,
	epochNow,
	type FacetHost,
	invalid,
	map,
	obj,
	type PiRoamPrincipal,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { Sealed, Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { Secret } from "./model.ts";
import { BotSecrets } from "./own.server.ts";
import { blocklingsPlugin } from "./plugin.ts";
import { sealText } from "./sealing.ts";
import { nameOf, sitesOf } from "./secret-names.ts";

const Kept = blocklingsPlugin.document("bot-secrets", {
	version: 1,
	schema: obj({ secrets: map(obj({ shown: Secret, value: Sealed })) }),
	initial: () => ({ secrets: {} }),
	persist: true,
	checkpointWhen: () => true,
});

export function serveSecrets(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(BotSecrets, (_params, self) => {
		const kept = self.document(Kept);
		const sealing = self.get(Secrets, {});
		const change = (work: (secrets: (typeof kept)["value"]["secrets"]) => void, context: Context) =>
			self.tx(async (tx) => work((await tx.draft(kept)).secrets), context);
		return {
			list: self.derive([kept], ([{ secrets }]) =>
				Object.values(secrets)
					.map(({ shown }) => shown)
					.toSorted((a, b) => a.name.localeCompare(b.name)),
			),
			save: async ({ id, name, sites, value }, ctx) => {
				const known = kept.value.secrets[id];
				if (known === undefined && value === "") throw invalid("args", "Give the secret's value.");
				nameOf(name);
				if (Object.values(kept.value.secrets).some(({ shown }) => shown.name === name && shown.id !== id))
					throw invalid("args", `There is a secret named ${name} already.`);
				const shown: Secret = {
					id: known === undefined ? uuidv7() : id,
					name,
					sites: sitesOf(sites),
					bots: known?.shown.bots ?? [],
					createdAt: known?.shown.createdAt ?? epochNow(),
				};
				const sealed = value === "" ? known!.value : await sealText(sealing, value, ctx);
				await change((secrets) => {
					secrets[shown.id] = { shown, value: sealed };
				}, ctx);
				return shown;
			},
			setBots: async ({ id, bots }, ctx) => {
				await change((secrets) => {
					const secret = secrets[id];
					if (secret !== undefined) secret.shown.bots = [...bots];
				}, ctx);
				return null;
			},
			drop: async ({ id }, ctx) => {
				await change((secrets) => {
					delete secrets[id];
				}, ctx);
				return null;
			},
			of: async ({ bot }, ctx) => {
				const own = Object.values(kept.value.secrets).filter(({ shown }) => shown.bots.includes(bot));
				const opened = own.map(async ({ shown, value }) => {
					try {
						const text = new TextDecoder().decode(await sealing.unseal({ sealed: value }, ctx));
						return [{ name: shown.name, sites: shown.sites, value: text }];
					} catch (error) {
						// Restored on a machine without the key: the person types it in again.
						console.warn(`blocklings: the secret ${shown.name} can't be opened:`, error);
						return [];
					}
				});
				return (await Promise.all(opened)).flat();
			},
		};
	});
}
