// Signing in at Google and GitHub, which take no app they don't know. The person makes an app of their own there once
// (GitHub makes it from a manifest in a press; Google's is typed in), and every sign-in after that is a press. Apps and
// sign-ins are kept sealed with Pi's own key, given out only as a request's bearer token to the service's one address
// (`McpSignInSources`): no page, bot or worker ever sees one.

import { createHash, randomBytes } from "node:crypto";
import {
	type Context,
	type Ctx,
	contribute,
	type FacetHost,
	invalid,
	type MessageData,
	map,
	obj,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { Http, type HttpResponse, oauthPageHtml, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { McpSignInSources } from "@earendil-works/pi-roam/v1/server/mcp";
import { Sealed, Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { CATALOG, catalogApp } from "./catalog.ts";
import { lookHere } from "./machine.ts";
import { messages } from "./messages.ts";
import { MACHINE_APPS, MachineAppId } from "./model.ts";
import { OwnApps, Store } from "./own.server.ts";
import { blocklingsPlugin } from "./plugin.ts";
import { sealText } from "./sealing.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;
type Service = "github" | "google";
/** The person's own app at a service. */
type Client = {
	readonly id: string;
	readonly secret: string /** GitHub's name of it in addresses. */;
	readonly slug?: string;
};
type Token = {
	readonly access: string;
	readonly refresh?: string /** Ms; `0`: it doesn't run out. */;
	readonly until: number;
	/** This machine's own, looked at again when `until` comes. */
	readonly machine?: true;
};
/** A sign-in under way: a browser comes back with its `state`. */
type Flow = {
	readonly app: string;
	readonly service: Service;
	readonly origin: string;
	readonly verifier: string;
	readonly at: number;
};

const Kept = blocklingsPlugin.document("own-apps", {
	version: 1,
	schema: obj({ clients: map(Sealed), tokens: map(Sealed) }),
	initial: () => ({ clients: {}, tokens: {} }),
	persist: true,
	checkpointWhen: () => true,
});

/** The apps whose sign-in is this machine's (`machine.ts`), by id: kept when that is signed out, for the next one. */
const Machine = blocklingsPlugin.document("machine-sign-ins", {
	version: 1,
	schema: obj({ apps: map(MachineAppId) }),
	initial: () => ({ apps: {} }),
	persist: true,
	checkpointWhen: () => true,
});

const PATH = `/x/${blocklingsPlugin.name}`;
/** Where both services send the browser back to. */
export const RETURN_PATH = `${PATH}/signed-in`;
const FLOW_LASTS = 20 * 60_000;
/** A token this close to its end is renewed first. */
const EARLY = 60_000;
/** How long this machine's sign-in is taken to be the same before it is looked at again. */
const MACHINE_LASTS = 10 * 60_000;

const SERVICES: Readonly<Record<Service, { readonly token: string }>> = {
	github: { token: "https://github.com/login/oauth/access_token" },
	google: { token: "https://oauth2.googleapis.com/token" },
};

const isMachineApp = (app: string) => (MACHINE_APPS as readonly string[]).includes(app);

/** The source an app's server signs in through: one per app, each at its one address. */
export function sourceOf(app: string): string {
	return `blocklings-${app}`;
}

export function serveOwnApps(host: FacetHost<PiRoamPrincipal>): void {
	const flows = new Map<string, Flow>();
	/** Renewals under way, so two requests at once don't spend one refresh token twice. */
	const renewals = new Map<string, Promise<Token | undefined>>();

	host.serve(OwnApps, (_params, self) => {
		const kept = self.document(Kept);
		const machine = self.document(Machine);
		const renewed = self.writable(0);
		const secrets = self.get(Secrets, {});
		const store = self.get(Store, {});

		const open = async <T>(sealed: Sealed | undefined, context: Context): Promise<T | undefined> => {
			if (sealed === undefined) return undefined;
			try {
				return JSON.parse(new TextDecoder().decode(await secrets.unseal({ sealed }, context))) as T;
			} catch (error) {
				// Restored on a machine without the key: signed out, the person signs in again.
				console.warn("blocklings: a kept sign-in can't be opened:", error);
				return undefined;
			}
		};
		const keep = async (part: "clients" | "tokens", key: string, value: Client | Token, context: Context) => {
			const sealed = await sealText(secrets, JSON.stringify(value), context);
			await self.tx(async (tx) => {
				(await tx.draft(kept))[part][key] = sealed;
			}, context);
		};
		const drop = (key: string, context: Context) =>
			self.tx(async (tx) => {
				delete (await tx.draft(kept)).tokens[key];
			}, context);
		const setMachine = (id: string, app: MachineAppId | undefined, context: Context) =>
			self.tx(async (tx) => {
				const { apps } = await tx.draft(machine);
				if (app === undefined) delete apps[id];
				else apps[id] = app;
			}, context);
		/** Has an app's sign-in follow this machine's: another one, or none. */
		const followMachine = async (id: string, app: MachineAppId, context: Context): Promise<Token | undefined> => {
			const { state, token: access } = await lookHere(app);
			const before = await open<Token>(kept.value.tokens[id], context);
			if (state !== "found" || access === "") {
				if (before !== undefined) await drop(id, context);
				return undefined;
			}
			const token = { access, until: Date.now() + MACHINE_LASTS, machine: true } as const;
			await keep("tokens", id, token, context);
			if (before !== undefined && before.access !== access) renewed.set(renewed.value + 1);
			return token;
		};
		const clientOf = (service: Service, context: Context) => open<Client>(kept.value.clients[service], context);

		/** The app's service, by the row a person connected. */
		const serviceOf = async (app: string, ctx: ServerCtx) => {
			const row = (await store.read({}, ctx)).apps.find((other) => other.id === app);
			const way = row === undefined ? undefined : catalogApp(row.app)?.way;
			if (way?.kind !== "github" && way?.kind !== "google") throw invalid("args", "This app signs in another way.");
			return way;
		};

		const renew = async (app: string, token: Token, context: Context): Promise<Token | undefined> => {
			if (token.machine === true) {
				const known = machine.value.apps[app];
				if (known === undefined) return undefined;
				// It can't be told now: the one kept may still be good.
				return followMachine(app, known, context).catch(() => token);
			}
			if (token.refresh === undefined) return undefined;
			const row = await store.read({}, context as ServerCtx);
			const way = catalogApp(row.apps.find((other) => other.id === app)?.app ?? "")?.way;
			if (way?.kind !== "github" && way?.kind !== "google") return undefined;
			const client = await clientOf(way.kind, context);
			if (client === undefined) return undefined;
			const next = await ask(way.kind, client, { grant_type: "refresh_token", refresh_token: token.refresh });
			if (next === "refused") {
				await drop(app, context);
				return undefined;
			}
			const renewed = { ...next, ...(next.refresh === undefined ? { refresh: token.refresh } : {}) };
			await keep("tokens", app, renewed, context);
			return renewed;
		};

		return {
			made: self.derive([kept], ([{ clients }]) => ({
				github: clients.github !== undefined,
				google: clients.google !== undefined,
			})),
			signedIn: self.derive([kept], ([{ tokens }]) => Object.keys(tokens)),
			machine: self.derive([machine], ([{ apps }]) => Object.keys(apps)),
			renewed: self.derive([renewed], ([times]) => times),
			setGoogle: async ({ id, secret }, ctx) => {
				if (!/\.apps\.googleusercontent\.com$/.test(id))
					throw invalid("args", "That isn’t a Google client ID. It ends in .apps.googleusercontent.com.");
				await keep("clients", "google", { id, secret }, ctx);
				return null;
			},
			start: async ({ app, origin }, ctx) => {
				const way = await serviceOf(app, ctx);
				for (const [state, flow] of flows) if (Date.now() - flow.at > FLOW_LASTS) flows.delete(state);
				const state = randomBytes(24).toString("base64url");
				const verifier = randomBytes(32).toString("base64url");
				flows.set(state, { app, service: way.kind, origin, verifier, at: Date.now() });
				const client = await clientOf(way.kind, ctx);
				if (way.kind === "github") {
					if (client === undefined) return { url: `${origin}${PATH}/github?state=${state}` };
					return { url: githubAddress(client, state) };
				}
				if (client === undefined) throw invalid("args", "Make your Google key first.");
				const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
				url.search = new URLSearchParams({
					client_id: client.id,
					redirect_uri: `${origin}${RETURN_PATH}`,
					response_type: "code",
					scope: way.scopes.join(" "),
					access_type: "offline",
					prompt: "consent",
					state,
					code_challenge: createHash("sha256").update(verifier).digest("base64url"),
					code_challenge_method: "S256",
				}).toString();
				return { url: url.href };
			},
			finish: async ({ state, code }, ctx) => {
				const flow = flows.get(state);
				flows.delete(state);
				if (flow === undefined || Date.now() - flow.at > FLOW_LASTS) return { ok: false };
				const client = await clientOf(flow.service, ctx);
				if (client === undefined) return { ok: false };
				const token = await ask(flow.service, client, {
					code,
					redirect_uri: `${flow.origin}${RETURN_PATH}`,
					...(flow.service === "google" ? { grant_type: "authorization_code", code_verifier: flow.verifier } : {}),
				});
				if (token === "refused") return { ok: false };
				await setMachine(flow.app, undefined, ctx);
				await keep("tokens", flow.app, token, ctx);
				return { ok: true };
			},
			fromMachine: async ({ id, app }, ctx) => {
				const token = await followMachine(id, app, ctx);
				if (token !== undefined && machine.value.apps[id] === undefined) await setMachine(id, app, ctx);
				return { ok: token !== undefined };
			},
			madeGithub: async ({ state, code }, ctx) => {
				const flow = flows.get(state);
				if (flow?.service !== "github") return { url: "" };
				const answer = await fetch(`https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`, {
					method: "POST",
					headers: { Accept: "application/vnd.github+json", "User-Agent": "blocklings" },
					signal: AbortSignal.timeout(20_000),
				});
				if (!answer.ok) return { url: "" };
				const made = (await answer.json()) as { client_id?: unknown; client_secret?: unknown; slug?: unknown };
				if (
					typeof made.client_id !== "string" ||
					typeof made.client_secret !== "string" ||
					typeof made.slug !== "string"
				)
					return { url: "" };
				const client = { id: made.client_id, secret: made.client_secret, slug: made.slug };
				await keep("clients", "github", client, ctx);
				return { url: githubAddress(client, state) };
			},
			flow: async ({ state }) => ({ origin: flows.get(state)?.origin ?? "" }),
			forget: async ({ id }, ctx) => {
				if (kept.value.tokens[id] !== undefined) await drop(id, ctx);
				if (machine.value.apps[id] !== undefined) await setMachine(id, undefined, ctx);
				return null;
			},
			token: async ({ app }, ctx) => {
				const { apps } = await store.read({}, ctx);
				const row = apps.find((other) => other.app === app);
				if (row === undefined) return { access: "" };
				const token = await open<Token>(kept.value.tokens[row.id], ctx);
				if (token === undefined) return { access: "" };
				if (token.until === 0 || token.until - Date.now() > EARLY) return { access: token.access };
				const under = renewals.get(row.id) ?? renew(row.id, token, ctx).finally(() => renewals.delete(row.id));
				renewals.set(row.id, under);
				return { access: (await under)?.access ?? "" };
			},
		};
	});

	contribute(host, blocklingsPlugin.id("own-app-sources"), (self) => {
		const own = self.get(OwnApps, {});
		const runtime = self.registry(ServerRuntime);
		const changes = self.writable(0);
		const changed = () => changes.set(changes.value + 1);
		self.on(own.signedIn, changed);
		self.on(own.renewed, changed);
		self.contribute(
			McpSignInSources,
			CATALOG.flatMap(({ id, way }) =>
				way.kind !== "github" && way.kind !== "google" && !(way.kind === "mcp" && isMachineApp(id))
					? []
					: [
							{
								source: sourceOf(id),
								maker: blocklingsPlugin.name,
								label: messages.message("ownApp") as MessageData,
								signedOut: messages.message("ownAppSignedOut") as MessageData,
								url: () => way.url,
								token: async (context: Context) => {
									const { access } = await runtime.value.host.root(
										(ctx) => own.token({ app: id }, ctx),
										context,
									);
									return access === "" ? undefined : access;
								},
								changes,
								gone: async () => undefined,
							},
						],
			),
		);

		const root = <T>(fn: (ctx: ServerCtx) => Promise<T>, context: Context) => runtime.value.host.root(fn, context);
		self.contribute(Http, {
			routes: {
				// The person's own press opened this page; it hands GitHub the manifest of the app to make.
				[`GET ${PATH}/github`]: {
					// Opened as a plain page, which carries no sign-in: the random `state` of the press lets it in.
					public: true,
					handler: async (request, context): Promise<HttpResponse> => {
						const state = request.query.get("state") ?? "";
						const { origin } = await root((ctx) => own.flow({ state }, ctx), context);
						return origin === "" ? said(false) : manifestPage(origin, state);
					},
				},
				[`GET ${PATH}/github-made`]: {
					crossSite: true,
					handler: async (request, context): Promise<HttpResponse> => {
						const state = request.query.get("state") ?? "";
						const code = request.query.get("code") ?? "";
						if (request.method !== "GET" || code === "") return said(false);
						const { url } = await root((ctx) => own.madeGithub({ state, code }, ctx), context);
						return url === "" ? said(false) : { kind: "redirect", to: url };
					},
				},
				[`GET ${RETURN_PATH}`]: {
					crossSite: true,
					handler: async (request, context): Promise<HttpResponse> => {
						const state = request.query.get("state") ?? "";
						const code = request.query.get("code") ?? "";
						if (request.method !== "GET" || code === "") return said(false);
						return said((await root((ctx) => own.finish({ state, code }, ctx), context)).ok);
					},
				},
			},
		});
		return {};
	});
}

/** Choosing the repositories, which signs in at its end; the same address signs in again later. */
function githubAddress(client: Client, state: string): string {
	return `https://github.com/apps/${client.slug ?? ""}/installations/new?state=${state}`;
}

/** Asks a service's token address; `refused`: the code or the refresh token is no good. */
async function ask(service: Service, client: Client, body: Record<string, string>): Promise<Token | "refused"> {
	const answer = await fetch(SERVICES[service].token, {
		method: "POST",
		headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({ client_id: client.id, client_secret: client.secret, ...body }),
		signal: AbortSignal.timeout(20_000),
	});
	// A service that is down is an error to try again, not a refusal.
	if (answer.status >= 500) throw new Error(`${service} answered ${answer.status}`);
	const said = (await answer.json().catch(() => ({}))) as Record<string, unknown>;
	if (typeof said.access_token !== "string") return "refused";
	return {
		access: said.access_token,
		...(typeof said.refresh_token === "string" ? { refresh: said.refresh_token } : {}),
		until: typeof said.expires_in === "number" ? Date.now() + said.expires_in * 1000 : 0,
	};
}

/** What the person's own GitHub app may do: what the bots' GitHub tools need, on the repositories they choose. */
export function githubManifest(origin: string): Record<string, unknown> {
	return {
		name: `Blocklings ${randomBytes(3).toString("hex")}`,
		url: "https://github.com/apps",
		redirect_url: `${origin}${PATH}/github-made`,
		callback_urls: [`${origin}${RETURN_PATH}`],
		public: false,
		request_oauth_on_install: true,
		default_permissions: {
			contents: "write",
			issues: "write",
			pull_requests: "write",
			actions: "read",
			metadata: "read",
		},
	};
}

const SEND = "document.forms[0].submit()";

function manifestPage(origin: string, state: string): HttpResponse {
	const manifest = escaped(JSON.stringify(githubManifest(origin)));
	return {
		kind: "html",
		status: 200,
		body:
			`<!doctype html><meta charset="utf-8"><title>GitHub</title>` +
			`<form action="https://github.com/settings/apps/new?state=${encodeURIComponent(state)}" method="post">` +
			`<input name="manifest" type="hidden" value="${manifest}"><button>Go on to GitHub</button></form>` +
			`<script>${SEND}</script>`,
		headers: {
			"Cache-Control": "no-store",
			"Referrer-Policy": "no-referrer",
			"Content-Security-Policy": `default-src 'none'; script-src 'sha256-${createHash("sha256").update(SEND).digest("base64")}'; form-action https://github.com; frame-ancestors 'none'`,
		},
	};
}

function escaped(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

function said(ok: boolean): HttpResponse {
	return {
		kind: "html",
		status: ok ? 200 : 400,
		body: oauthPageHtml(
			ok
				? {
						title: "Signed in",
						heading: "You’re signed in",
						message: "You can close this tab and go back to your bots.",
					}
				: { title: "Not signed in", heading: "That didn’t work", message: "Go back to your bots and try again." },
		),
		headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
	};
}
