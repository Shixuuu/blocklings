// Runs in the page an iPhone keeps on its Home Screen (`alerts/phone.ts`), after `given`.
{
	const main = document.querySelector("main");
	const status = document.querySelector("[role=status]");
	const form = document.querySelector("form");
	const token = new URLSearchParams(location.search).get("t");
	const kept = () => localStorage.getItem(given.storage);
	const inApp = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
	const isApple = navigator.standalone !== undefined;
	const show = (at) => {
		main.dataset.at = at;
	};
	const enter = () => location.replace("/");

	/** Signs this app in with a one-time link's token; whether it did. */
	const redeem = async (path, secret) => {
		// Its own address keeps no secret.
		if (location.hash) history.replaceState(null, "", location.pathname + location.search);
		const answer = await fetch(path, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ token: secret }),
		});
		const said = await answer.json().catch(() => undefined);
		if (!answer.ok || typeof said?.token !== "string") return false;
		localStorage.setItem(given.storage, said.token);
		return true;
	};

	const inTheApp = async () => {
		if (kept()) return enter();
		show("going");
		if (token && (await redeem(`${given.signIn}link/`, token).catch(() => false))) return enter();
		show("ask");
	};

	/** A link lasts ten minutes, and the page says so by its address: a new one takes its place in time. */
	const FRESH = 8 * 60_000;
	const inSafari = async () => {
		// Scanned from the computer's screen: the code signs Safari in, which then makes the app's own link.
		const scanned = location.hash.slice(1);
		if (scanned && !kept()) await redeem(`${given.signIn}link/`, scanned);
		if (!isApple || !kept()) return enter();
		const renew = async () => {
			const headers = { authorization: `Bearer ${kept()}` };
			const answer = await fetch(`${given.page}/link`, { method: "POST", headers });
			if (!answer.ok) return enter();
			location.replace(`${given.page}?t=${(await answer.json()).token}`);
		};
		if (!token) return renew();
		// An iPhone shows a picture while an app starts if the page has one for exactly its screen.
		const { width, height } = screen;
		for (const look of ["light", "dark"]) {
			const link = document.createElement("link");
			link.rel = "apple-touch-startup-image";
			link.media = `(prefers-color-scheme: ${look})`;
			link.href = `${given.launch}${width * devicePixelRatio}x${height * devicePixelRatio}-${look}.png`;
			document.head.append(link);
		}
		show("guide");
		const until = Date.now() + FRESH;
		const look = () => document.visibilityState === "visible" && Date.now() > until && void renew().catch(() => {});
		document.addEventListener("visibilitychange", look);
		setInterval(look, 15_000);
	};

	form.addEventListener("submit", (event) => event.preventDefault());
	const field = form.querySelector("input");
	field.addEventListener("input", async () => {
		const typed = field.value.trim();
		if (typed === "") return;
		delete form.dataset.wrong;
		const link = URL.canParse(typed) ? new URL(typed) : undefined;
		const secret = link?.hash.slice(1);
		if (secret && link.origin === location.origin && link.pathname.startsWith(given.signIn)) {
			show("going");
			if (await redeem(link.pathname, secret).catch(() => false)) return enter();
			show("ask");
			status.textContent = "That link was used or is too old. Make a new one.";
		} else status.textContent = "That’s no sign-in link of this Pi.";
		field.value = "";
		form.dataset.wrong = "";
	});

	void (inApp ? inTheApp() : inSafari().catch(enter));
}
