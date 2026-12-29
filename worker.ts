// A bot in its sessions: who it is (its standing files, fixed for as long as a context lasts), its memory and routine
// tools, the approvals its actions wait for, and saving what matters before its context condenses.

import { agentTool, contribute, defineFacet, type Reference, withTicks } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { SubagentToolsKind } from "@earendil-works/pi-roam/v1/subagents";
import { type ConversationId, chord, hook, ToolTask, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { againWhen, shownText, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { approvalHook } from "./approvals.ts";
import { botTools } from "./bot-tools.ts";
import { computerTools } from "./computer-tools.ts";
import { contributeComputers } from "./computer-worker.ts";
import { condenseHook, condenseTool } from "./condense.ts";
import { ComputerKind, PLAN_KINDS, type Profile, ProfileKind } from "./contract.ts";
import { groupHooks } from "./group-chats.ts";
import { memoryTools, proposeSoulTool } from "./memory-tools.ts";
import { PLANS } from "./model.ts";
import { contributePlans } from "./plan-worker.ts";
import { blocklingsPlugin } from "./plugin.ts";
import { groupsText, openingText } from "./prompt.ts";
import { routineTools } from "./routine-tools.ts";
import { spaceTools } from "./space-tools.ts";
import { visualTools } from "./visual-tools.ts";

const use = (ref: Reference<typeof ProfileKind.contract>) => withTicks(ref, "use");
/** A bot's profile as its own sessions hold it. */
export type BotRef = NonNullable<ReturnType<typeof use>>;

/** Starts a helper on the model set for helpers, unless the bot named another. */
function helperModelHook({ settings: { helperModel } }: Profile) {
	const spawn = agentTool(SubagentToolsKind.name, "spawn");
	return hook(ToolTask, {
		beforeTool: async (call) =>
			call.name !== spawn || helperModel === null || (call.arguments.model ?? null) !== null
				? undefined
				: { arguments: { ...call.arguments, model: helperModel } },
	});
}

export default defineFacet((host, own) => {
	contributeComputers(host);
	thingHarness(own, ComputerKind);
	contributePlans(host, own);
	for (const plan of PLANS) thingHarness(own, PLAN_KINDS[plan]);
	// The session's id is a registry's, which only an object of the plugin's own reads.
	contribute(host, blocklingsPlugin.id("bot"), (self) => {
		const here = self.registry(WorkerRuntime).value.session;
		thingHarness(self, ProfileKind, (things, session) => {
			const held = things.at(-1);
			const bot = held === undefined ? undefined : use(held.ref);
			if (bot === undefined) return {};
			const profile = bot.profile.value;
			if (profile.role === "none") return {};
			const isMain = (id: ConversationId) => conversationKey(id) === session.agent.main.value;
			return {
				description:
					"This bot's routines (work it does on a schedule or when something happens) and the person's spaces (pages, dashboards and widgets it makes for them).",
				tools: [
					...memoryTools(bot),
					...routineTools(bot, profile.role),
					...spaceTools(bot),
					...visualTools(bot, profile.role),
					...computerTools(bot, isMain),
					...botTools(bot, profile.role),
					proposeSoulTool(bot),
					condenseTool,
				],
				hooks: [
					approvalHook(here, bot, profile),
					helperModelHook(profile),
					...groupHooks({ session: here, bot, isMain }),
					condenseHook({
						condenseAt: profile.settings.condenseAt,
						isMain,
						compactAt: (model, reserveTokens, context) =>
							chord(async (ctx) => {
								const conversation = session.agent.main.value;
								const configure = withTicks(session.agent, "configure");
								if (conversation === null || configure === undefined) return;
								const compaction = { modelOverrides: { [model]: { reserveTokens } } };
								await configure.setCompaction({ conversation, compaction }, ctx);
							}, context),
						ask: async (why, after, context) =>
							void (await chord((ctx) => bot.askToCondense({ why, after }, ctx), context)),
					}),
				],
				prompt: [
					{
						key: "blockling",
						// The files as they were when this context began: a change to one later is in the chat already, and
						// a changed start would make the provider read the whole chat again.
						render: async ({ shown }, context) =>
							shownText(shown, "blockling") ??
							openingText(profile, await chord((ctx) => bot.opening({}, ctx), context)),
					},
					{ key: "group-chats", render: () => groupsText(profile) },
				],
				again: againWhen([bot.profile], (now) => JSON.stringify(now)),
			};
		});
	});
});
