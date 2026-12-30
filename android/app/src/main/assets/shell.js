// Runs in Pi's page before anything of its own: gives it the channel Pi Roam's host bridge looks for, takes what a
// browser would do with its own windows (saving a file), and takes away what gives a web page away under a finger.
(() => {
	if (window.top !== window || window.webkit?.messageHandlers?.piHost) return;
	const say = (message) => window.piPocket?.postMessage(JSON.stringify(message));
	const bridge = Object.freeze({ postMessage: (message) => say({ bridge: message }) });
	window.webkit = Object.freeze({ messageHandlers: Object.freeze({ piHost: bridge }) });

	// Notifications come to the app, which a page in it can't have do so itself.
	window.piAlerts = Object.freeze({
		on: (key) =>
			new Promise((resolve) => {
				addEventListener("pi-alerts", ({ detail }) => resolve(detail), { once: true });
				say({ alerts: { on: key } });
			}),
		off: async () => say({ alerts: { off: true } }),
		shows: (at) => say({ alerts: { shows: at } }),
	});

	// The app's widgets: the key they ask Pi with, and putting one on the Home Screen.
	window.piWidgets = Object.freeze({
		key: () =>
			new Promise((resolve) => {
				addEventListener("pi-widgets", ({ detail }) => resolve(detail), { once: true });
				say({ widgets: { ask: true } });
			}),
		keep: (key) => say({ widgets: { keep: key } }),
		pin: ({ kind, space }) => say({ widgets: { pin: { kind, space: space ?? "" } } }),
	});

	// What the phone sends of itself: the page starts it and shows how it stands. What is sent never comes through here.
	let asks = 0;
	window.piPhone = Object.freeze({
		ask: (what, given) =>
			new Promise((resolve) => {
				const id = ++asks;
				const hear = ({ detail }) => {
					if (detail.id !== id) return;
					removeEventListener("pi-phone", hear);
					resolve(detail.said);
				};
				addEventListener("pi-phone", hear);
				say({ phone: { id, what, given } });
			}),
	});

	// Where the phone is folded, for whoever on the page comes to ask later than it was told.
	addEventListener("pi-fold", ({ detail }) => {
		window.piFold = detail;
	});

	const sheet = new CSSStyleSheet();
	sheet.replaceSync(`
		* { -webkit-tap-highlight-color: transparent; }
		html { overscroll-behavior: none; }
		button, label, summary, nav, [role="button"], [role="tab"], [role="switch"], [role="checkbox"],
		[role^="menuitem"], [role="option"] {
			-webkit-user-select: none;
			user-select: none;
			touch-action: manipulation;
		}
		a, img { -webkit-user-drag: none; }
	`);
	document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

	// A tick under the finger where a real switch would click.
	const TICKS =
		'[role="switch"], [role="checkbox"], [role="radio"], [role="tab"], [role="menuitemradio"], [role="menuitemcheckbox"]';
	addEventListener(
		"click",
		(event) => event.isTrusted && event.target.closest?.(TICKS) && say({ feel: "tick" }),
		true,
	);
	addEventListener("contextmenu", (event) => {
		// A menu of the page's own opens; text keeps the phone's selection.
		if (event.defaultPrevented) say({ feel: "hold" });
	});

	const CHUNK = 768 * 1024;
	const base64 = (bytes) =>
		new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(",") + 1));
			reader.onerror = () => reject(reader.error);
			reader.readAsDataURL(bytes);
		});
	// Pi's page may not read back an address it made for a file, so what each stands for is kept while it lasts.
	const made = new Map();
	const { createObjectURL, revokeObjectURL } = URL;
	URL.createObjectURL = (what) => {
		const url = createObjectURL.call(URL, what);
		if (what instanceof Blob) made.set(url, what);
		return url;
	};
	URL.revokeObjectURL = (url) => {
		made.delete(url);
		revokeObjectURL.call(URL, url);
	};
	const written = (url) => {
		const [, type, coded, data] = /^data:([^;,]*)[^,]*?(;base64)?,(.*)$/s.exec(url);
		const text = decodeURIComponent(data);
		return new Blob([coded ? Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0)) : text], { type });
	};
	let saves = 0;
	const save = async (link) => {
		const { href, download: name } = link;
		if (!/^(blob|data):/.test(href)) return say({ fetch: { url: href, name } });
		const id = ++saves;
		try {
			const bytes = href.startsWith("data:") ? written(href) : made.get(href);
			for (let at = 0; at === 0 || at < bytes.size; at += CHUNK) {
				const data = await base64(bytes.slice(at, at + CHUNK));
				say({ save: { id, name, type: bytes.type, data, last: at + CHUNK >= bytes.size } });
			}
		} catch {
			say({ save: { id, name, type: "", data: "", last: true, failed: true } });
		}
	};
	addEventListener("click", (event) => {
		const link = event.target.closest?.("a[download][href]");
		if (!link || event.defaultPrevented) return;
		event.preventDefault();
		void save(link);
	});
	const click = HTMLAnchorElement.prototype.click;
	HTMLAnchorElement.prototype.click = function () {
		// A link made only to be pressed is in no document, where no listener hears it.
		if (this.hasAttribute("download") && !this.isConnected) void save(this);
		else click.call(this);
	};
})();
