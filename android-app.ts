// The Android app, handed out by the plugin itself: a phone that opens this Pi gets the app that fits it, from here and
// nowhere else. `android/` holds its source, `scripts/build-android.sh` makes the file.

import { open, stat } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Http, type HttpResponse } from "@earendil-works/pi-roam/v1/server";
import { blocklingsPlugin } from "./plugin.ts";
import { ANDROID_APP } from "./tailscale/paths.ts";

export function serveAndroidApp(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, blocklingsPlugin.id("android-app"), (self) => {
		self.contribute(Http, {
			routes: {
				[`GET ${ANDROID_APP}`]: {
					// A download carries no sign-in, and the app holds nothing of this Pi's.
					public: true,
					handler: async (): Promise<HttpResponse> => {
						const path = pluginFile("assets/pi.apk");
						return {
							kind: "bytes",
							mime: "application/vnd.android.package-archive",
							size: (await stat(path)).size,
							ranges: true,
							download: "Pi.apk",
							read: async (offset, length) => {
								await using file = await open(path);
								const { buffer, bytesRead } = await file.read(new Uint8Array(length), 0, length, offset);
								return buffer.subarray(0, bytesRead);
							},
						};
					},
				},
			},
		});
	});
}
