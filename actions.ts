// What a call of a connected app's tool does, told from its name: reading and drafting is free, paying always asks, and
// everything else that changes something asks first. A name that says nothing known counts as a change.

export type Weight = "free" | "asks" | "pays";

const PAY = /^(pay|pays|payment|payout|purchase|buy|order|checkout|charge|refund|transfer|withdraw|donate)$/;
const READ =
	/^(get|list|search|read|fetch|find|query|view|show|retrieve|lookup|look|describe|resolve|check|count|whoami|about|browse|crawl|extract|map|download|export|summarize|analyze|compare|suggest|preview|validate|ping|status|help|docs|research|web|answer)$/;
/** Verbs that make a thing others see, or change one, wherever they stand in the name. */
const CHANGE =
	/^(send|post|publish|share|delete|remove|create|add|update|edit|write|set|move|archive|invite|merge|close|open|assign|upload|run|execute|trigger|reply|comment|cancel|approve|submit|insert|append|duplicate|rename|replace|modify|clear|overwrite|restore|revoke|grant|deploy|push|fork|respond|forward|subscribe|unsubscribe|label|mark|trash)$/;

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

/** One action inside a call of Composio's: its slug there ("GMAIL_SEND_EMAIL") and what it is given. */
export type Inner = { readonly slug: string; readonly args: Readonly<Record<string, unknown>> };

/**
 * What a call of Composio's own tools does. All its apps' actions go through one tool, whose name says nothing of them:
 * `actions` are the ones inside. `"free"`: it only looks. `"any"`: it can do anything, paying too (code that runs there,
 * or a call that can't be read). `undefined`: judged by its name, as any other tool.
 */
export function composioCall(
	tool: string,
	args: Readonly<Record<string, unknown>>,
): { readonly actions: readonly Inner[] } | "free" | "any" | undefined {
	const name = tool.toUpperCase();
	if (!name.startsWith("COMPOSIO_")) return undefined;
	switch (name) {
		case "COMPOSIO_SEARCH_TOOLS":
		case "COMPOSIO_GET_TOOL_SCHEMAS":
		case "COMPOSIO_WAIT_FOR_CONNECTIONS":
			return "free";
		case "COMPOSIO_MULTI_EXECUTE_TOOL": {
			if (!Array.isArray(args.tools) || args.tools.length === 0) return "any";
			const actions: Inner[] = [];
			for (const one of args.tools as readonly unknown[]) {
				const { tool_slug: slug, arguments: given } = Object(one) as { tool_slug?: unknown; arguments?: unknown };
				// Composio's own tools inside could hold anything again.
				if (typeof slug !== "string" || !/^[a-z0-9_]{3,120}$/i.test(slug) || /^composio_/i.test(slug)) return "any";
				actions.push({ slug: slug.toUpperCase(), args: Object(given) as Inner["args"] });
			}
			return { actions };
		}
		case "COMPOSIO_REMOTE_WORKBENCH":
		case "COMPOSIO_REMOTE_BASH_TOOL":
		case "COMPOSIO_PROXY_EXECUTE":
			return "any";
		default:
			return undefined;
	}
}
