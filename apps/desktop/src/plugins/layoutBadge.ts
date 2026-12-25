import type { PluginLayoutBinding, SlotPluginDefinition } from "./sdk";

export interface LayoutBindingBadgeInfo {
  label: string;
  tone: "required" | "preferred";
}

export function formatLayoutBindingBadge(
  binding: PluginLayoutBinding | undefined,
  layoutPlugins: SlotPluginDefinition[],
): LayoutBindingBadgeInfo | null {
  if (!binding || !binding.layoutMode || binding.layoutMode === "any") {
    return null;
  }
  const targetId =
    binding.preferredLayout ??
    binding.compatibleLayouts?.find((id) => id !== "*" && id.trim().length > 0);
  if (!targetId) return null;
  const matched = layoutPlugins.find((l) => l.id === targetId);
  const shortName = matched ? matched.name.replace(/（.*）/, "") : targetId;
  if (binding.layoutMode === "required") {
    return { label: `绑定布局：${shortName}`, tone: "required" };
  }
  return { label: `推荐布局：${shortName}`, tone: "preferred" };
}
