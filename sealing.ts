// Sealing text with Pi's own key. On a Pi just made the key may not be there for a moment yet, while the plugin already
// has something to keep: then it is tried again, a few times.

import { type Context, type Ctx, type Reference, sleep } from "@earendil-works/pi-roam/v1";
import type { Sealed, Secrets } from "@earendil-works/pi-roam/v1/server/secrets";

const KEY_MISSING = "pi.secrets.key-missing";
const TRIES = 20;
const PAUSE = 100;

export async function sealText(secrets: Reference<typeof Secrets>, text: string, context: Context): Promise<Sealed> {
	for (let left = TRIES; ; left--) {
		try {
			return await secrets.seal({ value: new TextEncoder().encode(text) }, context as Ctx);
		} catch (error) {
			if (left === 0 || (error as { readonly code?: unknown }).code !== KEY_MISSING) throw error;
			await sleep(PAUSE, context);
		}
	}
}
