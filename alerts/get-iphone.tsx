// The iPhone app, from a computer's screen: one code for the phone's camera, which signs its browser in and shows how
// Pi gets onto the Home Screen. On the iPhone itself it goes there straight.

import { Button, ButtonLink } from "@earendil-works/elanor-react";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { ErrorLine, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { QrCode } from "@earendil-works/pi-roam/v1/web/things";
import { useState } from "react";
import { supportHere } from "./device.ts";
import { PHONE_PAGE } from "./paths.ts";

const NO_READ = [] as const;

export function GetIphoneApp({ label, origin }: { readonly label: string; readonly origin: string }) {
	const hold = useHeld(MySignIns, {}, NO_READ);
	const signIns = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(signIns);
	const [address, setAddress] = useState<string>();
	const isPhone = supportHere() === "home";
	// At another address of Pi's, such as Radius's, the phone needs a link to go on signed in at its own.
	if (isPhone && origin === location.origin)
		return (
			<ButtonLink data-iphone-app="" hierarchy="secondary" href={PHONE_PAGE}>
				{label}
			</ButtonLink>
		);
	const show = async () => {
		if (signIns === undefined) return;
		const made = await action.run((ctx) => signIns.plain.linkDevice({ origin: location.origin }, ctx));
		if (made.kind !== "done") return;
		const link = new URL(made.value.url);
		const page = `${link.origin}${PHONE_PAGE}${link.hash}`;
		if (isPhone) location.assign(page);
		else setAddress(page);
	};
	return (
		<>
			{address === undefined ? (
				<Button data-iphone-app="" hierarchy="secondary" onClick={() => void show()} pending={action.pending}>
					{label}
				</Button>
			) : (
				<QrCode label="Scan it with the iPhone’s camera" text={address} />
			)}
			<ErrorLine text={action.error} />
		</>
	);
}
