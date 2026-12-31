// The page an iPhone keeps on its Home Screen: the app without a store or a file to install. In Safari it says how to
// put it there; opened from there it takes its person into Pi. An iPhone gives an app there a storage of its own, so
// Safari's sign-in isn't in it: the page is put there with a one-time link in its address, which signs the app in.

import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import { SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { SIGN_IN_PREFIX } from "@earendil-works/pi-roam/v1/server/sign-in";
import { ALERTS_SCOPE, ALERTS_WORKER, PHONE_LAUNCH, PHONE_MANIFEST, PHONE_PAGE } from "./paths.ts";

/** What a one-time link's token is made of. */
const isToken = (text: string) => /^[A-Za-z0-9._~-]{1,200}$/.test(text);
const withToken = (address: string, token: string) => (isToken(token) ? `${address}?t=${token}` : address);

export function phoneManifest(token: string) {
	return {
		name: "Pi",
		short_name: "Pi",
		id: "/",
		start_url: withToken(PHONE_PAGE, token),
		scope: "/",
		display: "standalone",
		background_color: "#1b1b1b",
		theme_color: "#1b1b1b",
		icons: [
			{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
			{ src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
		],
	};
}

export async function phonePage(token: string, nonce: string): Promise<string> {
	const script = await readFile(pluginFile("assets/phone.js"), "utf8");
	const given = JSON.stringify({
		storage: SIGN_IN_STORAGE,
		signIn: SIGN_IN_PREFIX,
		page: PHONE_PAGE,
		launch: PHONE_LAUNCH,
		worker: ALERTS_WORKER,
		scope: ALERTS_SCOPE,
	});
	return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover">
<title>Pi</title>
<link rel="manifest" href="${withToken(PHONE_MANIFEST, token)}">
<link rel="icon" href="/icons/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#fcfcfc">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#1b1b1b">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Pi">
<link rel="stylesheet" href="/fonts/elanor/niphra-sans.css">
<link rel="stylesheet" href="/tokens.css">
<link rel="stylesheet" href="${PHONE_PAGE}.css">
<body>
<main data-at="start">
<svg class="mark" aria-label="Pi" role="img" viewBox="0 0 4 4" shape-rendering="crispEdges">
<path fill="#e48a7a" d="M0 0h3v2H2V1H0z"/><path fill="#4f8eb3" d="M0 1h1v1h1v1H1v1H0z"/><path fill="#eab65d" d="M3 2h1v2H3z"/>
</svg>
<ol class="steps">
<li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3.5M8 7l4-4 4 4M7 10.5H5.5v10h13v-10H17"/></svg>Share</li>
<li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zM12 8v8M8 12h8"/></svg>Add to Home Screen</li>
</ol>
<p class="hint">No Share button? It’s under •••</p>
<form>
<input aria-label="Sign-in link" autocapitalize="off" autocomplete="off" autocorrect="off" enterkeyhint="go" inputmode="url" placeholder="Paste your sign-in link" spellcheck="false">
<p role="status">On another device: your name in Pi, then Sign in another device.</p>
</form>
</main>
<script nonce="${nonce}">const given = ${given};
${script}</script>
`;
}
