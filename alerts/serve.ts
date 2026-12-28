// Notifications on the server: what a page asks of them, the watch behind them, and the files a phone needs: the
// worker that receives them, the bots' faces, and the page an iPhone keeps on its Home Screen.

import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import {
	type Admission,
	allow,
	constant,
	contribute,
	deny,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { Http, type HttpResponse, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { blocklingsPlugin } from "../plugin.ts";
import { Alerts, type Device, Looking } from "./contract.ts";
import { facePicture, launchPicture } from "./faces.ts";
import { serveFollowing, tell } from "./follow.ts";
import { ALERTS_WORKER, FACES, PHONE_LAUNCH, PHONE_MANIFEST, PHONE_PAGE } from "./paths.ts";
import { phoneManifest, phonePage } from "./phone.ts";
import { AlertBook, deviceId, serveAlertBook, wantsOf } from "./store.ts";
import { isPushService } from "./webpush.ts";

const PERSON: Admission<Record<never, never>> = allow({});
const NOBODY = deny("blocklings: only a person has notifications");

function admitPerson(_params: object, principal: PiRoamPrincipal): Watchable<Admission<Record<never, never>>> {
	return constant(principal.kind === "person" ? PERSON : NOBODY);
}

/** More than a person has, and as many as one page could make this computer call. */
const MOST_DEVICES = 20;

/** A push service of a test's own, beside the real ones. */
const isAllowed = (endpoint: string) =>
	isPushService(endpoint) ||
	(process.env.BLOCKLINGS_PUSH_SERVICE !== undefined && endpoint.startsWith(process.env.BLOCKLINGS_PUSH_SERVICE));

export function serveAlerts(host: FacetHost<PiRoamPrincipal>): void {
	serveAlertBook(host);
	serveFollowing(host);
	host.serve(Looking, () => ({}), { admit: admitPerson });
	host.serve(
		Alerts,
		(_params, principal, _admitted, self) => {
			// Admitted only for a person.
			const { person } = principal as Extract<PiRoamPrincipal, { kind: "person" }>;
			const book = self.get(AlertBook, {});
			const runtime = self.registry(ServerRuntime);
			const mine = () => book.devices.value.filter((device) => device.person === person);
			const own = (id: string) => {
				const device = mine().find((other) => other.id === id);
				if (device === undefined) throw invalid("args", "This device gets no notifications any more.");
				return device;
			};
			return {
				key: book.key,
				devices: self.derive([book.devices], ([devices]) =>
					devices
						.filter((device) => device.person === person)
						.map(({ id, kind, name, trouble }): Device => ({ id, kind, name, trouble })),
				),
				wants: self.derive([book.wants], ([wants]) => wantsOf(wants, person)),
				ready: async (_args, ctx) => {
					await book.keys({}, ctx);
					return null;
				},
				add: async ({ was = "", signIn = "", ...device }, ctx) => {
					if (!isAllowed(device.endpoint)) throw invalid("args", "That is no push service.");
					const id = deviceId(device.endpoint);
					if (mine().length >= MOST_DEVICES && !mine().some((other) => other.id === id || other.id === was))
						throw invalid("args", "That is as many devices as Pi tells. Remove one first.");
					await book.put({ device: { ...device, id, person, signIn, trouble: "" }, was }, ctx);
					return { id };
				},
				remove: async ({ id }, ctx) => {
					if (mine().some((device) => device.id === id)) await book.drop({ id }, ctx);
					return null;
				},
				setWants: async (wants, ctx) => {
					await book.want({ person, wants }, ctx);
					return null;
				},
				test: async ({ id }, ctx) => {
					const message = { title: "Pi", body: "This is how Pi reaches you.", tag: "test", path: "/" };
					await runtime.value.host.root((root) => tell(book, [own(id)], message, root), ctx);
					if (!mine().some((device) => device.id === id))
						throw invalid("args", "This device no longer takes notifications. Turn them on again.");
					return null;
				},
			};
		},
		{ admit: admitPerson },
	);
	contribute(host, blocklingsPlugin.id("phone"), (self) => {
		self.contribute(Http, {
			routes: {
				// Files, the same for everyone: none holds anything of this Pi's.
				[`GET ${ALERTS_WORKER}`]: {
					public: true,
					// Saved, not shown: what is shown runs in a sandbox, where a worker has nowhere to keep a page.
					handler: async () =>
						file(await readFile(pluginFile("assets/alerts.js")), SCRIPT, { download: "alerts.js" }),
				},
				[`GET ${PHONE_PAGE}.css`]: {
					public: true,
					handler: async () =>
						file(await readFile(pluginFile("assets/phone.css")), "text/css; charset=utf-8", SHOWN),
				},
				[`GET ${FACES}:name`]: {
					public: true,
					handler: async ({ params }) => picture(facePicture((params.name ?? "").replace(/\.png$/, ""))),
				},
				[`GET ${PHONE_LAUNCH}:name`]: {
					public: true,
					handler: async ({ params }) => picture(launchPicture((params.name ?? "").replace(/\.png$/, ""))),
				},
				// The page signs nobody in: it carries a one-time link its person made in Safari to the app's own storage.
				[`GET ${PHONE_PAGE}`]: {
					public: true,
					handler: async ({ query, nonce }): Promise<HttpResponse> => ({
						kind: "html",
						body: await phonePage(query.get("t") ?? "", nonce),
						headers: NOT_KEPT,
					}),
				},
				[`GET ${PHONE_MANIFEST}`]: {
					public: true,
					handler: async ({ query }) => {
						const manifest = Buffer.from(JSON.stringify(phoneManifest(query.get("t") ?? "")));
						return file(manifest, "application/manifest+json", { ...SHOWN, headers: NOT_KEPT });
					},
				},
				[`POST ${PHONE_PAGE}/link`]: async (request, ctx) => {
					if ((ctx.principal as PiRoamPrincipal | undefined)?.kind !== "person")
						return { kind: "error", status: 403 };
					const signIns = await ctx.get(MySignIns, {});
					const { url } = await signIns.linkDevice({ origin: request.origin }, ctx);
					return { kind: "json", value: { token: new URL(url).hash.slice(1) }, headers: NOT_KEPT };
				},
			},
		});
	});
}

const SCRIPT = "text/javascript; charset=utf-8";
const SHOWN = { inline: true } as const;
const NOT_KEPT = { "Cache-Control": "no-store" };

function file(
	bytes: Buffer,
	mime: string,
	more: { readonly inline?: true; readonly download?: string; readonly headers?: Readonly<Record<string, string>> },
): HttpResponse {
	return {
		kind: "bytes",
		mime,
		size: bytes.length,
		read: async (offset, length) => bytes.subarray(offset, offset + length),
		headers: { "Cache-Control": "no-cache" },
		...more,
	};
}

function picture(png: Buffer | undefined): HttpResponse {
	if (png === undefined) return { kind: "error", status: 404 };
	return file(png, "image/png", { ...SHOWN, headers: { "Cache-Control": "public, max-age=604800" } });
}
