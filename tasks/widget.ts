// The boards on a phone's Home Screen: listed among the spaces, so the app that is installed draws them, as a still
// picture of the same rectangle. Clock times, never "5 min ago": the picture stays as it is until the next one.

import type { Bot, SpaceBody } from "../model.ts";
import { momentWords } from "../words.ts";
import type { BOARD_WIDGETS } from "./contract.ts";
import { type Boards, barOf, byNews, byTurn, type Goal, isOpen, progressWords, sceneOf, type Task } from "./model.ts";
import { act, SHADES, svgOf, thing } from "./scene.ts";

export type BoardWidget = keyof typeof BOARD_WIDGETS;
export const BOARD_SPACES: readonly {
	readonly id: BoardWidget;
	readonly name: string;
	readonly emoji: string;
	readonly line: string;
}[] = [
	{ id: "tasks", name: "Tasks", emoji: "🧱", line: "What your bots are on" },
	{ id: "goals", name: "Goals", emoji: "🎯", line: "What you are after for longer" },
];
export const boardOf = (id: string) => BOARD_SPACES.find((board) => board.id === id);

const escaped = (text: string) =>
	text.replace(/[&<>"]/g, (sign) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[sign]!);
const clock = (at: number, now: number) => momentWords(at, now).replace(/^today /, "");

const STYLE = `
:root[data-widget] body{padding:0;font-size:14px;line-height:18px}
.tk{height:100vh;overflow:hidden;border-top:1px solid var(--line)}
.tk-n{display:flex;gap:8px;padding:5px 12px;background:var(--card);border-bottom:1px solid var(--line);color:var(--muted);font-size:12px;font-weight:600}
.tk-n b,.tk time,.tk-p{font:400 11px/16px ui-monospace,monospace;color:var(--muted)}
.tk-r{display:flex;align-items:stretch;border-bottom:1px solid var(--line)}
.tk-f{flex:none;display:flex;align-items:center;width:66px;padding:4px;border-right:1px solid var(--line)}
.tk-f svg{display:block;width:100%}
.tk-w{flex:1;min-width:0;align-self:center;padding:6px 10px}
.tk-t{display:flex;gap:8px;font-weight:600}.tk-t span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tk-d{overflow:hidden;color:var(--muted);font-size:12px;line-height:16px;text-overflow:ellipsis;white-space:nowrap}
.tk-d em{border-bottom:2px solid #ffaf01;color:var(--text);font-style:normal;font-weight:600}
.tk-b{display:flex;align-items:center;gap:8px}.tk-b div{display:flex;flex:1;max-width:140px}
.tk-b i{flex:1;max-width:12px;aspect-ratio:1;border:1px solid var(--line)}
.tk-0{padding:12px;color:var(--muted);font-size:13px}
[data-widget=small] .tk-f{width:50px}[data-widget=small] .tk time{display:none}
`;

const row = (figure: string, words: string) =>
	`<div class="tk-r"><div class="tk-f">${figure}</div><div class="tk-w">${words}</div></div>`;

function taskRow(task: Task, bot: Bot, now: number): string {
	// A picture shows what lasts: not whether the bot is at it this second.
	const scene = sceneOf(task, { mood: "working", scene: undefined });
	const needs = scene === "ask" ? "<em>Needs you</em> " : "";
	const again = task.nextAt === null ? "" : `Looks again ${momentWords(task.nextAt, now).replace(/^today /, "at ")}. `;
	return row(
		svgOf((pen) => act(pen, bot, scene, 0, true)),
		`<div class="tk-t"><span>${escaped(task.title)}</span><time>${clock(task.didAt, now)}</time></div>` +
			`<div class="tk-d">${needs}${escaped(again + (task.did || "Just started."))}</div>`,
	);
}

const HUE = { heart: "coral", carrot: "orange", coin: "yellow", star: "yellow" } as const;

function goalRow(goal: Goal, now: number): string {
	const { cells, lit } = barOf(goal, now);
	const shades = SHADES[HUE[goal.icon]];
	const cell = (_: unknown, at: number) =>
		at < lit ? `<i style="background:${shades[0]};border-color:${shades[2]}"></i>` : "<i></i>";
	const last = goal.log.at(-1);
	const under =
		goal.kind === "open"
			? `<div class="tk-d">${escaped(last?.text || goal.why || "Nothing logged yet.")}</div>`
			: `<div class="tk-b"><div>${Array.from({ length: cells }, cell).join("")}</div>` +
				`<span class="tk-p">${escaped(progressWords(goal, now))}</span></div>`;
	return row(
		svgOf((pen) => thing(pen, goal.icon, 0, { still: true })),
		`<div class="tk-t"><span>${escaped(goal.title)}</span></div>${under}`,
	);
}

/** The page the phone draws. */
export function boardPage(
	widget: BoardWidget,
	{ tasks, goals }: Boards,
	bots: readonly Bot[],
	now: number,
): Pick<SpaceBody, "html" | "data" | "saved"> {
	const part = (name: string, rows: readonly string[]) =>
		`<div class="tk-n">${name}<b>${rows.length}</b></div>${rows.join("")}`;
	const inner = () => {
		if (widget === "goals") {
			const rows = goals.filter(({ state }) => state === "open").map((goal) => goalRow(goal, now));
			return rows.length > 0 ? rows.join("") : '<p class="tk-0">No goals yet. Tell a bot what you are after.</p>';
		}
		const rows = (some: readonly Task[]) =>
			some.flatMap((task) => {
				const bot = bots.find(({ id }) => id === task.bot);
				return bot === undefined ? [] : [taskRow(task, bot, now)];
			});
		const open = tasks.filter(isOpen);
		const active = rows(open.filter((task) => task.active).toSorted(byNews));
		const rest = rows(open.filter((task) => !task.active).toSorted(byTurn));
		return active.length + rest.length === 0
			? '<p class="tk-0">Nothing under way. Ask a bot for something and it shows up here.</p>'
			: part("Active", active) + part("Inactive", rest);
	};
	return { html: `<style>${STYLE}</style><div class="tk">${inner()}</div>`, data: "null", saved: "{}" };
}

/** What the boards show, as one text: another text is news for the widgets. */
export const boardStands = (tasks: readonly Task[], goals: readonly Goal[]): string =>
	[
		...tasks.map(({ id, title, state, active, didAt, nextAt }) =>
			[id, title, state, active, didAt, nextAt].join(":"),
		),
		...goals.map(({ id, title, state, now, target, log }) => [id, title, state, now, target, log.length].join(":")),
	].join();
