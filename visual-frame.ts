// A page a bot shows in its chat, as its frame gets it: under the style kit of spaces, with a bridge that tells the card
// how high it is and what went wrong in it. Sandboxed like a space's page.

import { blocklingsPlugin } from "./plugin.ts";
import { headed, KIT } from "./space-frame.ts";

/** The tool whose calls the chat draws. */
export const SHOW = "show_in_chat";
export const VISUAL_PATH = `/x/${blocklingsPlugin.name}/visual`;
/** The `channel` of every message between a page and the card that frames it. */
export const VISUAL_CHANNEL = "shixu.blocklings.visual";

// In the chat a finger that goes up or down, and a wheel, scroll the chat; full screen, a drawing has them all.
const LOOK = ":root[data-inline] canvas{touch-action:pan-y!important}";

type Theme = "light" | "dark";

const bridge = (theme: Theme) => `(()=>{
const channel=${JSON.stringify(VISUAL_CHANNEL)};
const root=document.documentElement;
root.dataset.theme=${JSON.stringify(theme)};
if(parent!==window)root.dataset.inline="";
const post=(message)=>{if(parent!==window)parent.postMessage({channel,...message},"*")};
const failed=(error)=>post({kind:"trouble",text:String((error&&(error.stack||error.message))||error).slice(0,1000)});
addEventListener("error",(event)=>{
	const from=event.target;
	if(from&&from!==window&&from.tagName)failed("Didn't load: "+(from.src||from.href||from.tagName));
	else failed(event.error||event.message);
},true);
addEventListener("unhandledrejection",(event)=>failed(event.reason));
addEventListener("message",(event)=>{
	if(event.source!==parent||parent===window||!event.data||event.data.channel!==channel)return;
	const {theme,full}=event.data;
	if(theme)root.dataset.theme=theme;
	if(full)delete root.dataset.inline;else root.dataset.inline="";
});
addEventListener("wheel",(event)=>{if("inline" in root.dataset&&!event.ctrlKey)event.stopImmediatePropagation()},{capture:true,passive:true});
const measure=()=>{
	if(!document.body)return;
	const style=getComputedStyle(document.body);
	post({kind:"height",height:Math.ceil(document.body.getBoundingClientRect().height+parseFloat(style.marginTop)+parseFloat(style.marginBottom))});
};
addEventListener("DOMContentLoaded",()=>{new ResizeObserver(measure).observe(document.body);measure();post({kind:"ready"})});
})();`;

/** A page of a bot's, as its frame gets it. */
export function visualPage(html: string, theme: Theme): string {
	const head =
		'<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank">' +
		`<style>${KIT}${LOOK}</style><script>${bridge(theme)}</script>`;
	return headed(head, html);
}
