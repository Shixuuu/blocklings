// A bot's tools as an MCP server on this machine's loopback, for the CLIs. A call isn't run here: it goes to Pi as the
// bot's own, with everything that comes with that (approvals, its computer, helpers), and is answered when Pi has it.

import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Tool } from "@earendil-works/pi-roam/v1/worker";

/** The server's name: a CLI's name for a tool starts with it. */
export const TOOL_SERVER = "pi";

export type ToolAnswer = {
	readonly content: readonly (
		| { readonly type: "text"; readonly text: string }
		| { readonly type: "image"; readonly data: string; readonly mimeType: string }
	)[];
	readonly isError: boolean;
};
export type ToolCaller = {
	readonly tools: () => readonly Tool[];
	/** A call: `id` as the CLI named it, `undefined` for one that doesn't. `gone` fires when the CLI stopped waiting. */
	readonly call: (
		id: string | undefined,
		name: string,
		args: Readonly<Record<string, unknown>>,
		gone: AbortSignal,
	) => Promise<ToolAnswer>;
};

/**
 * The way to this server for a CLI that keeps a server's address with a session for good: a program it starts itself,
 * told in `door.json` beside it where the server is now and with which key. Passes lines on until its input ends, and goes then.
 */
export const DOOR = `import { readFileSync } from "node:fs";
import { request } from "node:http";
import { createInterface } from "node:readline";
const { url, key } = JSON.parse(readFileSync(new URL("door.json", import.meta.url), "utf8"));
const headers = { "content-type": "application/json", authorization: "Bearer " + key };
for await (const line of createInterface({ input: process.stdin })) {
	const { id } = JSON.parse(line);
	const failed = (message) => {
		if (id !== undefined) console.log(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32000, message } }));
	};
	const asked = request(url, { method: "POST", headers }, async (response) => {
		let text = "";
		for await (const chunk of response.setEncoding("utf8")) text += chunk;
		if (response.statusCode === 200) console.log(text);
		else if (response.statusCode !== 202) failed("The bot's tools are gone.");
	});
	asked.on("error", (error) => failed(error.message));
	asked.end(line);
}
process.exit();
`;

type Asked = { readonly id?: string | number; readonly method?: string; readonly params?: Record<string, unknown> };

export class ToolServer {
	readonly #callers = new Map<string, ToolCaller>();
	#listening: Promise<{ readonly server: Server; readonly port: number }> | undefined;

	/** An address of its own for `caller`, with the key it takes. */
	async open(caller: ToolCaller): Promise<{ readonly url: string; readonly key: string; readonly close: () => void }> {
		this.#listening ??= this.#listen();
		const { port } = await this.#listening;
		const key = randomBytes(24).toString("base64url");
		this.#callers.set(key, caller);
		return { url: `http://127.0.0.1:${port}/mcp`, key, close: () => void this.#callers.delete(key) };
	}

	close(): void {
		this.#callers.clear();
		void this.#listening?.then(({ server }) => {
			server.closeAllConnections();
			server.close();
		});
	}

	async #listen() {
		const server = createServer((request, response) => {
			this.#take(request, response).catch(() => {
				if (!response.headersSent) response.writeHead(400);
				response.end();
			});
		});
		// A call may wait for a person's answer for hours.
		server.requestTimeout = 0;
		await new Promise<void>((resolve, reject) => {
			server.once("error", reject);
			server.listen(0, "127.0.0.1", resolve);
		});
		return { server, port: (server.address() as AddressInfo).port };
	}

	async #take(request: IncomingMessage, response: ServerResponse): Promise<void> {
		const key = /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1] ?? "";
		const caller = this.#callers.get(key);
		if (caller === undefined) return void response.writeHead(401).end();
		// No stream of the server's own: a CLI is started anew when its tools change.
		if (request.method !== "POST") return void response.writeHead(405).end();
		const chunks: Buffer[] = [];
		for await (const chunk of request) chunks.push(chunk as Buffer);
		const { id, method, params = {} } = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Asked;
		if (id === undefined) return void response.writeHead(202).end();
		const reply = (body: object) => {
			response.writeHead(200, { "content-type": "application/json" });
			response.end(JSON.stringify({ jsonrpc: "2.0", id, ...body }));
		};
		switch (method) {
			case "initialize":
				return reply({
					result: {
						protocolVersion: params.protocolVersion,
						capabilities: { tools: {} },
						serverInfo: { name: TOOL_SERVER, version: "1" },
					},
				});
			case "ping":
				return reply({ result: {} });
			case "tools/list":
				return reply({ result: { tools: caller.tools().map(shown) } });
			case "tools/call": {
				const gone = new AbortController();
				response.on("close", () => gone.abort());
				const meta = params._meta as Record<string, unknown> | undefined;
				const named = meta?.["claudecode/toolUseId"];
				const answer = await caller.call(
					typeof named === "string" ? named : undefined,
					String(params.name),
					(params.arguments ?? {}) as Record<string, unknown>,
					gone.signal,
				);
				return reply({ result: answer });
			}
			default:
				return reply({ error: { code: -32601, message: "Not offered here." } });
		}
	}
}

/** A tool as MCP lists it. The hint only lets a CLI ask for several at once: Pi decides what may run, and when. */
function shown({ name, description, parameters }: Tool) {
	return {
		name,
		description,
		inputSchema: { type: "object", ...parameters },
		annotations: { readOnlyHint: true },
		_meta: { "anthropic/maxResultSizeChars": 500_000, "anthropic/alwaysLoad": true },
	};
}
