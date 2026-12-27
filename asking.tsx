// What bots ask from a session no chat here shows: a routine's background session, a member's session of a group chat.
// The same cards as in a chat, where the person looks.

import { RequestCard } from "@earendil-works/pi-roam/v1/web";
import { useContext } from "react";
import styles from "./asking.module.css";
import { AsksContext } from "./hub-context.tsx";

export function Asking({ sessions }: { readonly sessions: readonly string[] }) {
	const asks = useContext(AsksContext);
	const cards = sessions
		.flatMap((session) => asks.get(session) ?? [])
		.flatMap(({ conversation: from, request }) =>
			from === undefined
				? []
				: [
						<RequestCard
							at={{ session: from.session, conversation: from.key, entry: from.entry }}
							key={request}
							request={request}
						/>,
					],
		);
	return cards.length === 0 ? null : <div className={styles.asking}>{cards}</div>;
}
