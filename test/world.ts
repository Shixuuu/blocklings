// A real server with real session workers and a scripted model, and the machine's owner working through the hub.

import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { Hub } from "../contract.ts";
import { type Bot, DEFAULT_SETTINGS } from "../model.ts";

export { context };
const ROOT = fileURLToPath(new URL("../", import.meta.url));
/** What an install has not: a test server takes nothing from a plugin's own `node_modules`. */
const LEFT_OUT = new Set(["node_modules", ".git", "test", "android"]);

export type World = {
	readonly server: TestServer;
	readonly me: PagePerson;
	readonly folder: string;
	/** Runs `fn` as the owner, over a page's link. */
	as<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T>;
	bot(name: string, purpose?: string): Promise<Bot>;
	/** Says `text` in a session's chat; to `steer`, in the middle of what it does. */
	say(session: string, text: string, whenBusy?: "followUp" | "steer"): Promise<void>;
	/** Waits until a session's chat shows `text` and its run ended; the chat then. */
	hears(session: string, text: string): Promise<ConversationView>;
	/** The chat once `shows` it. */
	sees(session: string, shows: (view: ConversationView) => boolean): Promise<ConversationView>;
	close(): Promise<void>;
};

/** Starts it; the model answers `script` in turn, the last one repeating. */
export async function world(script: readonly string[]): Promise<World> {
	const folder = await mkdtemp(join(tmpdir(), "blocklings-"));
	process.env.BLOCKLINGS_HOME = join(folder, "memory");
	process.env.BLOCKLINGS_DATA = join(folder, "data");
	// Never this machine's own sign-ins: a test that wants some puts stand-ins there first.
	process.env.BLOCKLINGS_MACHINE ??= join(folder, "machine");
	for (const name of [
		"HF_TOKEN",
		"HUGGING_FACE_HUB_TOKEN",
		"HF_TOKEN_PATH",
		"HF_HOME",
		"XDG_CACHE_HOME",
		"COMPOSIO_CACHE_DIR",
	])
		delete process.env[name];
	// Nor the internet, for a logo.
	process.env.BLOCKLINGS_LOGOS ??= "http://127.0.0.1:9";
	const plugin = join(folder, "shixu-blocklings");
	await cp(ROOT, plugin, { recursive: true, filter: (path) => !LEFT_OUT.has(basename(path)) });
	const server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	const me = await owner(server, context);
	const as: World["as"] = async (fn) => (await server.client(me, context)).root(fn, context);
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(server, { workspace: pi, by: me, script }, context);
	const model = { provider, model: "faux-1", thinking: "off" } as never;
	await as(async (ctx) => {
		const hub = await ctx.get(Hub, {});
		await hub.open({}, ctx);
		const defaults = { ...DEFAULT_SETTINGS.defaults, model, quietFrom: 0, quietTo: 0 };
		await hub.setSettings({ ...DEFAULT_SETTINGS, defaults }, ctx);
	});
	const chat = (session: string, ctx: Ctx<PiRoamPrincipal>) =>
		ctx.get(AgentConversation, { session: session as SessionId, conversation: ROOT_MAIN });
	return {
		server,
		me,
		folder: join(folder, "memory"),
		as,
		bot: (name, purpose = "") =>
			as(async (ctx) => (await ctx.get(Hub, {})).makeBot({ name, piece: "T", tint: "violet", purpose }, ctx)),
		say: (session, text, whenBusy = "followUp") =>
			as(async (ctx) => {
				const send = withTicks(await chat(session, ctx), "send");
				await send!.submit({ parts: [text], whenBusy, requestId: uuidv7() }, ctx);
			}),
		sees: (session, shows) =>
			as(async (ctx) => {
				const read = withTicks(await chat(session, ctx), "read");
				const seen = (view: unknown) => view !== null && view !== undefined && shows(view as ConversationView);
				return (await until(read!.view, seen, within("the chat", ctx))) as ConversationView;
			}),
		hears: (session, text) =>
			as(async (ctx) => {
				const read = withTicks(await chat(session, ctx), "read");
				const shows = (view: unknown) => {
					const entries = (view as ConversationView | null)?.entries ?? [];
					return entries.some((entry) => JSON.stringify(entry.model ?? "").includes(text));
				};
				return (await until(read!.view, shows, within(`"${text}"`, ctx))) as ConversationView;
			}),
		close: async () => {
			await server.close(context);
			delete process.env.BLOCKLINGS_MACHINE;
			await rm(folder, { recursive: true, force: true });
		},
	};
}

/** The texts of a chat's entries, each after its kind. */
export function told(view: ConversationView): string[] {
	return view.entries.map((entry) => {
		const parts = (entry.model ?? []).flatMap((message) =>
			typeof message.content === "string"
				? [message.content]
				: message.content.map((part) =>
						"text" in part ? part.text : part.type === "toolCall" ? `call ${part.name}` : part.type,
					),
		);
		return `${entry.kind}: ${parts.join(" | ")}`;
	});
}
