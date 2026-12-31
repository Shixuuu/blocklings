// What keeps a task going, under it: each with the sign its runs have in a chat.

import { Bolt, Clock, Heart } from "../pixels.tsx";
import type { RunKind } from "../run-lines.ts";
import styles from "./board.module.css";
import type { Driver } from "./drivers.ts";

const SIGNS = { cron: Clock, heartbeat: Heart, hook: Bolt } as const;
const SAYS: Readonly<Record<RunKind, string>> = { cron: "On a schedule", heartbeat: "Heartbeat", hook: "Hook" };

export function Drivers({ drivers, more = 0 }: { readonly drivers: readonly Driver[]; readonly more?: number }) {
	if (drivers.length === 0) return null;
	return (
		<span className={styles.drivers}>
			{drivers.map(({ id, kind, title, when, off, failed }) => {
				const Sign = SIGNS[kind];
				return (
					<span data-failed={failed ? "" : undefined} data-off={off ? "" : undefined} key={id} title={SAYS[kind]}>
						<Sign />
						<span>
							{title}
							{when === "" ? null : <small> {when}</small>}
						</span>
					</span>
				);
			})}
			{more > 0 ? <small>{more} more</small> : null}
		</span>
	);
}
