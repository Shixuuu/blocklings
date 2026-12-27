// What a call of a connected app's tool does, told from its name: reading and drafting is free, paying always asks, and
// everything else that changes something asks first. A name that says nothing known counts as a change.

export type Weight = "free" | "asks" | "pays";

const PAY = /^(pay|pays|payment|payout|purchase|buy|order|checkout|charge|refund|transfer|withdraw|donate)$/;
const READ =
	/^(get|list|search|read|fetch|find|query|view|show|retrieve|lookup|look|describe|resolve|check|count|whoami|about|browse|crawl|extract|map|download|export|summarize|analyze|compare|suggest|preview|validate|ping|status|help|docs|research|web|answer)$/;
/** Verbs that make a thing others see, or change one, wherever they stand in the name. */
const CHANGE =
	/^(send|post|publish|share|delete|remove|create|add|update|edit|write|set|move|archive|invite|merge|close|open|assign|upload|run|execute|trigger|reply|comment|cancel|approve|submit|insert|append|duplicate|rename|restore|revoke|grant|deploy|push|fork|respond|forward|subscribe|unsubscribe|label|mark|trash)$/;

/** `mcp__<app>__<tool>`, as Pi names a connected app's tools; `undefined` for any other tool. */
export function appTool(name: string): { readonly app: string; readonly tool: string } | undefined {
	const match = /^mcp__(.+?)__(.+)$/.exec(name);
	return match === null ? undefined : { app: match[1]!, tool: match[2]! };
}

function wordsOf(tool: string): readonly string[] {
	return tool
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter(Boolean);
}

export function weigh(tool: string): Weight {
	const words = wordsOf(tool);
	const changes = words.some((word) => CHANGE.test(word));
	const reads = words.some((word) => READ.test(word));
	const drafts = words.some((word) => /^drafts?$/.test(word));
	// "list_payment_methods" reads; "create_payment_link" and "pay" move money.
	if (words.some((word) => PAY.test(word))) return reads && !changes ? "free" : "pays";
	if (drafts) return words.some((word) => /^(send|delete|remove|share|publish|post)$/.test(word)) ? "asks" : "free";
	if (changes) return "asks";
	return reads ? "free" : "asks";
}

/** A tool's name as a person reads it: "Send message in Gmail". */
export function toolWords(name: string): string {
	const known = appTool(name);
	const words = wordsOf(known?.tool ?? name).join(" ");
	const said = words.charAt(0).toUpperCase() + words.slice(1);
	return known === undefined ? said : `${said} in ${known.app.replaceAll("_", " ")}`;
}
