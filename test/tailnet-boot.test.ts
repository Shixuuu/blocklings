// After a boot Pi is often up before the computer's own Tailscale. Programs that stand in for Tailscale's tell that
// story: Pi waits for the computer's own, and gives way to it where it came too late.
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { type Now, type Options, stayOn } from "../tailscale/tailnet.ts";

// `up` is there once the computer's own runs; `log` keeps every call but the looks at its status.
const CLI = `#!/bin/sh
here="$(dirname "$0")"
case "$1" in --socket=*) own=1; shift ;; *) own= ;; esac
[ "$1" = status ] || echo "\${own:+own }$*" >> "$here/log"
if [ "$1" = status ]; then
	echo look >> "$here/looks\${own:+-own}"
	if [ -n "$own" ]; then echo '{"BackendState":"NeedsLogin","AuthURL":"https://login.tailscale.com/a/1"}'
	elif [ -e "$here/up" ]; then
		echo '{"BackendState":"Running","Self":{"DNSName":"pc.tail1.ts.net.","Online":true}}'
	else echo '{"BackendState":"Starting"}'; fi
elif [ "$1" = up ]; then exec sleep 20
elif [ "$1 $2" = "serve status" ]; then echo '{}'; fi
`;

let place: string;
let path: string | undefined;
beforeEach(async () => {
	place = await mkdtemp(join(tmpdir(), "tailnet-boot-"));
	const bin = join(place, "bin");
	await mkdir(bin);
	await writeFile(join(bin, "tailscale"), CLI);
	await writeFile(join(bin, "tailscaled"), "#!/bin/sh\nexec sleep 20\n");
	for (const name of ["tailscale", "tailscaled"]) await chmod(join(bin, name), 0o755);
	path = process.env.PATH;
	process.env.PATH = `${bin}${delimiter}${path}`;
});
afterEach(async () => {
	process.env.PATH = path;
	await rm(place, { recursive: true, force: true });
});

/** Runs the loop until Pi is on; `heard` gets each thing it tells. */
async function untilOn(
	options: Partial<Options>,
	heard: (now: Now) => void,
): Promise<{ readonly told: readonly Now[]; readonly calls: string }> {
	const told: Now[] = [];
	const end = new AbortController();
	const tell = (now: Now) => {
		told.push(now);
		heard(now);
		if (now.phase === "on") end.abort();
	};
	const paths = { state: join(place, "state"), cache: join(place, "cache") };
	const limit = AbortSignal.any([end.signal, AbortSignal.timeout(20_000)]);
	await stayOn({ ...paths, port: 8799, tell, ...options }, limit);
	return { told, calls: await readFile(join(place, "bin", "log"), "utf8") };
}

const comesUp = () => writeFile(join(place, "bin", "up"), "");

it("waits for a Tailscale of the computer's that is still starting", async () => {
	const late = setTimeout(() => void comesUp(), 1500);
	try {
		const { told, calls } = await untilOn({}, () => undefined);
		assert.deepEqual([told.at(-1)?.phase, told.at(-1)?.origin], ["on", "https://pc.tail1.ts.net"]);
		assert.doesNotMatch(calls, /^own/m, "it ran none of its own");
	} finally {
		clearTimeout(late);
	}
});

it(
	"gives way to the computer's where its own only waits for a sign-in",
	{ skip: process.platform !== "linux" },
	async () => {
		let joined = 0;
		const options = {
			startsWithin: 1,
			looksEvery: 100,
			joined: () => {
				joined += 1;
			},
		};
		const { told, calls } = await untilOn(options, ({ phase }) => {
			if (phase === "signIn") void comesUp();
		});
		assert.ok(told.some(({ phase }) => phase === "signIn"));
		assert.deepEqual([told.at(-1)?.phase, told.at(-1)?.origin], ["on", "https://pc.tail1.ts.net"]);
		assert.match(calls, /^own up/m);
		assert.equal(joined, 0, "a place that was never taken isn't noted");
	},
);
