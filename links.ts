// Opening an address in the default browser of the machine Pi runs on. A page in a window of its own (Pi Roam as an app)
// keeps its own browser profile, where the person is signed in nowhere: what they sign in to belongs in their browser.

import { spawn } from "node:child_process";

/** An opener that fails says so at once; one that becomes the browser goes on running. */
const FAILS_WITHIN = 1500;

const OPENERS: Partial<Record<NodeJS.Platform, readonly string[]>> = {
	linux: ["xdg-open"],
	darwin: ["open"],
	win32: ["rundll32", "url.dll,FileProtocolHandler"],
};

/** Whether a page at `origin` is shown on this machine, as far as its address tells. */
export function isHere(origin: string | null | undefined): boolean {
	const host = origin === null || origin === undefined ? undefined : URL.parse(origin)?.hostname;
	return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

/** Opens a web address in the person's default browser; `false`: there is none to open here. */
export async function openInBrowser(address: string): Promise<boolean> {
	const url = URL.parse(address);
	const [command, ...args] = OPENERS[process.platform] ?? [];
	if (url === null || !/^https?:$/.test(url.protocol) || command === undefined) return false;
	const { DISPLAY, WAYLAND_DISPLAY } = process.env;
	// Without a desktop it would start a browser for the terminal.
	if (process.platform === "linux" && !DISPLAY && !WAYLAND_DISPLAY) return false;
	const child = spawn(command, [...args, url.href], { detached: true, stdio: "ignore" });
	child.unref();
	return new Promise((resolve) => {
		const timer = setTimeout(() => resolve(true), FAILS_WITHIN);
		const ended = (opened: boolean) => {
			clearTimeout(timer);
			resolve(opened);
		};
		child.once("error", () => ended(false));
		child.once("exit", (code) => ended(code === 0));
	});
}
