// What Tailscale's programs answer, read; and the limit its own one runs under.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { it } from "node:test";
import { confined } from "../tailscale/confine.ts";
import { archiveIn, run } from "../tailscale/install.ts";
import { consentIn, freePort, statusOf } from "../tailscale/tailnet.ts";

it("reads the state, the name and the page to sign in on", () => {
	const said = { BackendState: "Running", AuthURL: "", Self: { DNSName: "Pi.tail1234.ts.net.", Online: true } };
	assert.deepEqual(statusOf(JSON.stringify(said)), {
		state: "Running",
		signIn: "",
		host: "pi.tail1234.ts.net",
		online: true,
	});
	assert.equal(statusOf('{"BackendState":"NeedsLogin","Self":{"DNSName":""}}').host, "");
	assert.equal(statusOf('{"Self":{"DNSName":"evil/../x."}}').host, "", "no name that isn't a host's");
});

it("serves Pi beside what the computer's Tailscale serves already", () => {
	const target = "http://127.0.0.1:8799";
	const web = (proxy: string) => ({ Handlers: { "/": { Proxy: proxy } } });
	assert.equal(freePort("", "pi.ts.net", target), 443);
	assert.equal(freePort("{}", "pi.ts.net", target), 443);
	const taken = { TCP: { 443: { HTTPS: true } }, Web: { "pi.ts.net:443": web("http://127.0.0.1:3000") } };
	assert.equal(freePort(JSON.stringify(taken), "pi.ts.net", target), 8443);
	const ours = { TCP: { 443: { HTTPS: true } }, Web: { "pi.ts.net:443": web(target) } };
	assert.equal(freePort(JSON.stringify(ours), "pi.ts.net", target), 443, "its own is taken up again");
	const full = { TCP: { 443: {}, 8443: {}, 10443: {} } };
	assert.equal(freePort(JSON.stringify(full), "pi.ts.net", target), undefined);
});

it("finds Tailscale's own page in a command's output, and no other", () => {
	const asks =
		"Serve is not enabled on your tailnet.\nTo enable, visit:\n\n\t https://login.tailscale.com/f/serve?node=n1\n";
	assert.equal(consentIn(asks), "https://login.tailscale.com/f/serve?node=n1");
	assert.equal(consentIn("see https://example.com/login.tailscale.com/"), "");
});

it("takes the archive for this computer, and no path from the list", () => {
	const list = { Tarballs: { amd64: "tailscale_1.106.6_amd64.tgz" }, TarballsVersion: "1.106.6" };
	assert.deepEqual(archiveIn(list, "x64"), { version: "1.106.6", file: "tailscale_1.106.6_amd64.tgz" });
	assert.throws(() => archiveIn(list, "arm64"));
	assert.throws(() => archiveIn({ ...list, TarballsVersion: "../../bin" }, "x64"));
	assert.throws(() => archiveIn({ ...list, Tarballs: { amd64: "../x.tgz" } }, "x64"));
});

it(
	"lets the program reach the named ports of this computer alone",
	{ skip: process.platform !== "linux" },
	async () => {
		const listen = async () => {
			const server = createServer((_, response) => response.end("here"));
			await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
			return { server, port: (server.address() as AddressInfo).port };
		};
		const [pi, other] = [await listen(), await listen()];
		try {
			const asks = `for (const port of [${pi.port}, ${other.port}])
			await fetch("http://127.0.0.1:" + port).then((a) => a.text(), (e) => e.cause.code).then(console.log);`;
			const [command, ...args] = confined([pi.port], [process.execPath, "--input-type=module", "--eval", asks]);
			const { code, output, error } = await run(command, args);
			assert.equal(code, 0, error);
			assert.deepEqual(output.trim().split("\n"), ["here", "EACCES"]);
		} finally {
			pi.server.close();
			other.server.close();
		}
	},
);
