import { useEffect } from "react";
import { watchPage } from "./stage.ts";

/** Moves every change of the page while it is mounted: one for the page's life, whatever app or plugin draws in it. */
export function Motion() {
	useEffect(() => watchPage(), []);
	return null;
}
