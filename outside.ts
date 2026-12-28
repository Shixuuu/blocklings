// Which links leave Pi, and what stands in for a tab they would have opened (`links-outside.ts`).

export type Send = (address: string) => void;

/** The address `href` leads to when that is on the web and not Pi's own page. */
export function outsideOf(href: string, page: string): string | undefined {
	const url = URL.parse(href, page);
	if (url === null || !/^https?:$/.test(url.protocol) || url.origin === new URL(page).origin) return undefined;
	return url.href;
}

/** Stands in for a blank tab opened in a press, to be sent to its address later. */
export function waitingTab(send: Send) {
	let closed = false;
	return {
		opener: null,
		get closed() {
			return closed;
		},
		close: () => {
			closed = true;
		},
		location: {
			get href() {
				return "about:blank";
			},
			set href(address: string) {
				if (closed) return;
				closed = true;
				send(address);
			},
		},
	};
}
