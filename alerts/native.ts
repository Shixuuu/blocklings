// What gives a web page away under a finger, taken away from Pi on an iPhone's Home Screen, as the Android app's own
// shell does there.

const FEEL = `
	:root { -webkit-tap-highlight-color: transparent; -webkit-text-size-adjust: 100%; }
	html, body { overscroll-behavior: none; }
	button, label, summary, nav, a, [role="button"], [role="tab"], [role="switch"], [role="checkbox"],
	[role^="menuitem"], [role="option"] {
		-webkit-user-select: none;
		user-select: none;
		-webkit-touch-callout: none;
		touch-action: manipulation;
	}
	/* Smaller text than this makes an iPhone zoom in on a field that is tapped. */
	@media (pointer: coarse) {
		input, textarea, select, [contenteditable="true"] { font-size: max(16px, 1em); }
	}
`;

export function feelNative(): () => void {
	const sheet = new CSSStyleSheet();
	sheet.replaceSync(FEEL);
	document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
	// Two fingers never scale an app.
	const still = (event: Event) => event.preventDefault();
	document.addEventListener("gesturestart", still);
	return () => {
		document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet);
		document.removeEventListener("gesturestart", still);
	};
}
