// A space's page in its sandboxed frame, whole or as the still picture a widget is. What it draws comes from the server
// as it changes. The frame is another program: its messages are taken from it alone, and each is checked.

import { ErrorLine, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { SpacePage } from "./contract.ts";
import { useHubAction } from "./hub-context.tsx";
import type { Space } from "./model.ts";
import { SPACE_CHANNEL } from "./space-frame.ts";
import styles from "./spaces.module.css";

const READ = ["data", "saved"] as const;
const SAVE_MAX = 200_000;

export function SpaceFrame({
	space,
	widget,
}: {
	readonly space: Space;
	readonly widget?: { readonly width: number; readonly height: number };
}) {
	const { call, action: hubAction } = useHubAction();
	const hold = useHeld(SpacePage, { space: space.id }, READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const theme = useTheme();
	const frame = useRef<HTMLIFrameElement>(null);
	/** The page as it is loaded: its version, and whether its bridge listens. */
	const [loaded, setLoaded] = useState<{ readonly version: number; readonly path: string }>();
	const [listens, setListens] = useState("");
	const [failed, setFailed] = useState<string>();
	const { version } = space;
	const size = widget === undefined ? "" : `&width=${widget.width}&height=${widget.height}`;
	const query = useEffectEvent(() => `?theme=${theme}${size}`);
	useEffect(() => {
		if (held === undefined) return;
		let gone = false;
		void overlap((ctx) => held.plain.open({}, ctx)).then((opened) => {
			if (gone) return;
			setFailed(opened.kind === "failed" ? opened.error : undefined);
			if (opened.kind === "done") setLoaded({ version, path: opened.value.path + query() });
		});
		return () => {
			gone = true;
		};
	}, [held, version, overlap]);
	const { data, saved } = held?.data ?? {};
	const path = loaded?.path;
	useEffect(() => {
		if (path === undefined || listens !== path || data === undefined || saved === undefined) return;
		const now = { channel: SPACE_CHANNEL, theme, data: JSON.parse(data), saved: JSON.parse(saved) };
		// Sandboxed, it has no origin to name; the frame holds this space's page and nothing else.
		frame.current?.contentWindow?.postMessage(now, "*");
	}, [path, listens, data, saved, theme]);
	const heard = useEffectEvent((event: MessageEvent) => {
		if (event.source === null || event.source !== frame.current?.contentWindow) return;
		const said = event.data as Readonly<Record<string, unknown>> | null;
		if (typeof said !== "object" || said?.channel !== SPACE_CHANNEL || held === undefined) return;
		if (said.kind === "ready" && path !== undefined) setListens(path);
		if (said.kind === "trouble" && typeof said.text === "string" && loaded?.version === version) {
			const trouble = { version, text: said.text.slice(0, 1000) };
			void overlap((ctx) => held.plain.trouble(trouble, ctx));
		}
		// A picture of it is pressed by nobody.
		if (widget !== undefined) return;
		const { change } = said;
		if (said.kind === "save" && typeof change === "string" && change.length <= SAVE_MAX)
			void overlap((ctx) => held.plain.save({ change }, ctx));
		if (said.kind === "refresh" && !hubAction.pending)
			void hubAction.overlap((ctx) => call.refreshSpace({ id: space.id }, ctx));
	});
	useEffect(() => {
		window.addEventListener("message", heard);
		return () => window.removeEventListener("message", heard);
	}, []);
	if (failed !== undefined) return <ErrorLine text={failed} />;
	return path === undefined ? (
		<div className={styles.frame} />
	) : (
		<iframe
			className={styles.frame}
			key={path}
			ref={frame}
			referrerPolicy="no-referrer"
			// Its answer says so too (`frameHeaders`).
			sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
			src={path}
			tabIndex={widget === undefined ? undefined : -1}
			title={space.name}
		/>
	);
}

const DARK = "(prefers-color-scheme: dark)";

/** Pi's light or dark as it shows now. */
export function useTheme(): "light" | "dark" {
	return useSyncExternalStore(
		(changed) => {
			const system = matchMedia(DARK);
			const chosen = new MutationObserver(changed);
			chosen.observe(document.documentElement, { attributes: true, attributeFilter: ["data-color-scheme"] });
			system.addEventListener("change", changed);
			return () => {
				chosen.disconnect();
				system.removeEventListener("change", changed);
			};
		},
		() => {
			const chosen = document.documentElement.dataset.colorScheme;
			return chosen === "dark" || (chosen !== "light" && matchMedia(DARK).matches) ? "dark" : "light";
		},
	);
}
