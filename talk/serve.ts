// The two addresses of dictation (`contract.ts`): each request is let in by the phone's own key, for an owner of this Pi,
// while the sign-in it was made under lasts. What was said comes into the bot's chat as the person's own message.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	type Ctx,
	checkValue,
	contribute,
	EpochMs,
	epochNow,
	type FacetHost,
	invalid,
	type JsonValue,
	map,
	method,
	obj,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import {
	admitOwner,
	Http,
	type HttpRequest,
	type HttpResponse,
	hashToken,
	newToken,
	ServerRuntime,
} from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { dataFolder } from "../engine.ts";
import { asKeyOwner } from "../keyed.ts";
import { Store } from "../own.server.ts";
import { blocklingsPlugin } from "../plugin.ts";
import { SAID_MAX_BYTES, Said, TALK_KEY, TALK_PATH, Talk } from "./contract.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

const Key = obj({ person: str(), name: str(), signIn: str(), at: EpochMs });
const Keys = blocklingsPlugin.document("talk-keys", {
	version: 1,
	/** By the key's hash: the key itself is the phone's alone. */
	schema: obj({ keys: map(Key) }),
	initial: () => ({ keys: {} }),
	persist: true,
	checkpointWhen: () => true,
});

const TalkBook = blocklingsPlugin.local("talk-book", {
	version: 1,
	params: {},
	members: {
		keys: map(Key),
		add: method(obj({ hash: str(), key: Key, was: str() })),
		drop: method(obj({ hash: str() })),
	},
});

/** More than a person has phones. */
const MOST_KEYS = 20;

export function serveTalk(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(TalkBook, (_params, self) => {
		const book = self.document(Keys);
		return {
			keys: self.derive([book], ([{ keys }]) => keys),
			add: async ({ hash, key, was }, ctx) => {
				await book.change((draft) => {
					if (draft.keys[was]?.person === key.person) delete draft.keys[was];
					// Without the app's data a phone comes with no old key: the oldest go.
					const mine = Object.entries(draft.keys).filter(([, { person }]) => person === key.person);
					for (const [old] of mine.toSorted(([, a], [, b]) => b.at - a.at).slice(MOST_KEYS - 1))
						delete draft.keys[old];
					draft.keys[hash] = key;
				}, ctx);
				return null;
			},
			drop: async ({ hash }, ctx) => {
				await book.change((draft) => {
					delete draft.keys[hash];
				}, ctx);
				return null;
			},
		};
	});

	host.serve(
		Talk,
		(_params, principal, _admitted, self) => {
			const book = self.get(TalkBook, {});
			return {
				pair: async ({ was }, ctx) => {
					if (principal.kind !== "person" || principal.signIn === undefined)
						throw invalid("args", "Only a signed-in phone dictates.");
					const key = newToken();
					const { person, name, signIn } = principal;
					await book.add(
						{ hash: hashToken(key), key: { person, name, signIn, at: epochNow() }, was: hashToken(was) },
						ctx,
					);
					return { key };
				},
			};
		},
		{ admit: admitOwner },
	);

	contribute(host, blocklingsPlugin.id("talk-served"), (self) => {
		const book = self.get(TalkBook, {});
		const store = self.get(Store, {});
		const runtime = self.registry(ServerRuntime);

		const asOwner = (
			request: HttpRequest,
			ctx: ServerCtx,
			answer: (server: ServerCtx, by: { readonly person: string; readonly name: string }) => Promise<HttpResponse>,
		): Promise<HttpResponse> => {
			const hash = hashToken(request.headers.get(TALK_KEY) ?? "");
			// Found by its hash: how long that takes says nothing of a key.
			const key = Object.hasOwn(book.keys.value, hash) ? book.keys.value[hash] : undefined;
			const ended = (own: ServerCtx) => book.drop({ hash }, own);
			return asKeyOwner(runtime.value.host, key, ended, (_person, server) => answer(server, key!), ctx);
		};
		/** The bots, and whom words go to until the person chose: their Chief, or else the first. */
		const botsNow = async (server: ServerCtx) => {
			const { bots, chiefs } = await store.read({}, server);
			return { bots, first: (bots.find(({ id }) => chiefs.includes(id)) ?? bots[0])?.id ?? "" };
		};

		self.contribute(Http, {
			// Public for the server's own sign-in: the key is checked by each. The app sends no origin.
			routes: {
				[`GET ${TALK_PATH}/bots`]: {
					public: true,
					handler: (request, ctx) =>
						asOwner(request, ctx as ServerCtx, async (server) => {
							const { bots, first } = await botsNow(server);
							return json({ first, bots: bots.map(({ id, name, piece, tint }) => ({ id, name, piece, tint })) });
						}),
				},
				[`POST ${TALK_PATH}/say`]: {
					public: true,
					crossSite: true,
					handler: (request, ctx) =>
						asOwner(request, ctx as ServerCtx, async (server, by) => {
							const said = await request.json(SAID_MAX_BYTES);
							const wrong = checkValue(Said, said);
							if (wrong !== undefined) return { kind: "error", status: 400, message: wrong.slice(0, 300) };
							const { id, bot, text, picture } = said as Said;
							const { bots, first } = await botsNow(server);
							// One that was removed since the phone last heard: its words still reach somebody.
							const to = bots.find((one) => one.id === bot) ?? bots.find((one) => one.id === first);
							if (to === undefined) return { kind: "error", status: 404 };
							const seen = picture === undefined ? undefined : await keepPicture(id, picture);
							const control = await server.get(SessionControl, { session: to.session as SessionId });
							await control.send(
								{
									text:
										seen === undefined
											? text
											: `${text}\n\n[On the phone’s screen as this was said: ${seen}]`,
									author: { kind: "person", person: by.person as PersonId, name: by.name },
									requestId: `talk:${id}`,
									whenBusy: "followUp",
								},
								server,
							);
							return json({ bot: to.id, name: to.name });
						}),
				},
			},
		});
		return {};
	});
}

/** Puts a picture where a bot's own tools can open it; `undefined`: it is no JPEG, and the words go alone. */
async function keepPicture(id: string, base64: string): Promise<string | undefined> {
	const bytes = Buffer.from(base64, "base64");
	if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8) return undefined;
	const folder = join(dataFolder(), "dictated");
	await mkdir(folder, { recursive: true, mode: 0o700 });
	const path = join(folder, `${id}.jpg`);
	await writeFile(path, bytes, { mode: 0o600 });
	return path;
}

const json = (value: JsonValue): HttpResponse => ({
	kind: "json",
	value,
	headers: { "Cache-Control": "no-store" },
});
