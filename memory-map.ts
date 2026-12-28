// A bot's notes as a graph, in words short enough to read in place of the notes: headings and paths, never contents.

import type { MapNode } from "./memory.ts";

/** Lines a list of the map holds at most. */
const MOST = 25;

function list(title: string, lines: readonly string[]): string {
	if (lines.length === 0) return `${title}: none`;
	const more = lines.length > MOST ? [`- and ${lines.length - MOST} more`] : [];
	return [`${title}:`, ...lines.slice(0, MOST), ...more].join("\n");
}

/** The map around the note at `path`, or of the whole folder. */
export function mapText(nodes: readonly MapNode[], path?: string): string {
	const byPath = new Map(nodes.map((node) => [node.path, node]));
	const named = (to: string) => `- ${to} - ${byPath.get(to)?.title ?? to}`;
	if (path !== undefined) {
		const asked = path.replace(/^\.\//, "").replace(/^(\.\.\/){2}_shared\//, "_shared/");
		const node = byPath.get(asked);
		if (node === undefined) return `No note at ${path}. search_memory finds one by its words.`;
		const near = new Set([...node.to, ...node.from]);
		const further = new Map<string, string>();
		for (const next of near)
			for (const far of [...byPath.get(next)!.to, ...byPath.get(next)!.from])
				if (far !== asked && !near.has(far) && !further.has(far)) further.set(far, next);
		return [
			`${asked} - ${node.title}`,
			list("Links to", node.to.map(named)),
			list("Linked from", node.from.map(named)),
			list(
				"One step further",
				[...further].map(([far, by]) => `${named(far)} (by ${by})`),
			),
		].join("\n\n");
	}
	const degree = ({ to, from }: MapNode) => to.length + from.length;
	const links = nodes.reduce((sum, { to }) => sum + to.length, 0);
	const hubs = nodes.filter((node) => degree(node) > 0).toSorted((a, b) => degree(b) - degree(a));
	const alone = nodes.filter(({ path: at, from }) => at.startsWith("library/") && from.length === 0);
	return [
		`${nodes.length} notes, ${links} links.`,
		list(
			"Most linked",
			hubs.map((node) => `${named(node.path)} (${degree(node)})`),
		),
		list(
			"In the library, and nothing links to them",
			alone.map((node) => named(node.path)),
		),
	].join("\n\n");
}
