// What a bot showed, drawn in the chat where it showed it: a picture, a player, or a live page, with the whole screen a
// press away. The page is another program: its messages are taken from its own frame alone, and each is checked.

import { ButtonLink, IconButton, ImageViewer, type ImageViewerItem } from "@earendil-works/elanor-react";
import {
	CloseIcon,
	DownloadIcon,
	ErrorLine,
	OpenInFullIcon,
	useAction,
	useHeld,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import type { CardCall, ItemCall, ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type CSSProperties,
	type ReactNode,
	useCallback,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { VisualView } from "./contract.ts";
import { messages } from "./messages.ts";
import type { Visual, VisualTold } from "./model.ts";
import { useTheme } from "./space-view.tsx";
import styles from "./visual.module.css";
import { VISUAL_CHANNEL } from "./visual-frame.ts";

/** What a call says it shows. */
const titleOf = ({ args }: CardCall): string =>
	args.kind === "object" && typeof args.value.title === "string" ? args.value.title : "something";

/** The id of what a call showed: its subject's, a settled script's call; else its answer's. */
function shownBy(call: ItemCall): string | undefined {
	const kept = call.subject?.visual;
	if (typeof kept === "string") return kept;
	try {
		// The call's own answer as text: data, checked.
		const answer: unknown = JSON.parse(call.output ?? "");
		if (typeof answer === "object" && answer !== null && "id" in answer && typeof answer.id === "string")
			return answer.id;
	} catch {
		// It has none yet, or failed.
	}
	return undefined;
}

export const SHOW_CARD: ToolCard = {
	describe: (call) => ({ kind: "tool", verb: messages.message("showed", titleOf(call)), object: titleOf(call) }),
	running: (call) => ({ kind: "tool", verb: messages.message("showing", titleOf(call)), object: titleOf(call) }),
	summary: (count, place) => ({ message: messages.message("showedSome", count, place), count }),
	hasResult: (call) => call.status === "done" && shownBy(call) !== undefined,
	result: ({ call }) => {
		const id = shownBy(call);
		return id === undefined ? null : <Shown id={id} key={id} />;
	},
};

const READ = ["visual"] as const;

type Told = (told: VisualTold) => void;

function Shown({ id }: { readonly id: string }) {
	const hold = useHeld(VisualView, { visual: id }, READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const visual = held?.data.visual;
	const { overlap } = useAction(held);
	const [path, setPath] = useState<string>();
	const [failed, setFailed] = useState<string>();
	const box = useRef<HTMLElement>(null);
	const near = useNear(box);
	const there = visual !== undefined && visual !== null;
	useEffect(() => {
		if (held === undefined || !there || !near || path !== undefined) return;
		let gone = false;
		void overlap((ctx) => held.plain.open({}, ctx)).then((opened) => {
			if (gone) return;
			setFailed(opened.kind === "failed" ? opened.error : undefined);
			if (opened.kind === "done") setPath(opened.value.path);
		});
		return () => {
			gone = true;
		};
	}, [held, there, near, path, overlap]);
	const tell = useCallback<Told>(
		(told) => {
			if (held !== undefined) void overlap((ctx) => held.plain.tell(told, ctx));
		},
		[held, overlap],
	);
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (visual === null) return <p className={styles.gone}>This was shown by a bot that is gone.</p>;
	const props = visual === undefined || path === undefined ? undefined : { visual, path, tell, near };
	return (
		<figure className={styles.visual} data-visual={visual?.kind ?? ""} ref={box}>
			{props === undefined ? (
				<div className={styles.waits} style={sizeOf(visual)} />
			) : visual?.kind === "image" ? (
				<Picture {...props} />
			) : visual?.kind === "video" ? (
				<Video {...props} />
			) : visual?.kind === "sound" ? (
				<Caption {...props}>
					{/* biome-ignore lint/a11y/useMediaCaption: a file a bot made has no captions to give. */}
					<audio
						aria-label={visual.title}
						controls
						onLoadedMetadata={() => tell({})}
						preload="metadata"
						src={path}
					/>
				</Caption>
			) : (
				<Live {...props} />
			)}
			<ErrorLine text={failed} />
		</figure>
	);
}

type DrawnProps = {
	readonly visual: Visual;
	readonly path: string;
	readonly tell: Told;
	/** Whether it is on the screen, or soon. */
	readonly near: boolean;
};

/** The room something takes before it is there, so that the chat stands still as it comes. */
function sizeOf(visual: Visual | null | undefined): CSSProperties {
	if (visual === null || visual === undefined) return { blockSize: 200 };
	const { kind, width, height } = visual;
	if (kind === "page") return { blockSize: heightOf(visual) };
	if (kind === "sound") return { blockSize: 54 };
	return width > 0 && height > 0
		? { aspectRatio: `${width} / ${height}`, inlineSize: `min(100%, ${width}px)` }
		: { blockSize: 240 };
}
const heightOf = ({ asked, height }: Visual) => asked || height || 200;

function Caption({
	visual,
	path,
	children,
	end,
}: DrawnProps & { readonly children: ReactNode; readonly end?: ReactNode }) {
	return (
		<>
			{children}
			<figcaption className={styles.caption}>
				<span>{visual.title}</span>
				{end}
				{visual.kind === "page" ? null : <Save path={path} visual={visual} />}
			</figcaption>
		</>
	);
}

const Save = ({ visual, path }: Pick<DrawnProps, "visual" | "path">) => (
	<ButtonLink
		aria-label={`Save ${visual.name}`}
		density="compact"
		download={visual.name}
		hierarchy="tertiary"
		href={`${path}/file?save`}
	>
		<DownloadIcon />
	</ButtonLink>
);

type PictureItem = ImageViewerItem & { readonly filename?: string };

function Picture(props: DrawnProps) {
	const { visual, path, tell } = props;
	const [handle] = useState(() => ImageViewer.createHandle<PictureItem>());
	const sheet = useSheet();
	const { width, height, title } = visual;
	const known = width > 0 && height > 0;
	const pictures = [{ src: path, alt: title, ...(known ? { width, height } : {}) } as PictureItem];
	return (
		<Caption {...props}>
			<ImageViewer.Trigger className={styles.picture} handle={handle} index={0} pictures={pictures}>
				<img
					alt={title}
					height={known ? height : undefined}
					onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => {
						// A drawing may have no size of its own.
						if (!known || !visual.seen) tell({ width: naturalWidth, height: naturalHeight });
					}}
					src={path}
					width={known ? width : undefined}
				/>
			</ImageViewer.Trigger>
			<ImageViewer.Root
				handle={handle}
				onOpenChange={(open) => (open ? sheet.open("picture") : sheet.close())}
				open={sheet.isOpen("picture")}
			>
				<ImageViewer.Popup zoom={{}}>
					<ImageViewer.Picture />
					<ImageViewer.Close />
				</ImageViewer.Popup>
			</ImageViewer.Root>
		</Caption>
	);
}

function Video(props: DrawnProps) {
	const { visual, path, tell } = props;
	const [trouble, setTrouble] = useState("");
	return (
		<Caption {...props}>
			{/* biome-ignore lint/a11y/useMediaCaption: a file a bot made has no captions to give. */}
			<video
				aria-label={visual.title}
				className={styles.video}
				controls
				onError={() => {
					setTrouble("This device can’t play this video. Save it, or ask for it as MP4.");
					tell({ trouble: "The video didn't play on the person's device: its format or codec." });
				}}
				onLoadedMetadata={({ currentTarget: { videoWidth, videoHeight } }) => {
					if (!visual.seen || visual.width !== videoWidth)
						tell({ width: videoWidth, height: videoHeight, trouble: "" });
				}}
				playsInline
				preload="metadata"
				// A phone draws no first picture unless it is sent to one.
				src={`${path}#t=0.01`}
				style={sizeOf(visual)}
			/>
			<ErrorLine text={trouble === "" ? undefined : trouble} />
		</Caption>
	);
}

/** A page, running while it is near the screen. */
function Live(props: DrawnProps) {
	const { visual, path, tell, near } = props;
	const theme = useTheme();
	const sheet = useSheet();
	const full = sheet.isOpen("full");
	const frame = useRef<HTMLIFrameElement>(null);
	const panel = useRef<HTMLDivElement>(null);
	const [height, setHeight] = useState(() => heightOf(visual));
	const [trouble, setTrouble] = useState("");
	// The colours it starts in; a change is told to it, and loads nothing again.
	const [first] = useState(theme);
	useLayoutEffect(() => {
		// Above all of the page, and still the same frame: it goes on where it was.
		if (full) panel.current?.showPopover?.();
	}, [full]);
	const say = useEffectEvent(() =>
		// Sandboxed, it has no origin to name; the frame holds this page and nothing else.
		frame.current?.contentWindow?.postMessage({ channel: VISUAL_CHANNEL, theme, full }, "*"),
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: what `say` tells changed.
	useEffect(() => say(), [theme, full]);
	const heard = useEffectEvent((event: MessageEvent) => {
		if (event.source === null || event.source !== frame.current?.contentWindow) return;
		const said = event.data as Readonly<Record<string, unknown>> | null;
		if (typeof said !== "object" || said?.channel !== VISUAL_CHANNEL) return;
		if (said.kind === "ready") {
			say();
			tell({ trouble: "" });
		}
		if (said.kind === "trouble" && typeof said.text === "string" && trouble === "") {
			setTrouble(said.text.slice(0, 1000));
			tell({ trouble: said.text.slice(0, 1000) });
		}
		// Full screen, it is as high as the screen.
		if (visual.asked > 0 || full) return;
		if (said.kind !== "height" || typeof said.height !== "number" || !Number.isFinite(said.height)) return;
		const now = Math.min(Math.max(Math.round(said.height), 60), 4000);
		if (now === height) return;
		setHeight(now);
		tell({ height: now });
	});
	useEffect(() => {
		window.addEventListener("message", heard);
		return () => window.removeEventListener("message", heard);
	}, []);
	return (
		<div
			className={styles.live}
			data-full={full ? "" : undefined}
			popover={full ? "manual" : undefined}
			ref={panel}
			style={{ "--height": `${height}px` } as CSSProperties}
		>
			<div className={styles.frame}>
				{near || full ? (
					<iframe
						allow="fullscreen 'none'"
						ref={frame}
						referrerPolicy="no-referrer"
						// Its answer says so too (`frameHeaders`).
						sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
						src={`${path}?theme=${first}`}
						title={visual.title}
					/>
				) : null}
			</div>
			<div className={styles.foot}>
				<Caption
					{...props}
					end={
						<IconButton
							aria-label={full ? "Back to the chat" : "Full screen"}
							density="compact"
							hierarchy="tertiary"
							onClick={() => (full ? sheet.close() : sheet.open("full"))}
						>
							{full ? <CloseIcon /> : <OpenInFullIcon />}
						</IconButton>
					}
				>
					{null}
				</Caption>
			</div>
			{trouble === "" ? null : (
				<details className={styles.trouble}>
					<summary>Something in it went wrong</summary>
					<pre>{trouble}</pre>
				</details>
			)}
		</div>
	);
}

/** Whether `target` is on the screen or within a screen of it. */
function useNear(target: React.RefObject<HTMLElement | null>): boolean {
	const [near, setNear] = useState(false);
	useEffect(() => {
		const element = target.current;
		if (element === null) return;
		const watcher = new IntersectionObserver((seen) => setNear(seen.at(-1)?.isIntersecting ?? false), {
			rootMargin: "100% 0px",
		});
		watcher.observe(element);
		return () => watcher.disconnect();
	}, [target]);
	return near;
}
