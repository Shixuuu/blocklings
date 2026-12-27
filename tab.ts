// A tab opened in the press that asked for it, waiting for the address of a sign-in: a later one would be blocked.

import { useEffect, useRef, useState } from "react";

export type Tab = {
	readonly open: () => void;
	/** Sends the waiting tab to `address`; `false`: none waits. */
	readonly go: (address: string) => boolean;
	readonly close: () => void;
};

export function useTab(): Tab {
	const held = useRef<Window | null>(null);
	const [tab] = useState<Tab>(() => ({
		open: () => {
			held.current?.close();
			held.current = window.open("about:blank", "_blank");
			if (held.current !== null) held.current.opener = null;
		},
		go: (address) => {
			const waiting = held.current;
			held.current = null;
			if (waiting === null || waiting.closed) return false;
			waiting.location.href = address;
			return true;
		},
		close: () => {
			held.current?.close();
			held.current = null;
		},
	}));
	useEffect(() => () => held.current?.close(), []);
	return tab;
}
