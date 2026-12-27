// What a bot asks a person to decide: an action in a connected app, and a change to who it is. The same form shows in
// the chat's card and in Pi's Inbox.

import { Button } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { changesOf } from "./changes.ts";
import type { ActionApproval, SoulApproval } from "./contract.ts";
import styles from "./requests.module.css";

type ActionProps = RequestFormProps<Static<typeof ActionApproval.input>, Static<typeof ActionApproval.answer>>;
type SoulProps = RequestFormProps<Static<typeof SoulApproval.input>, Static<typeof SoulApproval.answer>>;

export function ActionForm({ input, canAnswer, pending, answer, failed }: ActionProps) {
	const say = (allow: "once" | "always" | "no") => () => void answer({ allow });
	return (
		<div className={styles.request}>
			{input.details === "" ? null : <pre>{input.details}</pre>}
			{canAnswer ? (
				<div className={styles.answers}>
					<Button disabled={pending} hierarchy="tertiary" onClick={say("no")}>
						Don’t
					</Button>
					{input.always ? (
						<Button disabled={pending} hierarchy="secondary" onClick={say("always")}>
							Always allow
						</Button>
					) : null}
					<Button disabled={pending} hierarchy="primary" onClick={say("once")}>
						Allow
					</Button>
				</div>
			) : null}
			{failed ? <ErrorLine text="That didn’t go through. Try again." /> : null}
		</div>
	);
}

export function SoulForm({ input, canAnswer, pending, answer, failed }: SoulProps) {
	const lines = changesOf(input.before, input.after);
	return (
		<div className={styles.request}>
			<pre className={styles.changes}>
				{lines.map((line, index) => (
					<span data-change={line.kind} key={`${index}:${line.text}`}>
						{line.text === "" ? " " : line.text}
					</span>
				))}
			</pre>
			{canAnswer ? (
				<div className={styles.answers}>
					<Button disabled={pending} hierarchy="tertiary" onClick={() => void answer({ allow: false })}>
						Keep it as it was
					</Button>
					<Button disabled={pending} hierarchy="primary" onClick={() => void answer({ allow: true })}>
						That’s right
					</Button>
				</div>
			) : null}
			{failed ? <ErrorLine text="That didn’t go through. Try again." /> : null}
		</div>
	);
}
