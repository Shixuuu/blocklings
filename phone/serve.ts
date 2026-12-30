// The addresses a phone sends to. Each request is let in by the phone's own key, for an owner of this Pi, while the
// sign-in it was made under lasts, and only for a connector that is connected. The phone deletes what it had waiting
// once this answers 200, and stops where it answers 401 (no key any more) or 409 (not connected).

import {
	type Ctx,
	checkValue,
	contribute,
	epochNow,
	type FacetHost,
	invalid,
	type JsonValue,
	type PiRoamPrincipal,
	type Schema,
	type Static,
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
import { asKeyOwner } from "../keyed.ts";
import { WAKE } from "../model.ts";
import { Store } from "../own.server.ts";
import { blocklingsPlugin } from "../plugin.ts";
import { queueRun } from "../routines.ts";
import { PhoneBook, servePhoneBook } from "./book.ts";
import {
	BODY_MAX,
	HealthIn,
	NotificationsIn,
	PHONE_APPS,
	PHONE_KEY,
	PHONE_PATH,
	Phone,
	type PhonePart,
} from "./contract.ts";
import { idsOf, WAKE_TITLE, wakesFor, wokenNow } from "./wake.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

export function servePhone(host: FacetHost<PiRoamPrincipal>): void {
	servePhoneBook(host);

	host.serve(
		Phone,
		(_params, principal, _admitted, self) => {
			const book = self.get(PhoneBook, {});
			return {
				pair: async ({ was }, ctx) => {
					if (principal.kind !== "person" || principal.signIn === undefined)
						throw invalid("args", "Only a signed-in phone sends anything.");
					const key = newToken();
					const { person, signIn } = principal;
					await book.addKey(
						{ hash: hashToken(key), key: { person, signIn, at: epochNow() }, was: hashToken(was) },
						ctx,
					);
					return { key };
				},
			};
		},
		{ admit: admitOwner },
	);

	contribute(host, blocklingsPlugin.id("phone-served"), (self) => {
		const book = self.get(PhoneBook, {});
		const store = self.get(Store, {});
		const runtime = self.registry(ServerRuntime);

		const asOwner = (
			request: HttpRequest,
			ctx: ServerCtx,
			answer: (server: ServerCtx) => Promise<HttpResponse>,
		): Promise<HttpResponse> => {
			const hash = hashToken(request.headers.get(PHONE_KEY) ?? "");
			// Found by its hash: how long that takes says nothing of a key.
			const key = Object.hasOwn(book.keys.value, hash) ? book.keys.value[hash] : undefined;
			const ended = (own: ServerCtx) => book.dropKey({ hash }, own);
			return asKeyOwner(runtime.value.host, key, ended, (_person, server) => answer(server), ctx);
		};
		const isConnected = async (part: PhonePart, server: ServerCtx): Promise<boolean> =>
			(await store.read({}, server)).apps.some(({ app }) => app === PHONE_APPS[part]);
		/** Reads what was sent only once its sender is known, and keeps all of it or none. */
		const takes =
			<S extends Schema>(
				part: PhonePart,
				schema: S,
				keep: (sent: Static<S>, server: ServerCtx) => Promise<JsonValue>,
			) =>
			(request: HttpRequest, ctx: ServerCtx) =>
				asOwner(request, ctx, async (server) => {
					if (!(await isConnected(part, server))) return { kind: "error", status: 409 };
					const sent = await request.json(BODY_MAX);
					const wrong = checkValue(schema, sent);
					if (wrong !== undefined) return { kind: "error", status: 400, message: wrong.slice(0, 300) };
					const answer = await keep(sent as Static<S>, server);
					if (await isConnected(part, server)) return json(answer);
					// Disconnected meanwhile: what came in behind that goes too.
					await book.forget({ part }, server);
					return { kind: "error", status: 409 };
				});
		const notifications = takes("notifications", NotificationsIn, async (sent, server) => {
			const fresh = new Set((await book.takeNotifications(sent, server)).fresh);
			const urgent = sent.rows.filter((row) => fresh.has(row.id) && wakesFor(book.wakes.value, row));
			if (urgent.length > 0)
				try {
					for (const bot of wokenNow(book.wakes.value, await store.read({}, server)))
						await queueRun(store, { id: WAKE, bot, title: WAKE_TITLE }, idsOf(urgent), 0, server);
				} catch (error) {
					// They are kept, and the phone need not send them again.
					console.warn("blocklings: no bot was woken:", error);
				}
			return { kept: sent.rows.map(({ id }) => id) };
		});
		const health = takes("health", HealthIn, async (sent, server) => {
			await book.takeHealth(sent, server);
			return { ok: true };
		});

		self.contribute(Http, {
			// Public for the server's own sign-in: the key is checked by each. The app sends no origin.
			routes: {
				[`POST ${PHONE_PATH}/notifications`]: {
					public: true,
					crossSite: true,
					handler: (request, ctx) => notifications(request, ctx as ServerCtx),
				},
				[`POST ${PHONE_PATH}/health`]: {
					public: true,
					crossSite: true,
					handler: (request, ctx) => health(request, ctx as ServerCtx),
				},
			},
		});
		return {};
	});
}

const json = (value: JsonValue): HttpResponse => ({
	kind: "json",
	value,
	headers: { "Cache-Control": "no-store" },
});
