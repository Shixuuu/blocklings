// The apps a person connected at Composio (`composio.ts`), each with its logo and whether it works.

import { useState } from "react";
import styles from "./connect.module.css";
import { LOGOS } from "./logos.ts";
import type { ComposioApp, ComposioStatus } from "./model.ts";

const WORDS: Readonly<Record<ComposioStatus, string>> = {
	active: "Active",
	waiting: "Not finished",
	expired: "Expired",
	failed: "Failed",
	off: "Off",
};

/** The logos the plugin has of its own go by its own names. */
const OURS: Readonly<Record<string, string>> = {
	googledrive: "google-drive",
	googlecalendar: "google-calendar",
	hugging_face: "hugging-face",
	jira: "atlassian",
	confluence: "atlassian",
};

export function ComposioApps({ apps }: { readonly apps: readonly ComposioApp[] }) {
	return (
		<ul className={styles.behindList}>
			{apps.map((app) => (
				<li key={app.slug}>
					<Mark app={app} key={app.icon} />
					<span>{app.name}</span>
					<span data-status={app.status}>{standingOf(app)}</span>
				</li>
			))}
		</ul>
	);
}

/** Composio's logo, else ours, else the name's first letter: also when a picture turns out to be none. */
function Mark({ app }: { readonly app: ComposioApp }) {
	const [broken, setBroken] = useState(0);
	const source = [app.icon, LOGOS[OURS[app.slug] ?? app.slug] ?? ""].filter((one) => one !== "")[broken];
	return (
		<span aria-hidden="true" className={styles.mark}>
			{source === undefined ? (
				app.name.charAt(0).toUpperCase()
			) : (
				<img alt="" height={18} onError={() => setBroken((times) => times + 1)} src={source} width={18} />
			)}
		</span>
	);
}

/** "Active, 1 more expired": the best account's, then the others'. */
export function standingOf({ status, others }: Pick<ComposioApp, "status" | "others">): string {
	const more = [...new Set(others)].map(
		(other) => `${others.filter((one) => one === other).length} more ${WORDS[other].toLowerCase()}`,
	);
	return [WORDS[status], ...more].join(", ");
}

export function countOf(apps: readonly ComposioApp[]): string {
	const active = apps.filter((app) => app.status === "active").length;
	return `${apps.length === 1 ? "1 app" : `${apps.length} apps`}, ${active} active`;
}
