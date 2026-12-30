// The apps a person can connect in one press. Data only, and nothing of any one Pi: another service is another entry.
//
// - `mcp`: a remote MCP server that registers a client by itself, so Connect opens the service's own sign-in.
// - `github`, `google`: services that don't. The person makes their own app there once (`own-apps.ts`), then signs in.
// - `phone`: what the Android app sends of the phone it is on (`phone/`). It only ever reads.
// - `computer`: a tool installed on the computer of each bot it is switched on for; its sites are signed in to there.

import type { PhonePart } from "./phone/contract.ts";

export type Way =
	| { readonly kind: "mcp"; readonly url: string }
	| { readonly kind: "github"; readonly url: string }
	| { readonly kind: "google"; readonly url: string; readonly scopes: readonly string[] }
	| { readonly kind: "phone"; readonly part: PhonePart }
	| {
			readonly kind: "computer";
			/** Shell scripts that put it on a bot's computer and take it off, run as the bot. */
			readonly install: string;
			readonly remove: string;
			/** How the bot uses it, told to the bot. */
			readonly use: string;
			/** The same where it is used on the person's machine, from the bot's terminal. */
			readonly useHere: string;
	  };

export type CatalogApp = {
	readonly id: string;
	readonly name: string;
	/** What a bot can do with it, in a line. */
	readonly line: string;
	readonly group: "Everyday" | "Work" | "Research" | "Build";
	readonly way: Way;
};

/** One connector with a person's other apps behind it (`composio.ts`). */
export const COMPOSIO = "composio";
const GOOGLE = "https://www.googleapis.com/auth/";

export const CATALOG: readonly CatalogApp[] = [
	{
		id: "gmail",
		name: "Gmail",
		line: "Read and search mail, write drafts",
		group: "Everyday",
		way: {
			kind: "google",
			url: "https://gmailmcp.googleapis.com/mcp/v1",
			scopes: [`${GOOGLE}gmail.readonly`, `${GOOGLE}gmail.compose`],
		},
	},
	{
		id: "google-calendar",
		name: "Google Calendar",
		line: "See and plan your days",
		group: "Everyday",
		way: {
			kind: "google",
			url: "https://calendarmcp.googleapis.com/mcp/v1",
			scopes: [
				`${GOOGLE}calendar.calendarlist.readonly`,
				`${GOOGLE}calendar.events`,
				`${GOOGLE}calendar.events.freebusy`,
			],
		},
	},
	{
		id: "google-drive",
		name: "Google Drive",
		line: "Find and read your files",
		group: "Everyday",
		way: {
			kind: "google",
			url: "https://drivemcp.googleapis.com/mcp/v1",
			scopes: [`${GOOGLE}drive.readonly`, `${GOOGLE}drive.file`],
		},
	},
	{
		id: "phone-notifications",
		name: "Phone notifications",
		line: "Read what the apps you pick show on your Android phone",
		group: "Everyday",
		way: { kind: "phone", part: "notifications" },
	},
	{
		id: "health-connect",
		name: "Health Connect",
		line: "Sleep, steps, workouts and heart rate from your Android phone",
		group: "Everyday",
		way: { kind: "phone", part: "health" },
	},
	{
		id: "notion",
		name: "Notion",
		line: "Search, read and write pages",
		group: "Everyday",
		way: { kind: "mcp", url: "https://mcp.notion.com/mcp" },
	},
	{
		id: "github",
		name: "GitHub",
		line: "Repositories, issues and pull requests",
		group: "Build",
		way: { kind: "github", url: "https://api.githubcopilot.com/mcp/" },
	},
	{
		id: COMPOSIO,
		name: "Composio",
		line: "Gmail, Slack, Trello and 1,500 more apps through one sign-in",
		group: "Everyday",
		way: { kind: "mcp", url: "https://connect.composio.dev/mcp" },
	},
	{
		id: "linear",
		name: "Linear",
		line: "Issues and projects",
		group: "Work",
		way: { kind: "mcp", url: "https://mcp.linear.app/mcp" },
	},
	{
		id: "agent-reach",
		name: "Agent Reach",
		line: "Read and search YouTube, X, Reddit, Bilibili and more",
		group: "Research",
		way: {
			kind: "computer",
			install:
				"pipx install uv && " +
				"uv tool install --force https://github.com/Panniantong/Agent-Reach/releases/latest/download/agent-reach.zip && " +
				"agent-reach setup",
			remove: "uv tool uninstall agent-reach",
			use:
				'the agent-reach command searches and reads YouTube, X, Reddit, Bilibili and other sites. Run "agent-reach channels" ' +
				"for what it can do; it answers in JSON. When it says NEED_LOGIN, ask_to_take_over for the person to sign in there.",
			useHere:
				"the agent-reach program is installed there with the person's own sign-ins to YouTube, X, Reddit, Bilibili and " +
				'others. "agent-reach --help" says what it can do, "agent-reach doctor --json" which sites work and through ' +
				"which program. Only search and read with it. Never print its sign-ins, and ask before anything that posts, " +
				"likes or follows. When a site is signed out, tell the person.",
		},
	},
	{
		id: "exa",
		name: "Exa",
		line: "Search the web and read pages",
		group: "Research",
		way: { kind: "mcp", url: "https://mcp.exa.ai/mcp" },
	},
	{
		id: "todoist",
		name: "Todoist",
		line: "Add, plan and tick off tasks",
		group: "Everyday",
		way: { kind: "mcp", url: "https://ai.todoist.net/mcp" },
	},
	{
		id: "fastmail",
		name: "Fastmail",
		line: "Mail, calendar and contacts",
		group: "Everyday",
		way: { kind: "mcp", url: "https://api.fastmail.com/mcp" },
	},
	{
		id: "dropbox",
		name: "Dropbox",
		line: "Find, read and share files",
		group: "Everyday",
		way: { kind: "mcp", url: "https://mcp.dropbox.com/mcp" },
	},
	{
		id: "atlassian",
		name: "Atlassian",
		line: "Jira issues and Confluence pages",
		group: "Work",
		way: { kind: "mcp", url: "https://mcp.atlassian.com/v1/mcp" },
	},
	{
		id: "clickup",
		name: "ClickUp",
		line: "Tasks and docs",
		group: "Work",
		way: { kind: "mcp", url: "https://mcp.clickup.com/mcp" },
	},
	{
		id: "airtable",
		name: "Airtable",
		line: "Read and edit your bases",
		group: "Work",
		way: { kind: "mcp", url: "https://mcp.airtable.com/mcp" },
	},
	{
		id: "granola",
		name: "Granola",
		line: "Look things up in meeting notes",
		group: "Work",
		way: { kind: "mcp", url: "https://mcp.granola.ai/mcp" },
	},
	{
		id: "intercom",
		name: "Intercom",
		line: "Customer conversations",
		group: "Work",
		way: { kind: "mcp", url: "https://mcp.intercom.com/mcp" },
	},
	{
		id: "stripe",
		name: "Stripe",
		line: "Payments, customers and invoices",
		group: "Work",
		way: { kind: "mcp", url: "https://mcp.stripe.com" },
	},
	{
		id: "zapier",
		name: "Zapier",
		line: "Actions in thousands of other apps",
		group: "Work",
		way: { kind: "mcp", url: "https://mcp.zapier.com/api/mcp/mcp" },
	},
	{
		id: "tavily",
		name: "Tavily",
		line: "Search, crawl and extract pages",
		group: "Research",
		way: { kind: "mcp", url: "https://mcp.tavily.com/mcp" },
	},
	{
		id: "hugging-face",
		name: "Hugging Face",
		line: "Models, datasets and papers",
		group: "Research",
		// Without `login` it answers anyone, as nobody: no sign-in would ever be asked for.
		way: { kind: "mcp", url: "https://huggingface.co/mcp?login" },
	},
	{
		id: "context7",
		name: "Context7",
		line: "Current docs of code libraries",
		group: "Build",
		way: { kind: "mcp", url: "https://mcp.context7.com/mcp" },
	},
	{
		id: "sentry",
		name: "Sentry",
		line: "Errors and what caused them",
		group: "Build",
		way: { kind: "mcp", url: "https://mcp.sentry.dev/mcp" },
	},
	{
		id: "supabase",
		name: "Supabase",
		line: "Your projects and databases",
		group: "Build",
		way: { kind: "mcp", url: "https://mcp.supabase.com/mcp" },
	},
	{
		id: "cloudflare",
		name: "Cloudflare",
		line: "Sites, workers and DNS",
		group: "Build",
		way: { kind: "mcp", url: "https://mcp.cloudflare.com/mcp" },
	},
];

export function catalogApp(id: string): CatalogApp | undefined {
	return CATALOG.find((app) => app.id === id);
}
