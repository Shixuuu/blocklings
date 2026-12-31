// The boards' data on the page, their changes with a way back, and what each bot does now.

import { type Held, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { TaskBoard } from "./contract.ts";

const READ = ["tasks", "goals", "doing"] as const;
export type BoardHeld = Held<typeof TaskBoard, typeof READ>;
type Ctx = Parameters<BoardHeld["plain"]["undo"]>[1];

export const BoardContext = createContext<ReturnType<typeof useBoard> | null>(null);
export function useBoardHere() {
	const board = useContext(BoardContext);
	if (board === null) throw new Error("used outside a board");
	return board;
}

/** How long a change can be taken back. */
const UNDO_FOR = 6000;

export function useBoard() {
	const hold = useHeld(TaskBoard, {}, READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const [undo, setUndo] = useState<{ readonly say: string; readonly token: string }>();
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);
	const tell = (next: typeof undo) => {
		clearTimeout(timer.current);
		setUndo(next);
		if (next !== undefined) timer.current = setTimeout(() => setUndo(undefined), UNDO_FOR);
	};
	return {
		hold,
		held,
		action,
		undo,
		/** Makes a change; `say`: what the way back is offered with. Whether it was made. */
		change: async (
			say: string,
			work: (plain: BoardHeld["plain"], ctx: Ctx) => Promise<{ readonly undo: string }>,
		): Promise<boolean> => {
			if (held === undefined) return false;
			const made = await action.run((ctx) => work(held.plain, ctx));
			if (made.kind !== "done") return false;
			tell({ say, token: made.value.undo });
			return true;
		},
		takeBack: async () => {
			if (held === undefined || undo === undefined) return;
			tell(undefined);
			await action.run((ctx) => held.plain.undo({ undo: undo.token }, ctx));
		},
	};
}
