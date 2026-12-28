// The one time Pi brings notifications up itself: beside the bots, on a device that could take them and doesn't yet. In
// an iPhone's browser it offers the app instead, which is what takes them there.

import { Button, ButtonLink } from "@earendil-works/elanor-react";
import { useState } from "react";
import { type AlertsHeld, useAlerts, useHere } from "./here.ts";
import styles from "./offer.module.css";
import { PHONE_PAGE } from "./paths.ts";

const PASSED = "shixu.blocklings.alerts-offer";

export function AlertsOffer() {
	const alerts = useAlerts();
	const [passed, setPassed] = useState(() => localStorage.getItem(PASSED) !== null);
	if (alerts === undefined || passed) return null;
	const pass = () => {
		localStorage.setItem(PASSED, "1");
		setPassed(true);
	};
	return <Offer alerts={alerts} onPass={pass} />;
}

function Offer({ alerts, onPass }: { readonly alerts: AlertsHeld; readonly onPass: () => void }) {
	const { support, on, refused, pending, error, turn } = useHere(alerts);
	if (on || refused || (support !== "app" && support !== "browser" && support !== "home")) return null;
	return (
		<div className={styles.offer} data-alerts-offer={support}>
			<p>{error ?? (support === "home" ? "Pi is an app on your iPhone, too." : "Know when a bot writes to you.")}</p>
			<Button hierarchy="tertiary" onClick={onPass}>
				Not now
			</Button>
			{support === "home" ? (
				<ButtonLink hierarchy="primary" href={PHONE_PAGE}>
					Get it
				</ButtonLink>
			) : (
				<Button hierarchy="primary" onClick={() => turn(true)} pending={pending}>
					Turn on
				</Button>
			)}
		</div>
	);
}
