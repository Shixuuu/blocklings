// A bot in its sessions: who it is (its standing files, fixed for as long as a context lasts), its memory and routine
// tools, the approvals its actions wait for, and saving what matters before its context condenses.

import {
	agentTool,
	type Context,
	contribute,
	defineFacet,
	type Reference,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { SubagentToolsKind } from "@earendil-works/pi-roam/v1/subagents";
import {
	type ConversationId,
	chord,
	GenerationTask,
	hook,
	ToolTask,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	type HeldThing,
	HeldThings,
	shownText,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { approvalHook, type HeldServer } from "./approvals.ts";
import { botTools } from "./bot-tools.ts";
import { chiefTools } from "./chief-tools.ts";
import { computerTools } from "./computer-tools.ts";
import { contributeComputers } from "./computer-worker.ts";
import { condenseHook, condenseTool } from "./condense.ts";
import { ComputerKind, PLAN_KINDS, type Profile, ProfileKind } from "./contract.ts";
import { groupHooks, wordsOf } from "./group-chats.ts";
import { FILING, memoryTools, proposeSoulTool } from "./memory-tools.ts";
import { PLANS } from "./model.ts";
import { phoneTools } from "./phone/tools.ts";
import { contributePlans } from "./plan-worker.ts";
import { blocklingsPlugin } from "./plugin.ts";
import { previewOf } from "./preview.ts";
import { chiefText, groupsText, openingText } from "./prompt.ts";
import { routineTools } from "./routine-tools.ts";
import { serveRunLines } from "./run-line-worker.ts";
import { secretTools } from "./secret-tools.ts";
import { spaceTools } from "./space-tools.ts";
import { boardHook, doingHook, taskTools } from "./tasks/tools.ts";
import { visualTools } from "./visual-tools.ts";

const use = (ref: Reference<typeof ProfileKind.contract>) => withTicks(ref, "use");
/** A bot's profile as its own sessions hold it. */
export type BotRef = NonNullable<ReturnType<typeof use>>;

/** The servers of `things`, what a session holds of the MCP server kind, whose tools it has. */
function serversOf(things: readonly HeldThing[]): HeldServer[] {
	// The slot is that kind's, which its list doesn't say.
	return (things as readonly unknown[] as readonly HeldThing<typeof McpServerKind>[]).flatMap(
		({ thing, ref, granted }) => {
			const read = granted.has("use") ? withTicks(ref, "use") : undefined;
			return read === undefined ? [] : [{ server: String(thing), name: read.alias.value || ref.name.value }];
		},
	);
}

/** Starts a helper on the model set for helpers, unless the bot named another. */
function helperModelHook({ role, settings }: Profile) {
	// In the background helpers think with what the run does (`auto/chain.ts`), which is what they get unasked.
	const helperModel = role === "background" ? null : settings.helperModel;
	const spawn = agentTool(SubagentToolsKind.name, "spawn");
	return hook(ToolTask, {
		beforeTool: async (call) =>
			call.name !== spawn || helperModel === null || (call.arguments.model ?? null) !== null
				? undefined
				: { arguments: { ...call.arguments, model: helperModel } },
	});
}

/** Has a chat's answer stand under its name in the list. */
function lineHook(bot: BotRef, isMain: (conversation: ConversationId) => boolean) {
	return hook(GenerationTask, {
		afterRun: async (run, api, context) => {
			const { role } = bot.profile.value;
			if (run.reason !== "answer" || (role !== "main" && role !== "side") || !isMain(api.conversationId)) return;
			const text = previewOf(wordsOf((await api.entry(run.answer, context))?.model ?? []));
			if (text === "") return;
			try {
				await chord((ctx) => bot.spoke!({ text }, ctx), context);
			} catch (error) {
				// Only the list is behind.
				console.warn("blocklings: a chat's line wasn't kept:", error);
			}
		},
	});
}

/**
 * Keeps the two sessions that settle a side chat, which read what others wrote, to what each may use. Its role is read
 * at each call: the session is made before it has one.
 */
function settlingHook(bot: BotRef) {
	return hook(ToolTask, {
		beforeTool: async ({ name }) => {
			const { role } = bot.profile.value;
			const refused = role === "scribe" || (role === "filer" && !FILING.has(name));
			return refused ? { block: "Not here: answer in words instead." } : undefined;
		},
	});
}

export default defineFacet((host, own) => {
	contributeComputers(host);
	serveRunLines(host);
	thingHarness(own, ComputerKind);
	contributePlans(host, own);
	for (const plan of PLANS) thingHarness(own, PLAN_KINDS[plan]);
	// The session's id is a registry's, which only an object of the plugin's own reads.
	contribute(host, blocklingsPlugin.id("bot"), (self) => {
		const here = self.registry(WorkerRuntime).value.session;
		const holding = self.registry(HeldThings);
		const servers = () => serversOf(holding.value?.things.get(McpServerKind.name) ?? []);
		thingHarness(self, ProfileKind, (things, session) => {
			const held = things.at(-1);
			const bot = held === undefined ? undefined : use(held.ref);
			if (bot === undefined) return {};
			const profile = bot.profile.value;
			const again = againWhen([bot.profile], (now) => JSON.stringify(now));
			if (profile.role === "none" || profile.role === "scribe") return { hooks: [settlingHook(bot)], again };
			// The files as they were when this context began: a change to one later is in the chat already, and a changed
			// start would make the provider read the whole chat again.
			const opening = {
				key: "blockling",
				render: async ({ shown }: { readonly shown: Parameters<typeof shownText>[0] }, context: Context) =>
					shownText(shown, "blockling") ??
					openingText(profile, await chord((ctx) => bot.opening({}, ctx), context)),
			};
			if (profile.role === "filer")
				return {
					description: "This bot's memory.",
					tools: memoryTools(bot),
					hooks: [settlingHook(bot)],
					prompt: [opening],
					again,
				};
			const isMain = (id: ConversationId) => conversationKey(id) === session.agent.main.value;
			return {
				description:
					"This bot's routines (work it does on a schedule or when something happens) and the person's spaces (pages, dashboards and widgets it makes for them).",
				tools: [
					...memoryTools(bot),
					...routineTools(bot, profile.role),
					...taskTools(bot),
					...spaceTools(bot),
					...visualTools(bot, profile.role),
					...computerTools(bot, isMain),
					...botTools(bot, profile.role),
					...secretTools(profile),
					...phoneTools(bot, profile.phone),
					...(profile.chief ? chiefTools(bot, profile.role) : []),
					proposeSoulTool(bot),
					condenseTool,
				],
				hooks: [
					approvalHook(here, bot, profile, servers),
					helperModelHook(profile),
					...groupHooks({ session: here, bot, isMain }),
					lineHook(bot, isMain),
					doingHook(bot),
					boardHook(bot, isMain),
					condenseHook({
						condenseAt: profile.settings.condenseAt,
						isMain,
						compactAt: (model, reserveTokens, context) =>
							chord(async (ctx) => {
								const conversation = session.agent.main.value;
								const configure = withTicks(session.agent, "configure");
								if (conversation === null || configure === undefined) return;
								// A list: it has a value only while followed, so it is followed for this read.
								const { rows } = await until(configure.settings, () => true, ctx);
								const was = rows.find((row) => row.conversation === conversation)?.compaction;
								const own = was?.modelOverrides?.[model];
								if (
									was?.backgroundTokens === 0 &&
									own?.backgroundTokens === 0 &&
									own.reserveTokens === reserveTokens
								)
									return;
								const compaction = {
									...was,
									backgroundTokens: 0,
									modelOverrides: {
										...was?.modelOverrides,
										[model]: { ...own, reserveTokens, backgroundTokens: 0 },
									},
								};
								await configure.setCompaction({ conversation, compaction }, ctx);
							}, context),
						ask: async (why, after, context) =>
							void (await chord((ctx) => bot.askToCondense({ why, after }, ctx), context)),
					}),
				],
				prompt: [
					opening,
					{ key: "group-chats", render: () => groupsText(profile) },
					{ key: "chief", render: () => chiefText(profile) },
				],
				again,
			};
		});
	});
});
