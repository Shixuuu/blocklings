// The live screen of a bot's computer: a canvas the server's relay draws on, taking the mouse and keyboard only while a
// person has the computer.

import { useEffect, useRef, useState } from "react";
import styles from "./computer.module.css";
import { connectScreen, type ScreenLink } from "./rfb.ts";

export function Screen({
	address,
	writes,
	onLost,
}: {
	/** A single-use address for the screen's socket; `undefined`: refused. */
	readonly address: () => Promise<string | undefined>;
	readonly writes: boolean;
	readonly onLost: () => void;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const [link, setLink] = useState<ScreenLink>();
	const [shows, setShows] = useState(false);
	const [lost, setLost] = useState(false);
	useEffect(() => {
		let gone = false;
		let opened: ScreenLink | undefined;
		void address().then((path) => {
			const target = canvas.current;
			if (gone || path === undefined || target === null) return;
			opened = connectScreen(new URL(path, location.origin.replace(/^http/, "ws")).href, target, {
				onReady: () => setShows(true),
				onClosed: () => {
					if (!gone) setLost(true);
				},
			});
			setLink(opened);
		});
		return () => {
			gone = true;
			opened?.close();
		};
	}, [address]);
	useEffect(() => {
		if (!lost) return;
		const again = setTimeout(onLost, 1500);
		return () => clearTimeout(again);
	}, [lost, onLost]);
	useEffect(() => {
		link?.setWrites(writes);
		if (writes) canvas.current?.focus();
	}, [writes, link]);
	return (
		<canvas
			aria-label="The computer’s screen"
			className={styles.screen}
			data-shows={shows ? "" : undefined}
			height={800}
			ref={canvas}
			role="img"
			tabIndex={writes ? 0 : -1}
			width={1280}
		/>
	);
}
