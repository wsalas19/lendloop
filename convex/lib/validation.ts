import { isToolCategory, isToolCondition, type ToolCategory, type ToolCondition } from "../../shared/categories";

export const TOOL_NAME_MAX = 80;
export const TOOL_NAME_MIN = 2;
export const DESCRIPTION_MIN = 10;
export const DESCRIPTION_MAX = 600;

export interface ToolInput {
  name: string;
  category: ToolCategory;
  condition: ToolCondition;
  description: string;
}

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; message: string };

export function validateToolInput(input: {
  name: string;
  category: string;
  condition: string;
  description: string;
}): ValidationResult<ToolInput> {
  const name = input.name.trim().replace(/\s+/g, " ");
  const description = input.description.trim();

  if (name.length < TOOL_NAME_MIN || name.length > TOOL_NAME_MAX) {
    return {
      ok: false,
      message: `Name must be between ${TOOL_NAME_MIN} and ${TOOL_NAME_MAX} characters.`,
    };
  }
  if (!isToolCategory(input.category)) {
    return { ok: false, message: "Choose a valid category." };
  }
  if (!isToolCondition(input.condition)) {
    return { ok: false, message: "Choose a valid condition." };
  }
  if (description.length < DESCRIPTION_MIN || description.length > DESCRIPTION_MAX) {
    return {
      ok: false,
      message: `Description must be between ${DESCRIPTION_MIN} and ${DESCRIPTION_MAX} characters.`,
    };
  }
  return {
    ok: true,
    value: { name, category: input.category, condition: input.condition, description },
  };
}

/** Keeps lastError short and free of newlines so admin UIs and logs stay readable. */
export function sanitizeErrorMessage(message: string | undefined | null): string {
  if (!message) {
    return "Unknown error";
  }
  return message.replace(/\s+/g, " ").trim().slice(0, 240) || "Unknown error";
}

export function clampString(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}
