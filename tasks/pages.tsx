// Tasks and Goals as a page of their own: the board with all that is on it, and its way to the Home Screen.

import { Button } from "@earendil-works/elanor-react";
import { AddIcon } from "@earendil-works/pi-roam/v1/web";
import { Page } from "../page-parts.tsx";
import { canPin, pinWidget } from "../widgets/phone.ts";
import { Board, type Tab } from "./board.tsx";
import { BOARD_WIDGETS } from "./contract.ts";

const WORDS = {
	tasks: { title: "Tasks", line: "What your bots are on, with the last thing each did." },
	goals: { title: "Goals", line: "What you are after for longer. Swipe one right when you got further." },
} as const;

export function BoardScreen({ tab }: { readonly tab: Tab }) {
	return (
		<Page
			{...WORDS[tab]}
			end={
				canPin() ? (
					<Button
						hierarchy="secondary"
						iconStart={<AddIcon />}
						onClick={() => pinWidget({ kind: "space", space: BOARD_WIDGETS[tab] })}
					>
						Add widget
					</Button>
				) : undefined
			}
			wide
		>
			<Board tab={tab} whole />
		</Page>
	);
}
