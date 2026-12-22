import type { ComponentType, SVGProps } from "react";
import {
  BoxIcon,
  DumbbellIcon,
  LeafIcon,
  SparklesIcon,
  TentIcon,
  UtensilsIcon,
  WrenchIcon,
  ZapIcon,
} from "@/components/icons";
import { isToolCategory, type ToolCategory } from "@shared/categories";

const CATEGORY_ICONS: Record<ToolCategory, ComponentType<SVGProps<SVGSVGElement>>> = {
  "power-tools": WrenchIcon,
  garden: LeafIcon,
  kitchen: UtensilsIcon,
  camping: TentIcon,
  cleaning: SparklesIcon,
  sports: DumbbellIcon,
  electronics: ZapIcon,
  other: BoxIcon,
};

export function CategoryIcon({
  category,
  className = "h-5 w-5",
}: {
  category: string;
  className?: string;
}) {
  const IconComponent = isToolCategory(category) ? CATEGORY_ICONS[category] : BoxIcon;
  return <IconComponent className={className} />;
}
