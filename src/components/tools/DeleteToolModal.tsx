"use client";

import { useReducer } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/Button";
import { FormAlert } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { getErrorMessage } from "@/lib/errors";
import { AlertIcon } from "@/components/icons";

export interface RemovableTool {
  _id: Id<"tools">;
  name: string;
  pendingCount: number;
  isActiveLoan: boolean;
  isAdminAction: boolean;
}

export function DeleteToolModal({
  tool,
  onClose,
}: {
  tool: RemovableTool | null;
  onClose: () => void;
}) {
  return (
    <Modal
      open={tool !== null}
      onClose={onClose}
      title={tool ? `Remove ${tool.name}?` : "Remove listing?"}
      description={
        tool?.isAdminAction
          ? "As an admin you can remove any listing. Pending borrowers are notified."
          : "This takes the listing off the board for everyone."
      }
      size="sm"
    >
      {tool ? <DeleteConfirmation key={tool._id} tool={tool} onClose={onClose} /> : null}
    </Modal>
  );
}

interface DeleteState {
  error: string | null;
  submitting: boolean;
}

type DeleteAction =
  | { type: "submit" }
  | { type: "success" }
  | { type: "failure"; message: string };

function deleteReducer(state: DeleteState, action: DeleteAction): DeleteState {
  switch (action.type) {
    case "submit":
      return { error: null, submitting: true };
    case "success":
      return { error: null, submitting: false };
    case "failure":
      return { error: action.message, submitting: false };
  }
}

function DeleteConfirmation({ tool, onClose }: { tool: RemovableTool; onClose: () => void }) {
  const removeTool = useMutation(api.tools.remove);
  const toast = useToast();
  const [state, dispatch] = useReducer(deleteReducer, { error: null, submitting: false });
  const { error, submitting } = state;

  async function handleRemove() {
    dispatch({ type: "submit" });
    try {
      await removeTool({ toolId: tool._id });
      dispatch({ type: "success" });
      toast.push({
        tone: "success",
        title: "Listing removed",
        description: `${tool.name} is no longer visible to neighbours.`,
      });
      onClose();
    } catch (removeError) {
      const message = getErrorMessage(removeError);
      dispatch({ type: "failure", message });
      toast.push({ tone: "error", title: "Couldn't remove listing", description: message });
    }
  }

  return (
    <div className="space-y-4">
      {error ? <FormAlert>{error}</FormAlert> : null}

      {tool.isActiveLoan ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-sun/20 bg-sun-soft px-3.5 py-3 text-sm text-sun">
          <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            This tool has an active approved loan. It must be marked as returned (by its lender)
            before the listing can be removed.
          </p>
        </div>
      ) : null}

      {!tool.isActiveLoan && tool.pendingCount > 0 ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-sun/20 bg-sun-soft px-3.5 py-3 text-sm text-sun">
          <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            {tool.pendingCount === 1
              ? "1 pending request will be declined and its borrower notified."
              : `${tool.pendingCount} pending requests will be declined and their borrowers notified.`}
          </p>
        </div>
      ) : null}

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onClose} disabled={submitting}>
          Keep listing
        </Button>
        <Button variant="danger" onClick={handleRemove} loading={submitting} disabled={tool.isActiveLoan}>
          Remove listing
        </Button>
      </div>
    </div>
  );
}
