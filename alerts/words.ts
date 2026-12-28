// An answer as a notification says it: its first lines, without the signs that lay a chat out.

/** As much as a lock screen shows and a push message holds. */
const LONGEST = 480;

export function plain(text: string): string {
	const said = text
		.replace(/```[^\n]*\n([\s\S]*?)(```|$)/g, "$1")
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
		.replace(/^\s*(#{1,6}|>|[-*+])\s+/gm, "")
		.replace(/^\s*(\|?\s*:?-{3,}:?\s*)+\|?\s*$/gm, "")
		.replace(/(\*\*|__|~~|`)(.+?)\1/g, "$2")
		.replace(/(^|\s)([*_])(?=\S)([^*_\n]*[^*_\s])\2(?=\W|$)/gm, "$1$3")
		.replace(/\s*\n\s*/g, "\n")
		.trim();
	if (said.length <= LONGEST) return said;
	const cut = said.slice(0, LONGEST);
	return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), LONGEST - 40)).trimEnd()}…`;
}
