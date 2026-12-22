"use client";

import { useReducer, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  CONDITION_LABELS,
  TOOL_CATEGORIES,
  TOOL_CONDITIONS,
  CATEGORY_LABELS,
  type ToolCategory,
  type ToolCondition,
} from "@shared/categories";
import { Button } from "@/components/ui/Button";
import { Field, FormAlert, inputClasses, selectClasses } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { getErrorMessage } from "@/lib/errors";
import { DESCRIPTION_MAX, DESCRIPTION_MIN, TOOL_NAME_MAX, TOOL_NAME_MIN } from "@convex/lib/validation";

export interface EditableTool {
  _id: Id<"tools">;
  name: string;
  category: ToolCategory;
  condition: ToolCondition;
  description: string;
}

interface FieldErrors {
  name?: string;
  category?: string;
  condition?: string;
  description?: string;
}

interface ToolFormState {
  name: string;
  category: string;
  condition: string;
  description: string;
  errors: FieldErrors;
  formError: string | null;
  submitting: boolean;
}

type ToolField = "name" | "category" | "condition" | "description";

type ToolFormAction =
  | { type: "field"; field: ToolField; value: string }
  | { type: "invalid"; errors: FieldErrors }
  | { type: "submit" }
  | { type: "failure"; message: string };

function toolFormReducer(state: ToolFormState, action: ToolFormAction): ToolFormState {
  switch (action.type) {
    case "field":
      return {
        ...state,
        [action.field]: action.value,
        errors: { ...state.errors, [action.field]: undefined },
        formError: null,
      };
    case "invalid":
      return { ...state, errors: action.errors, formError: null };
    case "submit":
      return { ...state, submitting: true, errors: {}, formError: null };
    case "failure":
      return { ...state, submitting: false, formError: action.message };
  }
}

function initialToolFormState(tool: EditableTool | null): ToolFormState {
  return {
    name: tool?.name ?? "",
    category: tool?.category ?? "",
    condition: tool?.condition ?? "",
    description: tool?.description ?? "",
    errors: {},
    formError: null,
    submitting: false,
  };
}

function validateFields(values: {
  name: string;
  category: string;
  condition: string;
  description: string;
}): FieldErrors {
  const errors: FieldErrors = {};
  const name = values.name.trim();
  if (name.length < TOOL_NAME_MIN) {
    errors.name = "Give your tool a name (at least 2 characters).";
  } else if (name.length > TOOL_NAME_MAX) {
    errors.name = `Keep the name under ${TOOL_NAME_MAX} characters.`;
  }
  if (!values.category) {
    errors.category = "Pick a category.";
  }
  if (!values.condition) {
    errors.condition = "Pick the condition.";
  }
  const description = values.description.trim();
  if (description.length < DESCRIPTION_MIN) {
    errors.description = `Add a short description (at least ${DESCRIPTION_MIN} characters).`;
  } else if (description.length > DESCRIPTION_MAX) {
    errors.description = `Keep the description under ${DESCRIPTION_MAX} characters.`;
  }
  return errors;
}

export function ToolFormModal({
  open,
  onClose,
  tool,
}: {
  open: boolean;
  onClose: () => void;
  tool?: EditableTool | null;
}) {
  const isEdit = Boolean(tool);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? "Edit listing" : "List a tool"}
      description={
        isEdit
          ? "Update the details neighbours see. Your availability and requests stay as they are."
          : "Tell neighbours what you're sharing. You can edit or remove it at any time."
      }
    >
      {open ? (
        <ToolForm
          key={tool?._id ?? "new-tool"}
          tool={tool ?? null}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  );
}

function ToolForm({ tool, onClose }: { tool: EditableTool | null; onClose: () => void }) {
  const isEdit = Boolean(tool);
  const createTool = useMutation(api.tools.create);
  const updateTool = useMutation(api.tools.update);
  const toast = useToast();

  const [state, dispatch] = useReducer(toolFormReducer, tool, initialToolFormState);
  const { name, category, condition, description, errors, formError, submitting } = state;
  const setField = (field: ToolField, value: string) => dispatch({ type: "field", field, value });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors = validateFields({ name, category, condition, description });
    if (Object.keys(nextErrors).length > 0) {
      dispatch({ type: "invalid", errors: nextErrors });
      return;
    }
    dispatch({ type: "submit" });
    try {
      if (tool) {
        await updateTool({
          toolId: tool._id,
          name,
          category: category as ToolCategory,
          condition: condition as ToolCondition,
          description,
        });
        toast.push({ tone: "success", title: "Listing updated", description: name.trim() });
      } else {
        await createTool({
          name,
          category: category as ToolCategory,
          condition: condition as ToolCondition,
          description,
        });
        toast.push({
          tone: "success",
          title: "Tool listed",
          description: `${name.trim()} is now visible to neighbours.`,
        });
      }
      onClose();
    } catch (error) {
      const message = getErrorMessage(error);
      dispatch({ type: "failure", message });
      toast.push({
        tone: "error",
        title: isEdit ? "Couldn't update listing" : "Couldn't list tool",
        description: message,
      });
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {formError ? <FormAlert>{formError}</FormAlert> : null}

      <Field label="Tool name" htmlFor="tool-name" error={errors.name}>
        <input
          id="tool-name"
          name="name"
          type="text"
          autoComplete="off"
          autoFocus
          maxLength={TOOL_NAME_MAX + 20}
          placeholder="e.g. Cordless drill, 4-person tent"
          value={name}
          onChange={(event) => setField("name", event.target.value)}
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? "tool-name-error" : undefined}
          className={inputClasses}
          disabled={submitting}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category" htmlFor="tool-category" error={errors.category}>
          <select
            id="tool-category"
            name="category"
            value={category}
            onChange={(event) => setField("category", event.target.value)}
            aria-invalid={errors.category ? true : undefined}
            aria-describedby={errors.category ? "tool-category-error" : undefined}
            className={selectClasses}
            disabled={submitting}
          >
            <option value="">Select a category</option>
            {TOOL_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {CATEGORY_LABELS[value]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Condition" htmlFor="tool-condition" error={errors.condition}>
          <select
            id="tool-condition"
            name="condition"
            value={condition}
            onChange={(event) => setField("condition", event.target.value)}
            aria-invalid={errors.condition ? true : undefined}
            aria-describedby={errors.condition ? "tool-condition-error" : undefined}
            className={selectClasses}
            disabled={submitting}
          >
            <option value="">Select condition</option>
            {TOOL_CONDITIONS.map((value) => (
              <option key={value} value={value}>
                {CONDITION_LABELS[value]}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field
        label="Short description"
        htmlFor="tool-description"
        error={errors.description}
        hint={`${description.trim().length}/${DESCRIPTION_MAX} characters · mention what's included or any quirks.`}
      >
        <textarea
          id="tool-description"
          name="description"
          rows={4}
          maxLength={DESCRIPTION_MAX + 50}
          placeholder="What is it, what's included, and anything a borrower should know."
          value={description}
          onChange={(event) => setField("description", event.target.value)}
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={errors.description ? "tool-description-error" : "tool-description-hint"}
          className={`${inputClasses} resize-y`}
          disabled={submitting}
        />
      </Field>

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" loading={submitting}>
          {isEdit ? "Save changes" : "Publish listing"}
        </Button>
      </div>
    </form>
  );
}
