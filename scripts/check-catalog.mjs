// Asks every service of the catalogue how it signs people in, as an MCP client does: `node scripts/check-catalog.mjs`.
// A `mcp` entry is right when it needs no sign-in or its authorization server registers clients by itself.
import { CATALOG } from "../catalog.ts";

const extra = process.argv.slice(2).map((url) => ({ id: url, way: { kind: "mcp", url } }));

const json = async (url) => {
	const response = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch(() => undefined);
	return response?.ok ? response.json().catch(() => undefined) : undefined;
};
const wellKnown = (issuer, name) => {
	const { origin, pathname } = new URL(issuer);
	return `${origin}/.well-known/${name}${pathname === "/" ? "" : pathname.replace(/\/$/, "")}`;
};

async function look({ id, way }) {
	if (way.kind === "computer") return `${id}: installed on a computer`;
	if (way.kind === "phone") return `${id}: sent by the Android app`;
	const body = {
		jsonrpc: "2.0",
		id: 1,
		method: "initialize",
		params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "catalog-check", version: "1" } },
	};
	const response = await fetch(way.url, {
		method: "POST",
		headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(15_000),
	}).catch((error) => error);
	if (response instanceof Error) return `${id}: unreachable (${response.message})`;
	if (response.ok) return `${id}: ${way.kind}, open without a sign-in`;
	const named = /resource_metadata="([^"]+)"/.exec(response.headers.get("www-authenticate") ?? "")?.[1];
	const resource = (await json(named ?? wellKnown(way.url, "oauth-protected-resource"))) ?? {};
	const issuer = resource.authorization_servers?.[0] ?? new URL(way.url).origin;
	const server =
		(await json(wellKnown(issuer, "oauth-authorization-server"))) ??
		(await json(wellKnown(issuer, "openid-configuration")));
	const registers = server?.registration_endpoint !== undefined;
	const documents = server?.client_id_metadata_document_supported === true;
	const good = way.kind !== "mcp" || registers || documents;
	return `${good ? "ok " : "BAD"} ${id}: ${way.kind}, ${response.status}, issuer ${issuer}, registers ${registers}, client documents ${documents}, scopes ${(resource.scopes_supported ?? []).join(" ").slice(0, 300)}`;
}

for (const line of await Promise.all([...CATALOG, ...extra].map(look))) console.log(line);
