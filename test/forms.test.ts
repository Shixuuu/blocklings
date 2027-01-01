// The forms of what bots ask. Pi Roam keeps each one's shape under its version and refuses another shape under the same
// one: such a request can't be asked any more. A new server has kept none, so only this list notices. Changed a form?
// Raise its version, migrate what was asked before, and write both down here.
import assert from "node:assert/strict";
import { it } from "node:test";
import { ActionApproval, SecretRequest, SoulApproval } from "../contract.ts";

it("have a new version whenever they changed", () => {
	const forms = [ActionApproval, SoulApproval, SecretRequest].map(({ name, version, fingerprint }) => [
		name,
		version,
		fingerprint,
	]);
	assert.deepEqual(forms, [
		["shixu.blocklings.action", 1, "030e45456d00c242:0ea296fab72b8835"],
		["shixu.blocklings.soul", 2, "f0293805e20a0c46:bd7c2f12763ea21d"],
		["shixu.blocklings.secret", 1, "8271c6766ff707dd:4fe79f7a61df5cbd"],
	]);
});

it("read what was asked and answered before", () => {
	const asked = { bot: "Tess", before: "a", after: "b" };
	assert.deepEqual(SoulApproval.inputAt(asked, 1), asked);
	assert.deepEqual(SoulApproval.answerAt({ allow: true }, 1), { allow: true });
});
