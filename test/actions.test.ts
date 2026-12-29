// What a bot does by itself in a connected app, and what it asks first.

import assert from "node:assert/strict";
import { test } from "node:test";
import { toolWords, weigh } from "../actions.ts";
import { detailsOf, questionOf } from "../approvals.ts";
import { REMOVE_BOT } from "../bot-tools.ts";
import { missingOf } from "../computer-tools.ts";
import type { Profile } from "../contract.ts";
import { DEFAULT_SETTINGS } from "../model.ts";

test("reading and drafting is free, changing asks, paying always asks", () => {
	const of = (weight: string, names: readonly string[]) => {
		for (const name of names) assert.equal(weigh(name), weight, name);
	};
	of("free", ["search_threads", "getIssue", "notion-fetch", "create_draft", "list_payment_methods", "web_search_exa"]);
	of("asks", [
		"send_message",
		"create_issue",
		"notion-update-page",
		"delete_file",
		"send_draft",
		"do_the_thing",
		"merge_pull_request",
	]);
	of("pays", ["create_payment_link", "pay_invoice", "refund_order", "checkout"]);
});

const profile = (change: Partial<Profile> = {}): Profile => ({
	bot: "b",
	name: "Scout",
	settings: DEFAULT_SETTINGS.defaults,
	allowed: [],
	held: false,
	computer: "",
	role: "main",
	room: "",
	peers: [],
	reach: [],
	...change,
});
const SEND = "mcp__Gmail__send_message";
const PAY = "mcp__Stripe__create_payment_link";

test("a call that sends is asked about, with what it sends readable", () => {
	assert.deepEqual(questionOf(SEND, { to: "ada@example.com", replyTo: ["a"] }, profile()), {
		bot: "Scout",
		app: "Gmail",
		tool: SEND,
		action: "send message",
		details: 'to: ada@example.com\nreply to: ["a"]',
		always: true,
	});
	assert.equal(questionOf("mcp__Gmail__search_threads", {}, profile()), undefined);
	assert.equal(questionOf("bash", { command: "rm" }, profile()), undefined);
	assert.equal(questionOf("propose_soul", { text: "" }, profile()), "soul");
});

test("always allow covers its one action, and never paying", () => {
	assert.equal(questionOf(SEND, {}, profile({ allowed: [SEND] })), "allowed");
	assert.notEqual(questionOf("mcp__Gmail__delete_thread", {}, profile({ allowed: [SEND] })), "allowed");
	const free = profile({ allowed: [PAY], settings: { ...DEFAULT_SETTINGS.defaults, approvals: "allow" } });
	assert.equal(questionOf(SEND, {}, free), "allowed");
	const pays = questionOf(PAY, {}, free);
	assert.ok(typeof pays === "object" && pays.always === false);
});

test("removing a bot asks first, each time, unless nothing is asked about", () => {
	const asked = questionOf(REMOVE_BOT, { name: "Otto" }, profile());
	assert.ok(typeof asked === "object" && !asked.always && asked.details.startsWith("name: Otto\n"));
	const free = profile({ settings: { ...DEFAULT_SETTINGS.defaults, approvals: "allow" } });
	assert.equal(questionOf(REMOVE_BOT, { name: "Otto" }, free), "allowed");
});

test("details name each argument in words", () => {
	assert.equal(detailsOf({ calendar_id: "x", allDay: true }), "calendar id: x\nall day: true");
	assert.equal(toolWords("mcp__My_Notes__create-page"), "Create page in My Notes");
});

test("a step on the desktop says what it lacks", () => {
	assert.equal(missingOf({ do: "click", x: 10, y: 20 }), undefined);
	assert.equal(missingOf({ do: "click", x: 10 }), "x and y");
	assert.equal(missingOf({ do: "drag", x: 1, y: 2 }), "x, y, toX and toY");
	assert.equal(missingOf({ do: "type" }), "text");
	assert.equal(missingOf({ do: "look" }), undefined);
});
