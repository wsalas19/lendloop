export const TOOL_CATEGORIES = [
  "power-tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "sports",
  "electronics",
  "other",
] as const;

export type ToolCategory = (typeof TOOL_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<ToolCategory, string> = {
  "power-tools": "Power tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  cleaning: "Cleaning",
  sports: "Sports",
  electronics: "Electronics",
  other: "Other",
};

export const TOOL_CONDITIONS = ["new", "like-new", "good", "fair", "well-used"] as const;

export type ToolCondition = (typeof TOOL_CONDITIONS)[number];

export const CONDITION_LABELS: Record<ToolCondition, string> = {
  new: "New",
  "like-new": "Like new",
  good: "Good",
  fair: "Fair",
  "well-used": "Well used",
};

export function isToolCategory(value: string): value is ToolCategory {
  return (TOOL_CATEGORIES as readonly string[]).includes(value);
}

export function isToolCondition(value: string): value is ToolCondition {
  return (TOOL_CONDITIONS as readonly string[]).includes(value);
}

export function categoryLabel(category: string): string {
  return isToolCategory(category) ? CATEGORY_LABELS[category] : category;
}

export function conditionLabel(condition: string): string {
  return isToolCondition(condition) ? CONDITION_LABELS[condition] : condition;
}
