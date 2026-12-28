// What a person is to hear about, told from how things stand each second: nothing that was so before, nothing they are
// looking at, and nothing they saw within a moment of it. Plain data in and out.

import { FIRST_WANTS, type Wants } from "./contract.ts";

/** A thing that may have something new. */
export type Source = {
	/** Its notification's name: a newer one takes the place of the one before. */
	readonly tag: string;
	readonly about: keyof Wants;
	/** Rises with each thing worth telling: a time, a message's number. */
	readonly mark: number;
	/** Up to where the person has seen it. */
	readonly seen: number;
	/** Parts of an address that mean it is before their eyes. */
	readonly places: readonly string[];
};

export type News = {
	readonly tell: readonly Source[];
	/** Tags told about that the person has seen since. */
	readonly clear: readonly string[];
};

/** How long someone may take to see it where they are, before their phone rings. */
export const GRACE = 2500;

type Known = { mark: number; due: number | undefined; told: boolean };

export class Watcher {
	readonly #known = new Map<string, Known>();
	#began = false;

	/** Things as they stand at `now`, with the addresses before the person's eyes. */
	look(sources: readonly Source[], looking: readonly string[], now: number, wants: Wants = FIRST_WANTS): News {
		const tell: Source[] = [];
		const clear: string[] = [];
		const there = new Set<string>();
		for (const source of sources) {
			const { tag, mark } = source;
			there.add(tag);
			let known = this.#known.get(tag);
			if (known === undefined) {
				// What stands as the watch begins is no news. What comes later is, from its first word.
				known = { mark: this.#began ? Number.NEGATIVE_INFINITY : mark, due: undefined, told: false };
				this.#known.set(tag, known);
			}
			const watched = source.places.some((place) => looking.some((at) => at.includes(place)));
			if (mark > known.mark) {
				known.mark = mark;
				if (mark > source.seen) known.due ??= now + GRACE;
			}
			if (watched || source.seen >= known.mark) {
				known.due = undefined;
				if (known.told) clear.push(tag);
				known.told = false;
			} else if (known.due !== undefined && now >= known.due) {
				known.due = undefined;
				if (wants[source.about]) {
					known.told = true;
					tell.push(source);
				}
			}
		}
		for (const [tag, known] of this.#known) {
			if (there.has(tag)) continue;
			if (known.told) clear.push(tag);
			this.#known.delete(tag);
		}
		this.#began = true;
		return { tell, clear };
	}
}
