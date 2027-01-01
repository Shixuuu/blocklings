// The places in Pi the bots live in: the one `Home`, a place per bot, its sessions, and what a bot's quiet place shows
// of what is above it. Everything a bot can reach is decided here.

import {
	type Ctx,
	idOf,
	NO_KIND,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	type ThingId,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ContextToolsKind } from "@earendil-works/pi-roam/v1/context";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { CodemodeKind, type ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { setSessionInbox } from "@earendil-works/pi-roam/v1/server/agent-to-agent";
import { machineScratch } from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { AgentKind, ConversationChoice, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { SubagentToolsKind } from "@earendil-works/pi-roam/v1/subagents";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { BotPlace, Home } from "./contract.ts";
import type { Bot } from "./model.ts";
import { blocklingsPlugin } from "./plugin.ts";
import { sessionsOf } from "./turns.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

/**
 * The kinds from above every bot gets: something to think with, scripts, its own history, helpers, and file and shell
 * tools with This device for them to work on, as in any conversation of Pi's. All else (SSH hosts, the person's MCP
 * servers and skills) stays out.
 */
const SHOWN: ReadonlySet<string> = new Set([
	CodemodeKind.name,
	CodingToolsKind.name,
	ContextToolsKind.name,
	SubagentToolsKind.name,
	ThisDevice.name,
]);

/** Makes the Blocklings place in Pi for `person`. */
export async function makeHome(person: PersonId, ctx: ServerCtx): Promise<WorkspaceId> {
	const things = await ctx.get(Things, {});
	const pi = await things.pi({}, ctx);
	const by = { kind: "person", person } as const;
	return (await makeWorkspace(things, Home, { workspace: pi, name: "Blocklings", input: {}, by }, ctx)).workspace;
}

/** Whether a workspace is still there (a person may have deleted it in Settings). */
export async function isThere(workspace: string, ctx: ServerCtx): Promise<boolean> {
	if (workspace === "") return false;
	try {
		return (await ctx.get(Workspace, { workspace: workspace as WorkspaceId })).info.value.present;
	} catch {
		return false;
	}
}

/** Makes bot `bot`'s place in `home`, with its profile. */
export async function makeBotPlace(
	args: { readonly home: string; readonly bot: string; readonly name: string; readonly person: PersonId },
	ctx: ServerCtx,
): Promise<WorkspaceId> {
	const things = await ctx.get(Things, {});
	const by = { kind: "person", person: args.person } as const;
	const make = { workspace: args.home as WorkspaceId, name: args.name, input: { bot: args.bot }, by };
	return (await makeWorkspace(things, BotPlace, make, ctx)).workspace;
}

/** What a new session in `workspace` thinks with by Pi's own defaults; `null`: none is set. */
export async function defaultModel(workspace: string, ctx: ServerCtx): Promise<ModelChoice | null> {
	return (await nearestDefaults(workspace as WorkspaceId, ctx)).model ?? null;
}

/** Makes a session of a bot's in its place. */
export async function makeBotSession(
	args: {
		readonly place: string;
		readonly name: string;
		readonly model: ModelChoice | null;
		/** Chosen when neither `model` nor Pi's own default is. */
		readonly otherwise?: ModelChoice | null;
		readonly bot: string;
		/** `name` stands in until the first message names it. */
		readonly unnamed?: boolean;
	},
	ctx: ServerCtx,
): Promise<SessionId> {
	const things = await ctx.get(Things, {});
	const by = { kind: "plugin", plugin: blocklingsPlugin.name } as const;
	const workspace = args.place as WorkspaceId;
	// The bot's own place is quiet: Pi's defaults are hidden there, so they are read from the one above it.
	const above = (await ctx.get(Workspace, { workspace })).info.value.parent ?? workspace;
	const model = args.model ?? (await defaultModel(above, ctx)) ?? args.otherwise ?? null;
	const home = await folderOf({ id: args.bot, place: args.place }, ctx);
	const location = home === null ? null : ({ kind: "folder", location: home } as const);
	const input = { shared: true, model, location, nameFromFirstMessage: args.unnamed === true };
	const make = { workspace, name: args.name, input, by };
	const session = (await makeWorkspace(things, SessionWorkspace, make, ctx)).workspace as string as SessionId;
	await openInbox(session, false, ctx);
	await noBackgroundCompaction(session, ctx);
	return session;
}

/**
 * Switches Pi Roam's background compaction off in a session's main conversation, before its first turn: it would cut in
 * before the bot is asked to condense (`condense.ts`). A failure here only leaves that to the first request.
 */
export async function noBackgroundCompaction(session: string, ctx: ServerCtx): Promise<void> {
	try {
		const agent = await agentOf(session, ctx);
		if (agent === undefined) return;
		const conversation = agent.main.value ?? ROOT_MAIN;
		const { rows } = await until(agent.settings, () => true, ctx);
		const was = rows.find((row) => row.conversation === conversation)?.compaction;
		if (was?.backgroundTokens === 0) return;
		await agent.setCompaction({ conversation, compaction: { ...was, backgroundTokens: 0 } }, ctx);
	} catch (error) {
		console.warn("blocklings: a chat's background compaction stays on for now:", error);
	}
}

/** Has a session take messages from the bots of its network, or only their replies. */
export async function openInbox(session: string, open: boolean, ctx: ServerCtx): Promise<void> {
	await setSessionInbox(session as SessionId, open ? "open" : "replies", ctx);
}

/** What a session thinks with; `null`: nothing chosen. */
export async function modelOf(session: string, ctx: ServerCtx): Promise<ModelChoice | null> {
	const agent = await agentOf(session, ctx);
	return agent === undefined ? null : until(agent.model, () => true, ctx);
}

/** What a session's main conversation thinks with, also when the person chose it there; `null`: nothing chosen. */
export async function chatModel(session: string, ctx: ServerCtx): Promise<ModelChoice | null> {
	const conversation = (await agentOf(session, ctx))?.main.value ?? ROOT_MAIN;
	const choice = await ctx.get(ConversationChoice, { session: session as SessionId, conversation });
	return until(choice.model, () => true, ctx);
}

/** Why a session's last run ended without an answer, in the words that came with it; `""`: nobody said. */
export async function whyStopped(session: string, ctx: ServerCtx): Promise<string> {
	const run = await endOf(session, ctx);
	if (run?.kind === "failed") return run.detail || run.reason;
	return run?.kind === "stopped" ? "It was stopped." : "";
}

/** How a session's main conversation stands, or how its last run ended; `undefined`: there is none. */
export async function endOf(session: string, ctx: ServerCtx) {
	const agent = await agentOf(session, ctx);
	if (agent === undefined) return undefined;
	const { rows } = await until(agent.conversations, () => true, ctx);
	return rows.find(({ conversation }) => conversation === agent.main.value)?.run;
}

/** Whether a session works, waits for a person, failed, or none of it. */
export async function attentionOf(session: string, ctx: ServerCtx) {
	if (!(await isThere(session, ctx))) return "none" as const;
	const { activity } = await ctx.get(Workspace, { workspace: session as WorkspaceId });
	return activity === undefined ? ("none" as const) : (await until(activity, () => true, ctx)).attention;
}

async function agentOf(session: string, ctx: ServerCtx) {
	const workspace = session as WorkspaceId;
	const list = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "here" });
	const { rows } = await until(list.list, () => true, ctx);
	const thing = rows[0] === undefined ? undefined : idOf(AgentKind, rows[0]);
	return thing === undefined
		? undefined
		: withTicks(await ctx.get(AgentKind.contract, { workspace, thing }), "configure");
}

/** Shows a bot's place exactly what it may have from above: `SHOWN`, every model provider and the things `also`. */
export async function showToBot(place: string, also: ReadonlySet<string>, ctx: ServerCtx): Promise<void> {
	const workspace = place as WorkspaceId;
	const list = await ctx.get(ThingsList, { workspace, kind: NO_KIND, from: "above" });
	// The list has a value only while someone follows it.
	const { rows } = await until(list.list, () => true, ctx);
	const held = await ctx.get(Workspace, { workspace });
	const hide = withTicks(held, "hide");
	if (hide === undefined) throw new Error("May not choose what this bot gets.");
	for (const row of rows) {
		const wanted = SHOWN.has(row.kind) || row.implements === ModelProvider.name || also.has(row.thing);
		if (wanted === row.hidden) await hide.hideThing({ thing: row.thing as ThingId, shown: wanted }, ctx);
	}
}

/** Renames a place or a session. */
export async function renamePlace(workspace: string, name: string, ctx: ServerCtx): Promise<void> {
	const rename = withTicks(await ctx.get(Workspace, { workspace: workspace as WorkspaceId }), "rename");
	if (rename === undefined) throw new Error("May not rename this.");
	await rename.setName({ name }, ctx);
}

/** Removes a place or a session with everything in it; nothing when it is gone already. */
export async function removePlace(workspace: string, ctx: ServerCtx): Promise<void> {
	const above = await aboveOf(workspace, ctx);
	await above?.removeWorkspace({ workspace: workspace as WorkspaceId }, ctx);
}

/** Puts a place or a session away, for a person to restore; nothing when it is gone already. */
export async function archivePlace(workspace: string, ctx: ServerCtx): Promise<void> {
	const above = await aboveOf(workspace, ctx);
	await above?.archiveWorkspace({ workspace: workspace as WorkspaceId, archived: true }, ctx);
}

/** The place a workspace is in, to move it out of; `undefined`: it is gone, or in none. */
async function aboveOf(workspace: string, ctx: ServerCtx) {
	if (!(await isThere(workspace, ctx))) return undefined;
	const { info } = await ctx.get(Workspace, { workspace: workspace as WorkspaceId });
	const { parent } = info.value;
	if (parent === null) return undefined;
	const move = withTicks(await ctx.get(Workspace, { workspace: parent }), "move");
	if (move === undefined) throw new Error("May not remove this.");
	return move;
}

type Folder = { readonly machine: MachineId; readonly folder: string };

/**
 * A bot's own folder on This device, where all its sessions work: one of Pi's scratch folders, as a conversation gets
 * by default, but one for the bot rather than for each session. `null`: This device isn't here.
 */
async function folderOf({ id, place }: Pick<Bot, "id" | "place">, ctx: ServerCtx): Promise<Folder | null> {
	const machine = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId | "";
	if (machine === "") return null;
	const folder = await machineScratch(place as WorkspaceId, machine, id, ctx);
	return folder === null ? null : { machine, folder };
}

/** Brings a bot's sessions made by earlier versions up to date: they work in its folder. */
export async function settle(bot: Bot, ctx: ServerCtx): Promise<void> {
	const home = await folderOf(bot, ctx);
	if (home !== null) for (const session of sessionsOf(bot, [])) await workAt(session, home, ctx);
	for (const session of sessionsOf(bot, [])) await noBackgroundCompaction(session, ctx);
	if (bot.background !== "") await openInbox(bot.background, false, ctx);
}

/** Has a session's agents work at `location`, unless they do already. */
async function workAt(session: string, location: Folder, ctx: ServerCtx): Promise<void> {
	const agent = await agentOf(session, ctx);
	if (agent === undefined) return;
	const at = await until(agent.location, () => true, ctx);
	if (at?.machine === location.machine) return;
	const conversation = agent.main.value ?? undefined;
	await agent.moveLocation({ location }, ctx);
	if (conversation !== undefined) await agent.moveLocation({ conversation, location }, ctx);
}

/** Has a session think with `model` from now on. */
export async function chooseModel(session: string, model: ModelChoice, ctx: ServerCtx): Promise<void> {
	const agent = await agentOf(session, ctx);
	const conversation = agent?.main?.value;
	if (agent === undefined) return;
	await agent.setModel({ model }, ctx);
	if (conversation) await agent.setModel({ conversation, model }, ctx);
}
