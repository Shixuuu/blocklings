// What a phone's widgets are told: the Inbox, the providers' limits, the list of spaces, and a space's page for the size
// it has there. Each phone has a key of its own, made on its signed-in page. It opens these few addresses alone, for an
// owner of this Pi alone, and ends with the sign-in it was made under.

import {
	type Ctx,
	contribute,
	EpochMs,
	epochNow,
	type FacetHost,
	int,
	invalid,
	type JsonValue,
	map,
	method,
	obj,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	RequestInbox,
	type Static,
	str,
	until,
} from "@earendil-works/pi-roam/v1";
import {
	admitOwner,
	callerKey,
	Http,
	type HttpRequest,
	type HttpResponse,
	hashToken,
	newToken,
	OwnerAccess,
	ServerRuntime,
} from "@earendil-works/pi-roam/v1/server";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { plain } from "../alerts/words.ts";
import { Computers, Spaces, Store, Usage } from "../own.server.ts";
import { blocklingsPlugin } from "../plugin.ts";
import { framed, frameHeaders } from "../space-frame.ts";
import { WIDGET_KEY, WIDGET_PATH, Widgets } from "./contract.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

const Key = obj({ person: str(), signIn: str(), device: str(), at: EpochMs });
type Key = Static<typeof Key>;

const Keys = blocklingsPlugin.document("widget-keys", {
	version: 1,
	/** By the key's hash: the key itself is the phone's alone. */
	schema: obj({ keys: map(Key) }),
	initial: () => ({ keys: {} }),
	persist: true,
	checkpointWhen: () => true,
});

/** The phones' keys, and which widgets each has asked for lately. */
export const WidgetBook = blocklingsPlugin.local("widget-book", {
	version: 1,
	params: {},
	members: {
		keys: map(Key),
		/** By key's hash: when each kind of widget last asked. */
		asked: map(map(int())),
		add: method(obj({ hash: str(), key: Key, was: str() })),
		drop: method(obj({ hash: str() })),
		saw: method(obj({ hash: str(), kind: str() })),
	},
});

/** More than a person has phones. */
const MOST_KEYS = 40;
const ROWS = 12;
const SIDE_MAX = 1200;

export function serveWidgets(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(WidgetBook, (_params, self) => {
		const book = self.document(Keys);
		const asked = self.writable<Readonly<Record<string, Readonly<Record<string, number>>>>>({});
		return {
			keys: self.derive([book], ([{ keys }]) => keys),
			asked: self.derive([asked], ([now]) => now as Record<string, Record<string, number>>),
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
			saw: async ({ hash, kind }) => {
				asked.set({ ...asked.value, [hash]: { ...asked.value[hash], [kind]: Date.now() } });
				return null;
			},
		};
	});

	host.serve(
		Widgets,
		(_params, principal, _admitted, self) => {
			const book = self.get(WidgetBook, {});
			return {
				pair: async ({ device, was }, ctx) => {
					if (principal.kind !== "person" || principal.signIn === undefined)
						throw invalid("args", "Only a signed-in phone has widgets.");
					const key = newToken();
					const { person, signIn } = principal;
					await book.add(
						{ hash: hashToken(key), key: { person, signIn, device, at: epochNow() }, was: hashToken(was) },
						ctx,
					);
					return { key };
				},
			};
		},
		{ admit: admitOwner },
	);

	contribute(host, blocklingsPlugin.id("widgets-served"), (self) => {
		const book = self.get(WidgetBook, {});
		const store = self.get(Store, {});
		const computers = self.get(Computers, {});
		const spaces = self.get(Spaces, {});
		const usage = self.get(Usage, {});
		const runtime = self.registry(ServerRuntime);

		/** Answers `request` as the owner whose phone's key it carries; 401 for any other. */
		const asOwner = async (
			request: HttpRequest,
			kind: string,
			ctx: ServerCtx,
			answer: (person: ServerCtx, server: ServerCtx) => Promise<HttpResponse>,
		): Promise<HttpResponse> => {
			const refused: HttpResponse = { kind: "error", status: 401 };
			const hash = hashToken(request.headers.get(WIDGET_KEY) ?? "");
			// Found by its hash: how long that takes says nothing of a key.
			const key = Object.hasOwn(book.keys.value, hash) ? book.keys.value[hash] : undefined;
			if (key === undefined) return refused;
			const principal: PiRoamPrincipal = { kind: "person", person: key.person as PersonId, name: "" };
			const { host: pi } = runtime.value;
			return pi.root(
				async (own) => {
					const { owner } = await own.get(OwnerAccess, { callerKey: callerKey(principal) });
					if (!(await until(owner, () => true, own))) return refused;
					if (!(await isSignedIn(key, own))) {
						await book.drop({ hash }, own);
						return refused;
					}
					await book.saw({ hash, kind }, own);
					return pi.root((server) => answer(own, server), own);
				},
				ctx,
				{ principal },
			);
		};

		const json = (value: JsonValue): HttpResponse => ({ kind: "json", value, headers: NOT_KEPT });
		const get = `GET ${WIDGET_PATH}`;
		const post = `POST ${WIDGET_PATH}`;
		self.contribute(Http, {
			// Public for the server's own sign-in: the key is checked by each.
			routes: {
				[`${get}/inbox`]: {
					public: true,
					handler: (request, ctx) =>
						asOwner(request, "inbox", ctx as ServerCtx, async (person, server) =>
							json(await inboxOf(person, server, store, computers)),
						),
				},
				[`${get}/usage`]: {
					public: true,
					handler: (request, ctx) =>
						asOwner(request, "usage", ctx as ServerCtx, async (_person, server) => {
							await usage.look({ now: request.query.has("now") }, server);
							return json({
								at: epochNow(),
								path: `/-/apps${APP}`,
								providers: usage.all.value.map(({ name, plan, limits, state, problem }) => ({
									name,
									plan,
									state,
									problem,
									// Short: a widget has a line for each.
									limits: limits.map(({ whose, name: window, left, resetsAt }) => ({
										who: whose || name,
										window: window.toLowerCase().replace(/ hours?$/, " h"),
										left,
										resetsAt,
									})),
								})),
							});
						}),
				},
				[`${get}/spaces`]: {
					public: true,
					handler: (request, ctx) =>
						asOwner(request, "spaces", ctx as ServerCtx, async (_person, server) =>
							json({
								spaces: (await spaces.list({}, server)).map(({ id, name, emoji, line }) => ({
									id,
									name,
									emoji,
									line,
								})),
							}),
						),
				},
				[`${get}/space/:id`]: {
					public: true,
					handler: (request, ctx) =>
						asOwner(request, "spaces", ctx as ServerCtx, async (_person, server) => {
							const id = request.params.id ?? "";
							const space = (await spaces.list({}, server)).find((other) => other.id === id);
							if (space === undefined) return { kind: "error", status: 404 };
							const { name, emoji, freshAt, problem } = space;
							return json({ name, emoji, at: freshAt, problem, path: `/-/space/${id}${APP}` });
						}),
				},
				[`${get}/space/:id/page`]: {
					public: true,
					handler: (request, ctx) =>
						asOwner(request, "spaces", ctx as ServerCtx, async (_person, server) => {
							const id = request.params.id ?? "";
							if (!(await spaces.list({}, server)).some((other) => other.id === id))
								return { kind: "error", status: 404 };
							const { body } = await spaces.read({ id }, server);
							const side = (name: string) =>
								Math.min(SIDE_MAX, Math.max(40, Math.round(Number(request.query.get(name)) || 0)));
							const widget = { width: side("width"), height: side("height") };
							const theme = request.query.get("theme") === "dark" ? "dark" : "light";
							return { kind: "html", body: framed(body, { theme, widget }), headers: frameHeaders(null) };
						}),
				},
				// Pressed on the phone: a script's data is new once this answers.
				[`${post}/space/:id/refresh`]: {
					public: true,
					crossSite: true,
					handler: (request, ctx) =>
						asOwner(request, "spaces", ctx as ServerCtx, async (_person, server) => {
							const id = request.params.id ?? "";
							if (!(await spaces.list({}, server)).some((other) => other.id === id))
								return { kind: "error", status: 404 };
							await spaces.refresh({ id }, server);
							return json({ ok: true });
						}),
				},
			},
		});
		return {};
	});
}

const NOT_KEPT = { "Cache-Control": "no-store" };
const APP = `?app=${blocklingsPlugin.id("bots")}`;

async function isSignedIn({ signIn }: Key, person: ServerCtx): Promise<boolean> {
	const { list } = await person.get(MySignIns, {});
	const now = await until(list, () => true, person);
	// Those used last come first: only with every one of them read is one that is missing gone.
	return now.moreAfter || now.rows.some((row) => row.signIn === signIn);
}

/** What waits for the person, newest first: requests they can answer, and bots that ask them to take over. */
async function inboxOf(
	person: ServerCtx,
	server: ServerCtx,
	store: Reference<typeof Store>,
	computers: Reference<typeof Computers>,
) {
	const inbox = await person.get(RequestInbox, {});
	const { rows, next } = await inbox.actionablePage({ limit: ROWS }, person);
	const count = next === undefined ? rows.length : await inbox.count({}, person);
	const { bots } = await store.read({}, server);
	const asks = bots.flatMap(({ id, name }) => {
		const why = computers.states.value[id]?.asks ?? "";
		return why === "" ? [] : [{ title: name, text: plain(why), at: epochNow(), path: `/-/bot/${id}${APP}` }];
	});
	const requests = rows.map((row) => {
		const from: string = row.workspace;
		const bot = bots.find((other) => [other.session, other.background, other.place].includes(from));
		return {
			title: bot?.name ?? (row.place.replace(/^Root › /, "") || row.asker),
			text: plain(askedIn(row.input) || row.description || row.why),
			at: row.raisedAt,
			path: `/-/inbox/${row.request}${APP}`,
		};
	});
	return { at: epochNow(), count: count + asks.length, path: `/-/inbox${APP}`, rows: [...asks, ...requests] };
}

/** The question itself, where the request is one. */
function askedIn(input: unknown): string {
	const { question } = (typeof input === "object" && input !== null ? input : {}) as { readonly question?: unknown };
	return typeof question === "string" ? question : "";
}
