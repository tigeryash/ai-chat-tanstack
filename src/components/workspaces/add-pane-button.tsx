import { useNavigate } from "@tanstack/react-router";
import { Columns2Icon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { currentViewer } from "@/lib/account";
import { logError } from "@/lib/log";
import { createWorkspaceFrom } from "@/lib/workspaces/workspace-sessions";

/**
 * "Add pane" on a single chat (roadmap 3.1): makes a workspace with this chat and a new one beside it,
 * and goes there. The workspace and the new chat are the viewer's, like any chat made now (quality
 * audit Q2, W4). The button and the palette's "Add pane" (R2 S7) both call `add`.
 */
export function useAddPaneToChat(chatId: string): {
	add: () => Promise<void>;
	failed: boolean;
} {
	const navigate = useNavigate();
	const [failed, setFailed] = useState(false);
	const add = async () => {
		setFailed(false);
		try {
			const workspaceId = await createWorkspaceFrom(
				chatId,
				await currentViewer(),
			);
			await navigate({ to: "/w/$workspaceId", params: { workspaceId } });
		} catch (error) {
			logError("Couldn't make the workspace:", error);
			setFailed(true);
		}
	};
	return { add, failed };
}

export function AddPaneButton({ chatId }: { chatId: string }) {
	const { add, failed } = useAddPaneToChat(chatId);
	return (
		<>
			{failed && (
				<span role="alert" className="text-destructive text-xs">
					Couldn't add a pane.
				</span>
			)}
			<AddPaneIconButton onClick={add} />
		</>
	);
}

/** The two-columns Add pane icon: on a single chat, and on a workspace's only pane. */
export function AddPaneIconButton({ onClick }: { onClick: () => void }) {
	return (
		<Button
			variant="ghost"
			size="icon-sm"
			aria-label="Add pane"
			title="Add pane"
			onClick={onClick}
		>
			<Columns2Icon />
		</Button>
	);
}
