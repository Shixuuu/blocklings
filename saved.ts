// What a call of a memory tool saved, for the line that says so in the chat (memory-card.tsx). Plain data in and out. A
// settled script keeps its calls' arguments cut short; what it acted on (`subject`, memory-tools.ts) is kept whole.

import type { CardCall } from "@earendil-works/pi-roam/v1/web/transcript";

export type Saved =
	/** A claim noted in the day's log; `cut`: only its start is known. */
	| { readonly kind: "claim"; readonly text: string; readonly source: string; readonly cut: boolean }
	/** A file written whole; its text `undefined` where the chat didn't keep it all. */
	| { readonly kind: "file"; readonly path: string; readonly text: string | undefined };

export function savedBy({ name, args, subject }: Pick<CardCall, "name" | "args" | "subject">): Saved {
	const word = (key: string): { readonly text: string; readonly cut: boolean } => {
		const whole = (args.kind === "object" ? args.value[key] : undefined) ?? subject?.[key];
		if (typeof whole === "string") return { text: whole, cut: false };
		return args.kind === "cut" ? startOf(args.text, key) : { text: "", cut: false };
	};
	if (name === "propose_soul") {
		const text = word("text");
		return { kind: "file", path: "soul.md", text: text.cut ? undefined : text.text };
	}
	if (name === "write_memory") {
		const text = word("text");
		return { kind: "file", path: word("path").text, text: text.cut ? undefined : text.text };
	}
	const claim = word("claim");
	return { kind: "claim", text: claim.text, source: word("source").text, cut: claim.cut };
}

/** As much of the text under `key` as JSON cut somewhere still holds. */
function startOf(json: string, key: string): { readonly text: string; readonly cut: boolean } {
	const found = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)("?)`, "s").exec(json);
	if (found === null) return { text: "", cut: true };
	try {
		const text: unknown = JSON.parse(`"${found[1]}"`);
		return { text: typeof text === "string" ? text : "", cut: found[2] === "" };
	} catch {
		// Cut in the middle of an escape.
		return { text: found[1]!, cut: true };
	}
}
