"use client";

import { useReducer, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { dateStringUtc, validateLoanRange } from "@convex/lib/dates";
import { categoryLabel } from "@shared/categories";
import { Button } from "@/components/ui/Button";
import { Field, FormAlert, inputClasses } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { getErrorMessage } from "@/lib/errors";
import { formatDateRange } from "@/lib/format";
import { CalendarIcon } from "@/components/icons";

export interface RequestableTool {
  _id: Id<"tools">;
  name: string;
  category: string;
  ownerName: string;
  ownerTrusted: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_LOAN_DAYS = 2;

export function RequestLoanModal({
  tool,
  onClose,
}: {
  tool: RequestableTool | null;
  onClose: () => void;
}) {
  return (
    <Modal
      open={tool !== null}
      onClose={onClose}
      title={tool ? `Request to borrow ${tool.name}` : "Request to borrow"}
      description={
        tool
          ? `${categoryLabel(tool.category)} · lent by ${tool.ownerName}. Dates are inclusive.`
          : undefined
      }
    >
      {tool ? <RequestForm key={tool._id} tool={tool} onClose={onClose} /> : null}
    </Modal>
  );
}

interface RequestFormState {
  today: string;
  startDate: string;
  endDate: string;
  error: string | null;
  submitting: boolean;
}

type RequestFormAction =
  | { type: "start"; value: string }
  | { type: "end"; value: string }
  | { type: "invalid"; message: string }
  | { type: "submit" }
  | { type: "failure"; message: string };

function createRequestFormState(): RequestFormState {
  const today = dateStringUtc();
  return {
    today,
    startDate: today,
    endDate: dateStringUtc(Date.now() + DEFAULT_LOAN_DAYS * DAY_MS),
    error: null,
    submitting: false,
  };
}

function requestFormReducer(state: RequestFormState, action: RequestFormAction): RequestFormState {
  switch (action.type) {
    case "start":
      return {
        ...state,
        startDate: action.value,
        endDate: state.endDate < action.value ? action.value : state.endDate,
        error: null,
      };
    case "end":
      return { ...state, endDate: action.value, error: null };
    case "invalid":
      return { ...state, error: action.message, submitting: false };
    case "submit":
      return { ...state, error: null, submitting: true };
    case "failure":
      return { ...state, error: action.message, submitting: false };
  }
}

function RequestForm({ tool, onClose }: { tool: RequestableTool; onClose: () => void }) {
  const createRequest = useMutation(api.borrowRequests.create);
  const toast = useToast();
  const [state, dispatch] = useReducer(requestFormReducer, undefined, createRequestFormState);
  const { today, startDate, endDate, error, submitting } = state;

  const rangeCheck = validateLoanRange(startDate, endDate, Date.parse(`${today}T00:00:00.000Z`));
  const dayCount =
    startDate && endDate && endDate >= startDate
      ? Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / DAY_MS) + 1
      : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rangeCheck.ok) {
      dispatch({ type: "invalid", message: rangeCheck.message });
      return;
    }
    dispatch({ type: "submit" });
    try {
      await createRequest({ toolId: tool._id, startDate, endDate });
      toast.push({
        tone: "success",
        title: "Borrow request sent",
        description: `${tool.name} · ${formatDateRange(startDate, endDate)}. The lender will be notified by email.`,
      });
      onClose();
    } catch (submitError) {
      const message = getErrorMessage(submitError);
      dispatch({ type: "failure", message });
      toast.push({ tone: "error", title: "Couldn't send request", description: message });
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {error ? <FormAlert>{error}</FormAlert> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Start date" htmlFor="loan-start-date">
          <input
            id="loan-start-date"
            name="startDate"
            type="date"
            min={today}
            value={startDate}
            onChange={(event) => dispatch({ type: "start", value: event.target.value })}
            className={inputClasses}
            disabled={submitting}
            required
          />
        </Field>
        <Field label="End date" htmlFor="loan-end-date">
          <input
            id="loan-end-date"
            name="endDate"
            type="date"
            min={startDate || today}
            value={endDate}
            onChange={(event) => dispatch({ type: "end", value: event.target.value })}
            className={inputClasses}
            disabled={submitting}
            required
          />
        </Field>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl bg-brand-soft/70 px-3.5 py-3 text-sm text-brand-ink">
        <CalendarIcon className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          {rangeCheck.ok && dayCount !== null ? (
            <>
              <span className="font-semibold">
                {formatDateRange(startDate, endDate)} · {dayCount} {dayCount === 1 ? "day" : "days"}
              </span>
              <span className="block text-xs text-brand-ink/80">
                The lender approves or declines. Only one approved loan can cover a given day.
              </span>
            </>
          ) : (
            "Pick a start and end date within the next 90 days."
          )}
        </p>
      </div>

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" loading={submitting} disabled={!rangeCheck.ok}>
          Send request
        </Button>
      </div>
    </form>
  );
}
