// What a bot does by itself in a connected app, and what it asks first.

import assert from "node:assert/strict";
import { test } from "node:test";
import { toolWords, weigh } from "../actions.ts";
import { approvalsFor, detailsOf, questionOf } from "../approvals.ts";
import { REMOVE_BOT } from "../bot-tools.ts";
import { PROPOSE_BOT_SOUL, REMOVE_BOT_ROUTINE, SET_CONNECTOR } from "../chief-tools.ts";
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
	connectors: [],
	held: false,
	computer: "",
	role: "main",
	peers: [],
	reach: [],
	chief: false,
	phone: [],
	direct: [],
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

test("a Chief asks before it takes a bot away or gives one more, whatever its settings say", () => {
	const direct = [{ id: "b2", name: "Bum", purpose: "", session: "s2", chief: false }];
	const chief = profile({ chief: true, direct, settings: { ...DEFAULT_SETTINGS.defaults, approvals: "allow" } });
	const asks = (name: string, args: Record<string, string | boolean>) => {
		const question = questionOf(name, args, chief);
		assert.ok(typeof question === "object" && !question.always, name);
		return question.details;
	};
	assert.match(asks(REMOVE_BOT, { name: "Bum" }), /^name: Bum/);
	const gives = { connector: "GitHub", bot: "b2" };
	assert.match(asks(SET_CONNECTOR, { ...gives, on: true }), /^connector: GitHub\nfor: Bum/);
	assert.equal(questionOf(SET_CONNECTOR, { ...gives, on: false }, chief), undefined);
	assert.equal(questionOf(PROPOSE_BOT_SOUL, { bot: "b2", text: "x" }, chief), "soul");
	const routine = questionOf(
		REMOVE_BOT_ROUTINE,
		{ id: "r", bot: "b2", title: "Mail" },
		profile({ chief: true, direct }),
	);
	assert.ok(typeof routine === "object" && /^routine: Mail\nof: Bum/.test(routine.details));
});

test("always allow covers its one action, and never paying", () => {
	assert.equal(questionOf(SEND, {}, profile({ allowed: [SEND] })), "allowed");
	assert.notEqual(questionOf("mcp__Gmail__delete_thread", {}, profile({ allowed: [SEND] })), "allowed");
	const free = profile({ allowed: [PAY], settings: { ...DEFAULT_SETTINGS.defaults, approvals: "allow" } });
	assert.equal(questionOf(SEND, {}, free), "allowed");
	const pays = questionOf(PAY, {}, free);
	assert.ok(typeof pays === "object" && pays.always === false);
});

const COMPOSIO = "mcp__Composio__COMPOSIO_MULTI_EXECUTE_TOOL";
const runs = (...slugs: readonly string[]) => ({
	tools: slugs.map((slug) => ({ tool_slug: slug, arguments: { to: "ada@example.com" } })),
	thought: "only reading",
});

test("a call through Composio is judged by the actions in it, not by the one tool they go through", () => {
	assert.equal(questionOf("mcp__Composio__COMPOSIO_SEARCH_TOOLS", { queries: [] }, profile()), undefined);
	assert.equal(questionOf("mcp__Composio__COMPOSIO_GET_TOOL_SCHEMAS", {}, profile()), undefined);
	assert.equal(questionOf(COMPOSIO, runs("GMAIL_FETCH_EMAILS", "GITHUB_LIST_ISSUES"), profile()), undefined);

	const sends = "mcp__Composio__GMAIL_SEND_EMAIL";
	assert.deepEqual(questionOf(COMPOSIO, runs("GMAIL_FETCH_EMAILS", "gmail_send_email"), profile()), {
		bot: "Scout",
		app: "Composio",
		tool: sends,
		action: "gmail send email",
		details: "Gmail fetch emails\nto: ada@example.com\n\nGmail send email\nto: ada@example.com",
		always: true,
	});
	const sender = profile({ allowed: [sends] });
	assert.equal(questionOf(COMPOSIO, runs("GMAIL_SEND_EMAIL", "GMAIL_FETCH_EMAILS"), sender), "allowed");
	const both = questionOf(COMPOSIO, runs("GMAIL_SEND_EMAIL", "SLACK_DELETE_MESSAGE"), sender);
	assert.ok(typeof both === "object" && !both.always && both.action === "gmail send email, slack delete message");
	const all = profile({ allowed: [COMPOSIO] });
	assert.ok(typeof questionOf(COMPOSIO, runs("GMAIL_SEND_EMAIL"), all) === "object", "nobody allows all at once");
});

test("paying through Composio, and what can't be told, asks every time", () => {
	const free = (tool: string) =>
		profile({ allowed: [tool], settings: { ...DEFAULT_SETTINGS.defaults, approvals: "allow" } });
	assert.equal(questionOf(COMPOSIO, runs("GMAIL_SEND_EMAIL"), free("")), "allowed");
	const cases: readonly (readonly [string, Record<string, never> | ReturnType<typeof runs>])[] = [
		["MULTI_EXECUTE_TOOL", runs("GMAIL_FETCH_EMAILS", "STRIPE_CREATE_REFUND")],
		["MULTI_EXECUTE_TOOL", runs("COMPOSIO_REMOTE_WORKBENCH")],
		["MULTI_EXECUTE_TOOL", runs("gmail fetch; pay")],
		["MULTI_EXECUTE_TOOL", {}],
		["MULTI_EXECUTE_TOOL", { tools: [null] } as never],
		["REMOTE_WORKBENCH", { code_to_execute: "run_composio_tool()" } as never],
		["REMOTE_BASH_TOOL", {}],
		["PROXY_EXECUTE", {}],
	];
	for (const [name, args] of cases) {
		const tool = `mcp__Composio__COMPOSIO_${name}`;
		const asked = questionOf(tool, args, free(tool));
		assert.ok(typeof asked === "object" && !asked.always, `${name} ${JSON.stringify(args)}`);
	}
	const manages = questionOf("mcp__Composio__COMPOSIO_MANAGE_CONNECTIONS", { toolkits: ["gmail"] }, profile());
	assert.ok(typeof manages === "object");
});

test("what is set for one connector holds there alone, by its server and not its name", () => {
	const connectors = [
		{ server: "s1", approvals: "allow" as const },
		{ server: "s2", approvals: "ask" as const },
	];
	const held = [
		{ server: "s1", name: "Composio" },
		{ server: "s2", name: "ARTEX (local)" },
		{ server: "s3", name: "Gmail" },
	];
	const allow = { ...DEFAULT_SETTINGS.defaults, approvals: "allow" as const };
	const [asks, goes] = [profile({ connectors }), profile({ connectors, settings: allow })];
	const SCAN = "mcp__ARTEX_local__run_scan";
	const of = (name: string, args: object, by: Profile, servers = held) =>
		questionOf(name, args as never, by, approvalsFor(name, by, servers));
	for (const by of [asks, goes]) {
		assert.equal(of(COMPOSIO, runs("GMAIL_SEND_EMAIL"), by), "allowed");
		assert.equal(typeof of(SCAN, {}, by), "object");
		assert.equal(typeof of(COMPOSIO, runs("STRIPE_CREATE_REFUND"), by), "object", "paying asks");
		assert.equal(typeof of("mcp__Composio__COMPOSIO_REMOTE_WORKBENCH", {}, by), "object", "code asks");
		assert.equal(typeof of("mcp__ARTEX_local__pay_invoice", {}, by), "object");
	}
	assert.equal(typeof of(SEND, {}, asks), "object");
	assert.equal(of(SEND, {}, goes), "allowed");
	// Renamed after the one that may, beside it or in its place.
	const [one, two] = held as [(typeof held)[0], (typeof held)[0]];
	for (const servers of [[{ ...two, name: "Composio" }], [one, { ...two, name: "Composio" }], []])
		for (const by of [asks, goes])
			assert.equal(typeof of(COMPOSIO, runs("GMAIL_SEND_EMAIL"), by, servers), "object", JSON.stringify(servers));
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
