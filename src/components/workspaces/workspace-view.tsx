import type { Chat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { LayoutGroup, motion, type Transition } from "motion/react";
import {
	Fragment,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { ChatScreen } from "@/components/chat/chat-screen";
import type { WorkspacePaneControls } from "@/components/chat/use-pane-controls";
import { InHeader } from "@/components/header-slot";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "@/components/ui/resizable";
import { useIsMobile } from "@/hooks/use-mobile";
import { currentViewer } from "@/lib/account";
import { readChatModelChoice } from "@/lib/chat/chat-model-choice";
import { readChatPrefs } from "@/lib/chat/chat-prefs";
import { peekOpenChat, retainChat } from "@/lib/chat/open-chats";
import { logError } from "@/lib/log";
import { usePrefersReducedMotion } from "@/lib/reduced-motion";
import { chatStore } from "@/lib/storage/app-store";
import type { WorkspacePane } from "@/lib/storage/workspace";
import { copySettingsToPanes } from "@/lib/workspaces/copy-settings";
import { focusPane } from "@/lib/workspaces/focused-pane";
import {
	canAddPane,
	layoutOf,
	movePane,
	removePane,
	resizePanes,
	setPaneSynced,
	withHiddenPanes,
} from "@/lib/workspaces/pane-layout";
import { createPaneSync, usePaneSyncState } from "@/lib/workspaces/pane-sync";
import type { LayoutPane } from "@/lib/workspaces/saved-layouts";
import { useSyncScroll } from "@/lib/workspaces/sync-scroll";
import {
	addNewPane,
	type OpenWorkspace,
} from "@/lib/workspaces/workspace-sessions";
import { MobilePanes } from "./mobile-panes";
import { PaneActions } from "./pane-actions";
import { PaneChat } from "./pane-chat";
import { PaneStatsLine } from "./pane-stats";
import { WorkspaceToolbar } from "./workspace-toolbar";

// A workspace (roadmaps 3.1 and 3.2): up to four chat panes side by side, each with its own model,
// settings and composer, resizable and reorderable. Synced panes share the draft and send together.
// Below `md`, one pane shows at a time, picked by tab or swipe (roadmap 3.8, `mobile-panes.tsx`).
// Every change is saved to the workspace record, so a reload restores panes, order and widths. Panes of
// another account's chats aren't shown, and every save puts them back (roadmap 1.9, quality audit W2).

const PANE_MIN_SIZE = "15%";
/** Panes fade in and slide to their new place. Reduced motion (hard rule 3) makes both instant. */
const PANE_TRANSITION: Transition = { duration: 0.25, ease: [0.4, 0, 0.2, 1] };
const INSTANT: Transition = { duration: 0 };

/** Keeps every pane's chat open while the workspace is on screen (quality audit P8). */
function useRetainPanes(panes: readonly WorkspacePane[]) {
	const ids = panes.map((pane) => pane.chatId).join(",");
	useEffect(() => {
		const releases = ids.split(",").map((id) => retainChat(id));
		return () => {
			for (const release of releases) release();
		};
	}, [ids]);
}

/**
 * Whether the element has been laid out with a width. A new panel starts at zero width for a frame,
 * and the composer sizes its text box on its first render, so a pane's content waits for a width.
 */
function useHasWidth() {
	const ref = useRef<HTMLDivElement>(null);
	const [hasWidth, setHasWidth] = useState(false);
	useLayoutEffect(() => {
		const element = ref.current;
		if (!element || hasWidth) return;
		if (element.offsetWidth > 0) return setHasWidth(true);
		const observer = new ResizeObserver(() => {
			if (element.offsetWidth > 0) setHasWidth(true);
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, [hasWidth]);
	return [ref, hasWidth] as const;
}

/** One desktop pane: fades in when added, slides when the order changes. */
function PaneMotion({
	transition,
	children,
}: {
	transition: Transition;
	children: ReactNode;
}) {
	const [ref, hasWidth] = useHasWidth();
	return (
		<motion.div
			ref={ref}
			layout="position"
			initial={transition === INSTANT ? false : { opacity: 0 }}
			animate={{ opacity: 1 }}
			transition={transition}
			className="h-full"
			data-pane-motion
		>
			{hasWidth && children}
		</motion.div>
	);
}

/** The shown panes as a layout to save (roadmap 3.5): each pane's model, width and Synced switch. */
function layoutOfPanes(panes: readonly WorkspacePane[]): LayoutPane[] {
	return panes.map((pane) => ({
		model: readChatModelChoice(
			pane.chatId,
			peekOpenChat(pane.chatId)?.chat.messages,
		),
		size: pane.size,
		synced: pane.synced,
	}));
}

export function WorkspaceView({
	initial,
	missingModels,
}: {
	initial: OpenWorkspace;
	/** Models a deep link named that the catalog doesn't list (roadmap 3.5). */
	missingModels?: number;
}) {
	const [workspace, setWorkspace] = useState(initial);
	const [hub] = useState(createPaneSync);
	// The synced composers' attachments go with the workspace (their previews are revoked).
	useEffect(() => () => hub.dispose(), [hub]);
	const { diverged, warned } = usePaneSyncState(hub);
	const [saveFailed, setSaveFailed] = useState(false);
	const [shownId, setShownId] = useState(initial.panes[0]?.chatId);
	const isMobile = useIsMobile();
	const reduced = usePrefersReducedMotion();
	const { panes } = workspace;
	useRetainPanes(panes);
	// Starts as Settings → Chat says (R2 S10); the toolbar switch changes it for this visit only.
	const [syncScroll, setSyncScroll] = useState(
		() => readChatPrefs().syncScroll,
	);
	const panesRef = useRef<HTMLDivElement>(null);
	useSyncScroll(panesRef, syncScroll && !isMobile);

	const save = (next: WorkspacePane[]) => {
		setWorkspace({ ...workspace, panes: next });
		setSaveFailed(false);
		chatStore()
			.saveWorkspace({
				id: workspace.id,
				ownerId: workspace.ownerId,
				panes: withHiddenPanes(next, workspace.hiddenPanes),
			})
			.catch((error) => {
				logError("Couldn't save the workspace:", error);
				setSaveFailed(true);
			});
	};
	const addPane = async (after?: string) => {
		const next = addNewPane(workspace, await currentViewer(), undefined, after);
		save(next);
		const known = new Set(panes.map((pane) => pane.chatId));
		const added = next.find((pane) => !known.has(pane.chatId));
		if (added) setShownId(added.chatId);
	};
	/** Adds a pane to the right of `after` (the end when undefined). */
	const runAddPane = (after?: string) => {
		addPane(after).catch((error) => logError("Couldn't add a pane:", error));
	};
	const shown = panes.find((pane) => pane.chatId === shownId) ?? panes[0];
	// On a phone the shown pane is the focused one.
	const shownChatId = isMobile ? shown?.chatId : undefined;
	useEffect(() => {
		if (shownChatId) focusPane(shownChatId);
	}, [shownChatId]);

	// A pane's chat is opened by `PaneChat`, never here: see quality audit Q2, W1.
	const renderPane = (pane: WorkspacePane, index: number) => (
		<PaneChat chatId={pane.chatId}>
			{({ chat }) => renderOpenPane(pane, index, chat)}
		</PaneChat>
	);
	const renderOpenPane = (
		pane: WorkspacePane,
		index: number,
		chat: Chat<UIMessage>,
	) => {
		const label = `Pane ${index + 1}`;
		// The pane's buttons and the palette's pane actions (R2 S7) call the same functions.
		const controls: WorkspacePaneControls = {
			index,
			label,
			synced: pane.synced,
			// One pane has nothing to sync with, so the switch and the palette's Sync pane hide.
			setSynced:
				panes.length > 1
					? (synced) => save(setPaneSynced(panes, pane.chatId, synced))
					: undefined,
			// To the right of this pane (Cmd+\, roadmap R2 S6).
			addPane: canAddPane(panes, workspace.hiddenPanes.length)
				? () => runAddPane(pane.chatId)
				: undefined,
			removePane:
				panes.length > 1
					? () => save(removePane(panes, pane.chatId))
					: undefined,
		};
		return (
			// The last pane clicked or focused is the one palette actions and shortcuts act on (R2 S7).
			<section
				aria-label={label}
				data-pane-id={pane.chatId}
				// Focusable by script only: Ctrl+1–4 (Alt+1–4 off a Mac) focus a pane (roadmap R2 S6).
				tabIndex={-1}
				className="h-full min-h-0 min-w-0 rounded-pane outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
				onPointerDownCapture={() => focusPane(pane.chatId)}
				onFocusCapture={() => focusPane(pane.chatId)}
			>
				<ChatScreen
					chat={chat}
					sync={{ hub, synced: pane.synced }}
					paneCount={panes.length}
					pane={controls}
					subheader={<PaneStatsLine chat={chat} label={label} />}
					actions={
						<PaneActions
							chat={chat}
							label={label}
							synced={pane.synced}
							onSyncedChange={controls.setSynced}
							// The only pane looks like a single chat: Add pane in its header (the toolbar has one too).
							onAddPane={panes.length === 1 ? controls.addPane : undefined}
							onMoveLeft={
								index > 0
									? () => save(movePane(panes, pane.chatId, -1))
									: undefined
							}
							onMoveRight={
								index < panes.length - 1
									? () => save(movePane(panes, pane.chatId, 1))
									: undefined
							}
							onCopySettings={
								panes.length > 1
									? () =>
											copySettingsToPanes(
												pane.chatId,
												panes.map((other) => other.chatId),
												chatStore(),
											)
									: undefined
							}
							onClose={controls.removePane}
						/>
					}
				/>
			</section>
		);
	};

	return (
		<div ref={panesRef} className="flex h-full min-h-0 flex-col">
			<InHeader>
				<WorkspaceToolbar
					panes={panes}
					shownId={isMobile ? shown?.chatId : undefined}
					onShow={setShownId}
					warned={warned}
					diverged={diverged}
					saveFailed={saveFailed}
					onAddPane={() => runAddPane()}
					hiddenPanes={workspace.hiddenPanes.length}
					currentLayout={() => layoutOfPanes(panes)}
					missingModels={missingModels}
					syncScroll={
						isMobile || panes.length < 2
							? undefined
							: { on: syncScroll, onChange: setSyncScroll }
					}
				/>
			</InHeader>
			{isMobile ? (
				<MobilePanes
					panes={panes}
					shownId={shown?.chatId}
					onShow={setShownId}
					renderPane={renderPane}
				/>
			) : (
				<DesktopPanes
					panes={panes}
					transition={reduced ? INSTANT : PANE_TRANSITION}
					onResize={(layout) => save(resizePanes(panes, layout))}
					renderPane={renderPane}
				/>
			)}
		</div>
	);
}

/** Resizable panes in a row. */
function DesktopPanes({
	panes,
	transition,
	onResize,
	renderPane,
}: {
	panes: readonly WorkspacePane[];
	transition: Transition;
	onResize: (layout: Record<string, number>) => void;
	renderPane: (pane: WorkspacePane, index: number) => ReactNode;
}) {
	// When panes come or go, the group lays them out again from each panel's `defaultSize`, which
	// pane-layout.ts has already made equal.
	return (
		<LayoutGroup>
			<ResizablePanelGroup
				defaultLayout={layoutOf(panes)}
				onLayoutChanged={(layout, meta) => {
					if (meta.isUserInteraction) onResize(layout);
				}}
				className="min-h-0 flex-1"
			>
				{panes.map((pane, index) => (
					<Fragment key={pane.chatId}>
						{index > 0 && (
							<ResizableHandle
								aria-label={`Resize panes ${index} and ${index + 1}`}
								className="mx-1 bg-transparent"
							/>
						)}
						<ResizablePanel
							id={pane.chatId}
							defaultSize={`${pane.size}%`}
							minSize={PANE_MIN_SIZE}
						>
							<PaneMotion transition={transition}>
								{renderPane(pane, index)}
							</PaneMotion>
						</ResizablePanel>
					</Fragment>
				))}
			</ResizablePanelGroup>
		</LayoutGroup>
	);
}
