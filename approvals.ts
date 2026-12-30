// What a bot must ask before it does: an action in a connected app that changes something others see, and a change to
// who it is. The call itself waits, in a task that outlasts restarts, until a person answers its request.

import {
	type Context,
	type JsonValue,
	type RequestId,
	type SessionId,
	SessionRequestWrites,
	type Static,
} from "@earendil-works/pi-roam/v1";
import {
	chord,
	hook,
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	ToolTask,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import { appTool, composioCall, type Inner, toolWords, weigh } from "./actions.ts";
import { REMOVE_BOT } from "./bot-tools.ts";
import { PROPOSE_BOT_SOUL, REMOVE_BOT_ROUTINE, SET_CONNECTOR } from "./chief-tools.ts";
import { ActionApproval, type Profile, SoulApproval } from "./contract.ts";
import type { Approvals } from "./model.ts";
import { blocklingsPlugin } from "./plugin.ts";
import { REMOVE_SPACE } from "./space-tools.ts";
import type { BotRef } from "./worker.ts";

export const PROPOSE_SOUL = "propose_soul";
const DETAILS_MAX = 20_000;
const REMOVED = "Its chat, routines and computer are gone for good. Its memory is kept in the _archive folder.";

/** What was asked about in a call's task: the request, and the call as the person read it. */
type Asked = { readonly request: RequestId; readonly call: string };
const ASKED = blocklingsPlugin.id("asked");

type Args = Readonly<Record<string, JsonValue>>;

/** An MCP server a session holds: its thing, and what its tools are named after. */
export type HeldServer = { readonly server: string; readonly name: string };

/** `servers`: those the session holds now. */
export function approvalHook(session: SessionId, bot: BotRef, profile: Profile, servers: () => readonly HeldServer[]) {
	return hook(ToolTask, {
		beforeTool: async (call, api, context) => {
			const args = call.arguments as Args;
			const asking = questionOf(call.name, args, profile, approvalsFor(call.name, profile, servers()));
			if (asking === undefined) return undefined;
			const told = JSON.stringify(args);
			const asked = await api.memo<Asked>(ASKED, context);
			if (asked !== undefined && asked.call !== told)
				return { block: "The call changed after the person was asked about it." };
			if (asking === "allowed") {
				if (asked !== undefined) await withdraw(session, asked.request, context);
				return undefined;
			}
			if (told.length > DETAILS_MAX) return { block: "This is too long to show the person whole. Make it shorter." };
			const settled = asked === undefined ? undefined : await api.readSignal(RequestSettled, asked.request, context);
			if (settled?.kind === "value") {
				const answer = answerOf(settled.value);
				if (answer === "always") {
					const tool = asking === "soul" ? call.name : asking.tool;
					await chord((ctx) => bot.allowAlways!({ tool }, ctx), context);
				}
				return answer === "no" ? { block: refusal(settled.value) } : undefined;
			}
			const gated = withRequestInvocation(
				{ conversationId: api.conversationId, callId: call.id, taskId: api.taskId },
				context,
			);
			let receipt: Awaited<ReturnType<typeof raiseAsAgents>>;
			try {
				receipt = await (asking === "soul"
					? raiseAsAgents(
							SoulApproval,
							{ input: await soulInput(bot, profile, call.name, args, context), why: "" },
							gated,
						)
					: raiseAsAgents(ActionApproval, { input: asking, why: "" }, gated));
			} catch (error) {
				// The plugin is reloading: wait on what was asked already.
				if (asked === undefined) throw error;
				return { sleep: { signals: [RequestSettled.key(asked.request)] } };
			}
			if (asked === undefined) await api.memo<Asked>(ASKED, { request: receipt.request, call: told }, context);
			if (receipt.status !== "open" && receipt.status !== "resolved")
				return { block: "The question was closed without an answer." };
			return { sleep: { signals: [RequestSettled.key(receipt.request)] } };
		},
	});
}

type Question = Static<typeof ActionApproval.input>;

/** A server's name as Pi Roam puts it into its tools' names (`namePart` of its mcp plugin, which gives it to nobody). */
const namePart = (name: string) =>
	name
		.replace(/[^A-Za-z0-9]+/g, "_")
		.replace(/^_|_$/g, "")
		.slice(0, 30)
		.replace(/_$/, "") || "server";

/**
 * Whether a call of a connected app's tool asks first: what the person set for its connector, else for the bot. The
 * connector is found by its server, never by a name alone, which a server can share or change. A call that can't be told
 * to be of one server asks if anything set for this bot does.
 */
export function approvalsFor(
	tool: string,
	{ settings, connectors }: Pick<Profile, "settings" | "connectors">,
	servers: readonly HeldServer[],
): Approvals {
	const known = appTool(tool);
	if (known === undefined || connectors.length === 0) return settings.approvals;
	const named = servers.filter(({ name }) => namePart(name) === known.app);
	if (named.length === 1)
		return connectors.find(({ server }) => server === named[0]!.server)?.approvals ?? settings.approvals;
	return connectors.some(({ approvals }) => approvals === "ask") ? "ask" : settings.approvals;
}

/**
 * What to ask before a call: nothing for one of no concern here, `"allowed"` for one that would ask but may go.
 * `approvals`: what holds in the connected app it is of (`approvalsFor`).
 */
export function questionOf(
	name: string,
	args: Args,
	profile: Profile,
	approvals: Approvals = profile.settings.approvals,
): Question | "soul" | "allowed" | undefined {
	if (name === PROPOSE_SOUL || name === PROPOSE_BOT_SOUL) return "soul";
	if (name === SET_CONNECTOR) {
		if (args.on === false) return undefined;
		const [connector, to] = [String(args.connector ?? ""), nameOf(profile, args.bot)];
		const details = `connector: ${connector}\nfor: ${to}\nIt can use everything this connector is signed in to.`;
		return {
			bot: profile.name,
			app: "Blocklings",
			tool: name,
			action: "give a bot a connector",
			details,
			always: false,
		};
	}
	if (name === REMOVE_BOT_ROUTINE) {
		if (profile.settings.approvals === "allow") return "allowed";
		const details = `routine: ${String(args.title ?? "")}\nof: ${nameOf(profile, args.bot)}\nIt is gone for good.`;
		return {
			bot: profile.name,
			app: "Blocklings",
			tool: name,
			action: "remove a bot’s routine",
			details,
			always: false,
		};
	}
	if (name === REMOVE_BOT) {
		// A Chief sees to all bots, so it asks whatever its settings say.
		if (profile.settings.approvals === "allow" && !profile.chief) return "allowed";
		const details = `name: ${String(args.name ?? "")}\n${REMOVED}`;
		return { bot: profile.name, app: "Blocklings", tool: name, action: "remove a bot", details, always: false };
	}
	if (name === REMOVE_SPACE) {
		if (profile.settings.approvals === "allow") return "allowed";
		const details = `name: ${String(args.name ?? "")}\nIts page and its data are gone for good.`;
		return { bot: profile.name, app: "Blocklings", tool: name, action: "remove a space", details, always: false };
	}
	const known = appTool(name);
	if (known === undefined) return undefined;
	const inside = composioCall(known.tool, args);
	if (inside === "free") return undefined;
	if (inside !== undefined) return askOfComposio(name, known.app, args, inside, profile, approvals);
	const weight = weigh(known.tool);
	if (weight === "free") return undefined;
	if (weight === "asks" && (approvals === "allow" || profile.allowed.includes(name))) return "allowed";
	return {
		bot: profile.name,
		app: known.app.replaceAll("_", " "),
		tool: name,
		action: toolWords(known.tool).toLowerCase(),
		details: detailsOf(args),
		// Paying asks every time.
		always: weight === "asks",
	};
}

/**
 * A call of Composio's is what the actions in it are: free when each is, and "always allow" is of one action, never of
 * the tool they all go through.
 */
function askOfComposio(
	name: string,
	app: string,
	args: Args,
	inside: { readonly actions: readonly Inner[] } | "any",
	profile: Profile,
	approvals: Approvals,
): Question | "allowed" | undefined {
	const shown = { bot: profile.name, app: app.replaceAll("_", " ") };
	if (inside === "any") {
		const action = toolWords(appTool(name)!.tool).toLowerCase();
		return { ...shown, tool: name, action, details: detailsOf(args), always: false };
	}
	const { actions } = inside;
	const slugs = [...new Set(actions.map(({ slug }) => slug))].filter((slug) => weigh(slug) !== "free");
	if (slugs.length === 0) return undefined;
	const pays = slugs.some((slug) => weigh(slug) === "pays");
	const keyOf = (slug: string) => `mcp__${app}__${slug}`;
	const allowed = (slug: string) => profile.allowed.includes(keyOf(slug));
	if (!pays && (approvals === "allow" || slugs.every(allowed))) return "allowed";
	const only = slugs.length === 1 && !pays;
	return {
		...shown,
		tool: only ? keyOf(slugs[0]!) : name,
		action: slugs.map((slug) => toolWords(slug).toLowerCase()).join(", "),
		details: actions
			.map((action) => `${toolWords(action.slug)}\n${detailsOf(action.args as Args)}`.trim())
			.join("\n\n")
			.slice(0, DETAILS_MAX),
		always: only,
	};
}

/** A call's arguments as a person reads them, a line each. */
export function detailsOf(args: Args): string {
	return Object.entries(args)
		.map(
			([key, value]) =>
				`${key
					.replace(/([a-z])([A-Z])/g, "$1 $2")
					.replaceAll("_", " ")
					.toLowerCase()}: ${typeof value === "string" ? value : JSON.stringify(value)}`,
		)
		.join("\n")
		.slice(0, DETAILS_MAX);
}

/** A bot as the person knows it, by the id or name a Chief gave. */
const nameOf = ({ direct }: Profile, named: JsonValue | undefined) =>
	direct.find(({ id }) => id === named)?.name ?? String(named ?? "");

type Soul = { bot: string; before: string; after: string };

async function soulInput(
	bot: BotRef,
	profile: Profile,
	tool: string,
	args: Args,
	context: Context,
): Promise<Soul | (Soul & { by: string })> {
	if (tool === PROPOSE_BOT_SOUL) {
		const other = String(args.bot ?? "");
		const was = await chord((ctx) => bot.readOther!({ bot: other, path: "soul.md" }, ctx), context);
		return { bot: nameOf(profile, other), before: was, after: String(args.text ?? ""), by: profile.name };
	}
	const before = await chord((ctx) => bot.readMemory!({ path: "soul.md" }, ctx), context);
	return { bot: profile.name, before, after: String(args.text ?? "") };
}

function answerOf({ status, result }: RequestSettledValue): "once" | "always" | "no" {
	if (status !== "resolved" || typeof result !== "object" || result === null || !("allow" in result)) return "no";
	const { allow } = result;
	if (allow === "always") return "always";
	return allow === true || allow === "once" ? "once" : "no";
}

function refusal({ status }: RequestSettledValue): string {
	if (status === "expired") return "Nobody answered in time.";
	if (status === "closed") return "The question was closed without an answer.";
	return "The person said no. Don't try it another way; ask what they'd like instead.";
}

async function withdraw(session: SessionId, request: RequestId, context: Context): Promise<void> {
	try {
		await chord(async (ctx) => {
			await (await ctx.get(SessionRequestWrites, { session })).withdraw({ request }, ctx);
		}, context);
	} catch {
		// Only the question stays: the call goes on either way.
	}
}
