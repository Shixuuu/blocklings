// When a phone's widgets are told to ask anew, before their own time comes: what waits for the person at once, spaces at
// most every few minutes. Plain data in and out.

const SPACES_REST = 5 * 60_000;
/** A widget that hasn't asked for so long is on no Home Screen any more. */
const GONE_AFTER = 24 * 3_600_000;

export type Stands = { readonly inbox: string; readonly spaces: string };

export class WidgetNews {
	#told: Stands | undefined;
	#spacesAt = 0;

	/** The kinds of widgets to tell at `now`, by what stands now and when each kind last asked. */
	look(stands: Stands, asked: Readonly<Record<string, number>>, now: number): ("inbox" | "spaces")[] {
		const told = this.#told ?? stands;
		const uses = (kind: string) => now - (asked[kind] ?? 0) < GONE_AFTER;
		const inbox = told.inbox !== stands.inbox;
		const spaces = told.spaces !== stands.spaces && now - this.#spacesAt >= SPACES_REST;
		if (spaces) this.#spacesAt = now;
		this.#told = { inbox: stands.inbox, spaces: spaces ? stands.spaces : told.spaces };
		return [
			...(inbox && uses("inbox") ? ["inbox" as const] : []),
			...(spaces && uses("spaces") ? ["spaces" as const] : []),
		];
	}
}
