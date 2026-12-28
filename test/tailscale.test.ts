// Who sees and changes what: everyone here whether Pi is on the tailnet; the switch and the page to sign in on, admins.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { blocklingsPlugin } from "../plugin.ts";
import server from "../server.ts";
import { TailscaleKind } from "../tailscale/contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof TailscaleKind>;
beforeEach(async () => {
	k = await kindServer({ name: blocklingsPlugin.name, root: ROOT, server }, TailscaleKind, context);
});
afterEach(() => k.close());

it("is off until switched on, and shows a Viewer neither the switch nor the page to sign in on", async () => {
	const ann = await k.person("Ann");
	const thing = await k.thingIn(k.pi);
	await k.role(k.pi, thing, { kind: "person", person: ann.person }, "viewer");
	await k.holding(ann, k.pi, thing, async (ref, ctx) => {
		await until(ref.status!, ({ phase, origin }) => phase === "off" && origin === "", within("off", ctx));
		assert.equal(ref.connect, undefined);
		assert.equal(ref.leave, undefined);
		assert.equal(ref.link, undefined);
	});
});

it("gives an Editor no switch either", async () => {
	const bob = await k.person("Bob");
	const thing = await k.thingIn(k.pi);
	await k.role(k.pi, thing, { kind: "person", person: bob.person }, "editor");
	await k.holding(bob, k.pi, thing, async (ref) => {
		assert.equal(ref.connect, undefined);
		assert.equal(ref.link, undefined);
	});
});
