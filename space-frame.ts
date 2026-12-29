// A space's page as its frame gets it: the bot's HTML under a small style kit and a bridge (`space`), sandboxed with an
// origin of its own, so it reaches nothing of this Pi's. The same page is what the phone's widget draws, told its size.

import type { SpaceBody } from "./model.ts";
import { blocklingsPlugin } from "./plugin.ts";

export const SPACE_FRAME = `/x/${blocklingsPlugin.name}/space`;
/** The `channel` of every message between a page and the view that frames it. */
export const SPACE_CHANNEL = "shixu.blocklings.space";

type Shown = {
	readonly theme: "light" | "dark";
	/** Drawn as a picture on a phone's Home Screen, this large in CSS pixels. */
	readonly widget?: { readonly width: number; readonly height: number };
};

/** Pi's own colours and type, and a few parts most pages need. A page may use all of it or none. */
export const KIT = `
:root{color-scheme:light;--bg:#fcfcfc;--card:#f3f2f0;--text:#1b1b1b;--muted:#6b6966;--line:#e2e0dc;--accent:#2f7096;--good:#2e7d4f;--warn:#a86a10;--bad:#b8452f}
:root[data-theme=dark]{color-scheme:dark;--bg:#1b1b1b;--card:#262625;--text:#f4f3f1;--muted:#a5a29d;--line:#3a3937;--accent:#7db4d4;--good:#7cc79a;--warn:#eab65d;--bad:#ee8f7b}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;padding:20px;background:var(--bg);color:var(--text);font:16px/1.45 system-ui,sans-serif;overflow-wrap:break-word}
h1,h2,h3,p{margin:0}h1{font-size:24px;line-height:1.2}h2{font-size:16px}h3{font-size:14px}
a{color:var(--accent)}
button{min-height:44px;padding:0 16px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:inherit;font:inherit;cursor:pointer}
input[type=checkbox]{inline-size:20px;block-size:20px;accent-color:var(--accent)}
.stack{display:flex;flex-direction:column;gap:12px}
.row{display:flex;align-items:center;gap:12px}.row>.end{margin-inline-start:auto}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px}
.card{padding:16px;border-radius:14px;background:var(--card)}
.big{font-size:30px;font-weight:650;line-height:1.1;font-variant-numeric:tabular-nums}
.small{font-size:13px}.muted{color:var(--muted)}.good{color:var(--good)}.warn{color:var(--warn)}.bad{color:var(--bad)}
.bar{block-size:8px;border-radius:4px;background:var(--line);overflow:hidden}.bar>i{display:block;block-size:100%;border-radius:4px;background:var(--accent)}
.list{display:flex;flex-direction:column}.list>*{padding-block:10px;border-block-start:1px solid var(--line)}.list>:first-child{border-block-start:0}
.only-widget{display:none!important}
:root[data-widget] body{padding:4px 14px 12px;font-size:14px;overflow:hidden}
:root[data-widget] h1{font-size:18px}
:root[data-widget] .card{padding:12px}:root[data-widget] .big{font-size:24px}
:root[data-widget] .stack,:root[data-widget] .grid,:root[data-widget] .row{gap:8px}
:root[data-widget] .list>*{padding-block:6px}
:root[data-widget] .not-widget{display:none!important}
:root[data-widget] .only-widget{display:revert!important}
`.replaceAll("\n", "");

/** `space` in the page: the data and what the person's presses kept, now and at each change, and what a page may ask. */
const bridge = (given: string) => `(()=>{
const channel=${JSON.stringify(SPACE_CHANNEL)};
const now=${given};
const root=document.documentElement;
const dress=()=>{root.dataset.theme=now.theme;if(now.widget)root.dataset.widget=now.widget.width<250?"small":now.widget.height<200?"wide":"large"};
dress();
const post=(message)=>{if(parent!==window)parent.postMessage({channel,...message},"*")};
const watchers=new Set();
const tell=(watcher)=>{try{watcher(now.data,now.saved)}catch(error){failed(error)}};
const failed=(error)=>post({kind:"trouble",text:String((error&&error.stack)||error).slice(0,1000)});
addEventListener("error",(event)=>failed(event.error||event.message));
addEventListener("unhandledrejection",(event)=>failed(event.reason));
addEventListener("message",(event)=>{
	if(event.source!==parent||parent===window||!event.data||event.data.channel!==channel)return;
	const {theme,data,saved}=event.data;
	if(theme)now.theme=theme;
	dress();
	if(data===undefined)return;
	now.data=data;now.saved=saved;
	for(const watcher of watchers)tell(watcher);
});
Object.defineProperty(window,"space",{value:Object.freeze({
	get data(){return now.data},
	get saved(){return now.saved},
	widget:now.widget||null,
	watch(watcher){watchers.add(watcher);tell(watcher);return()=>watchers.delete(watcher)},
	save(change){
		now.saved={...now.saved,...change};
		for(const key of Object.keys(change))if(change[key]===null)delete now.saved[key];
		post({kind:"save",change:JSON.stringify(change)});
		for(const watcher of watchers)tell(watcher);
	},
	refresh(){post({kind:"refresh"})},
})});
post({kind:"ready"});
})();`;

/** JSON as it may stand in a script of a page: nothing in it ends the script. */
export const inScript = (value: string) =>
	value.replaceAll("<", "\\u003c").replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");

export function framed({ html, data, saved }: Pick<SpaceBody, "html" | "data" | "saved">, shown: Shown): string {
	const rest = JSON.stringify(shown).slice(1);
	const given = inScript(`{"data":${data},"saved":${saved},${rest}`);
	const head =
		'<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank">' +
		`<style>${KIT}</style><script>${bridge(given)}</script>`;
	return headed(head, html);
}

/** `html` with `head` before all of its own but its doctype, which has to stay first. */
export function headed(head: string, html: string): string {
	const doctype = /^(?:\s|<!--[\s\S]*?-->)*<!doctype\s+html\b[^>]*>/i.exec(html)?.[0] ?? "";
	return `<!doctype html>${head}${html.slice(doctype.length)}`;
}

/** What a page may do: load from the web over https, open links by a press; no sign-in, storage or page of this Pi's. */
const CSP = [
	"default-src 'none'",
	"script-src 'unsafe-inline' 'unsafe-eval' https:",
	"style-src 'unsafe-inline' https:",
	"img-src data: blob: https:",
	"font-src data: https:",
	"media-src data: blob: https:",
	"connect-src https:",
	"base-uri 'none'",
	"form-action 'none'",
	"sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox",
].join("; ");

/** `framer`: a page around Pi's own that frames it too; `null`: none may, the page stands alone (a widget). */
export function frameHeaders(framer: string | null | undefined): Readonly<Record<string, string>> {
	const ancestors = framer === null ? "'none'" : framer === undefined ? "'self'" : `'self' ${framer}`;
	return {
		"Content-Security-Policy": `${CSP}; frame-ancestors ${ancestors}`,
		"Cache-Control": "no-store",
		...(framer === undefined ? { "X-Frame-Options": "SAMEORIGIN" } : {}),
	};
}
