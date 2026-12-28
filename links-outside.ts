// Links that leave Pi, from a page in a window of its own (a browser's app window). Such a window often has a browser
// profile of its own, and a link opened from it lands there, where the person is signed in nowhere. So they open in the
// machine's default browser, through the server (`links.ts`). In an ordinary tab nothing changes: that is their browser.
//
// Pi Roam's own sign-in opens its tab by `window.open`, which it offers no other way to choose. So that is answered here
// too, for as long as the Bots section shows.

import { useEffect, useRef } from "react";
import { useHubAction } from "./hub-context.tsx";
import { outsideOf, type Send, waitingTab } from "./outside.ts";

const inOwnWindow = () => !window.matchMedia("(display-mode: browser)").matches;

/** Has links out of Pi open in the person's own browser while the section shows. */
export function useLinksOutside(): void {
	const { action, call } = useHubAction();
	const { overlap } = action;
	const ask = useRef<(url: string) => Promise<boolean>>(undefined);
	ask.current = async (url) => {
		const asked = await overlap((ctx) => call.openLink({ url }, ctx));
		return asked.kind === "done" && asked.value.opened;
	};
	useEffect(() => {
		const real = window.open;
		const send: Send = (address) => {
			void ask.current?.(address).then((opened) => {
				if (!opened) real.call(window, address, "_blank", "noopener");
			});
		};
		const open: typeof window.open = (address, target, features) => {
			const to = String(address ?? "");
			if (!inOwnWindow()) return real.call(window, address, target, features);
			if (to === "" || to === "about:blank") return waitingTab(send) as unknown as Window;
			const outside = outsideOf(to, location.href);
			if (outside === undefined) return real.call(window, address, target, features);
			send(outside);
			return null;
		};
		const press = (event: MouseEvent) => {
			if (event.defaultPrevented || event.button > 1 || !inOwnWindow()) return;
			const link = event.target instanceof Element ? event.target.closest("a") : null;
			const outside =
				link === null || link.hasAttribute("download") ? undefined : outsideOf(link.href, location.href);
			if (outside === undefined) return;
			event.preventDefault();
			send(outside);
		};
		window.open = open;
		document.addEventListener("click", press, true);
		document.addEventListener("auxclick", press, true);
		return () => {
			if (window.open === open) window.open = real;
			document.removeEventListener("click", press, true);
			document.removeEventListener("auxclick", press, true);
		};
	}, []);
}
