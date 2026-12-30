// A chat's last words as a row of the list shows them: one short line, without the marks of Markdown. Plain data in and
// out.

export const PREVIEW_MAX = 120;

export function previewOf(text: string): string {
	// An answer of marks alone says there is nothing to say.
	if (!text.includes("```") && /^[\s\-–—_.*`"']*$/.test(text)) return "";
	const line = text
		.replace(/```[\s\S]*?(```|$)/g, " ")
		.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/^[ \t]*\|?[ \t:|-]*-{3,}[ \t:|-]*$/gm, " ")
		.replace(/^[ \t]*(#{1,6}|>|[-*+]|\d+\.)[ \t]+/gm, "")
		.replace(/\*\*|~~|`/g, "")
		.replace(/(^|\s)\*(\S[^*\n]*?)\*/g, "$1$2")
		.replace(/\|/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	if (line === "") return text.includes("```") ? "Code" : "";
	const signs = Array.from(line);
	return signs.length <= PREVIEW_MAX
		? line
		: `${signs
				.slice(0, PREVIEW_MAX - 1)
				.join("")
				.trimEnd()}…`;
}
