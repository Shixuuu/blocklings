// What a phone is given without a sign-in, and what it is refused.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { Alerts } from "../alerts/contract.ts";
import { ALERTS_WORKER, FACES, PHONE_LAUNCH, PHONE_MANIFEST, PHONE_PAGE } from "../alerts/paths.ts";
import { type AlertWorld, alertWorld } from "./alert-world.ts";

let w: AlertWorld;
afterEach(() => w?.close());

it("takes no address inside the person's own network", async () => {
	w = await alertWorld(["Hello"]);
	const { address } = w.phone("one");
	const add = (endpoint: string) =>
		w.as(async (ctx) => (await ctx.get(Alerts, {})).add({ kind: "browser", name: "x", ...address, endpoint }, ctx));
	await assert.rejects(add("https://192.168.1.1/x"), /no push service/);
	await assert.rejects(add("http://localhost:8799/x"), /no push service/);
});

it("gives an iPhone its page, signed in once by the person who made it", async () => {
	w = await alertWorld(["Hello"]);
	const at = `http://127.0.0.1:${w.server.port}`;
	const page = await fetch(`${at}${PHONE_PAGE}?t=abc.def`);
	assert.equal(page.status, 200);
	const html = await page.text();
	assert.match(html, new RegExp(`rel="manifest" href="${PHONE_MANIFEST}\\?t=abc\\.def"`));
	assert.match(html, new RegExp(`"worker":"${ALERTS_WORKER}"`), "the first page keeps Pi's worker from the start");
	const manifest = await (await fetch(`${at}${PHONE_MANIFEST}?t=abc.def`)).json();
	assert.deepEqual([manifest.start_url, manifest.display], [`${PHONE_PAGE}?t=abc.def`, "standalone"]);
	const wrong = await (await fetch(`${at}${PHONE_PAGE}?t=${encodeURIComponent('"><script>')}`)).text();
	assert.ok(!wrong.includes('"><script>'));

	const worker = await fetch(`${at}${ALERTS_WORKER}`);
	assert.match(worker.headers.get("content-type") ?? "", /^text\/javascript/);
	assert.doesNotMatch(worker.headers.get("content-security-policy") ?? "", /sandbox/);
	for (const [path, status] of [
		[`${FACES}T-violet.png`, 200],
		[`${FACES}nobody.png`, 404],
		[`${PHONE_LAUNCH}1179x2556-dark.png`, 200],
		[`${PHONE_PAGE}.css`, 200],
	] as const)
		assert.equal((await fetch(`${at}${path}`)).status, status, path);
	assert.equal((await fetch(`${at}${PHONE_PAGE}/link`, { method: "POST" })).status, 401, "nobody makes a link");
});
