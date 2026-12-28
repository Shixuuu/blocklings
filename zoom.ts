// Where a bot's screen lies in the space a phone has for it: whole at first, larger under two fingers, and following
// the mouse when it leaves what shows.

export type Size = { readonly width: number; readonly height: number };
/** The picture's top left corner in its space, and the page's pixels for one of the screen's. */
export type Lies = { readonly x: number; readonly y: number; readonly scale: number };

/** The most of the page's pixels one of the screen's takes: past that there is nothing more to see. */
const LARGEST = 2;

/** The scale at which the whole picture shows. */
export function wholeScale(screen: Size, room: Size): number {
	return Math.min(room.width / screen.width, room.height / screen.height);
}

export function whole(screen: Size, room: Size): Lies {
	return settle({ x: 0, y: 0, scale: wholeScale(screen, room) }, screen, room);
}

/** Within bounds: never smaller than whole, in the middle where there is room to spare, no gap at an edge otherwise. */
export function settle({ x, y, scale }: Lies, screen: Size, room: Size): Lies {
	const least = wholeScale(screen, room);
	const size = Math.min(Math.max(scale, least), Math.max(LARGEST, least));
	const along = (at: number, long: number, space: number) =>
		long <= space ? (space - long) / 2 : Math.min(0, Math.max(space - long, at));
	return {
		x: along(x, screen.width * size, room.width),
		y: along(y, screen.height * size, room.height),
		scale: size,
	};
}

/** Grown `grow` times with the point under `at` staying there. */
export function grown(
	lies: Lies,
	grow: number,
	at: { readonly x: number; readonly y: number },
	screen: Size,
	room: Size,
): Lies {
	const { scale } = settle({ ...lies, scale: lies.scale * grow }, screen, room);
	const real = scale / lies.scale;
	return settle({ x: at.x - (at.x - lies.x) * real, y: at.y - (at.y - lies.y) * real, scale }, screen, room);
}

/** Moved just so far that the screen's point `at` shows, with some of what is around it. */
export function showing(lies: Lies, at: { readonly x: number; readonly y: number }, screen: Size, room: Size): Lies {
	const along = (start: number, point: number, space: number) => {
		const edge = Math.min(56, space / 4);
		const seen = start + point * lies.scale;
		return start + Math.max(0, edge - seen) - Math.max(0, seen - (space - edge));
	};
	return settle(
		{ x: along(lies.x, at.x, room.width), y: along(lies.y, at.y, room.height), scale: lies.scale },
		screen,
		room,
	);
}
