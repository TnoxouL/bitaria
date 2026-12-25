import type { PluginLayoutBinding } from "./sdk";

export type LayoutActivationDecision =
  | { action: "allow" }
  | { action: "suggest_switch"; targetLayoutId: string }
  | { action: "auto_switch"; targetLayoutId: string }
  | { action: "missing_required_layout"; targetLayoutId: string };

export interface LayoutSwitchReconcileInput {
  nextLayoutId: string;
  activeSlotIds: Partial<Record<string, string>>;
  defaultSlotIds: Partial<Record<string, string>>;
  slotBindings: Record<string, PluginLayoutBinding | undefined>;
  featureEnabledMap: Record<string, boolean>;
  featureBindings: Record<string, PluginLayoutBinding | undefined>;
  suspendedByLayout: Record<string, string>;
}

export interface LayoutSwitchReconcileResult {
  nextActiveSlotIds: Partial<Record<string, string>>;
  nextFeatureChanges: Record<string, boolean>;
  nextSuspendedByLayout: Record<string, string>;
  suspendedIds: string[];
  restoredIds: string[];
}

export function isPluginCompatibleWithLayout(
  binding: PluginLayoutBinding | undefined,
  layoutId: string,
): boolean {
  if (!binding) return true;
  const list = binding.compatibleLayouts;
  if (!list || list.length === 0 || list.includes("*")) {
    return true;
  }
  return list.includes(layoutId);
}

export function resolveTargetLayoutForPlugin(
  binding: PluginLayoutBinding | undefined,
): string | null {
  if (!binding) return null;
  if (binding.preferredLayout && binding.preferredLayout.trim().length > 0) {
    return binding.preferredLayout.trim();
  }
  const first = binding.compatibleLayouts?.find((id) => id !== "*" && id.trim().length > 0);
  return first ? first.trim() : null;
}

export function evaluateActivationBinding(
  binding: PluginLayoutBinding | undefined,
  activeLayoutId: string,
  installedLayoutIds: string[],
): LayoutActivationDecision {
  if (!binding || !binding.layoutMode || binding.layoutMode === "any") {
    return { action: "allow" };
  }
  if (isPluginCompatibleWithLayout(binding, activeLayoutId)) {
    return { action: "allow" };
  }
  const target = resolveTargetLayoutForPlugin(binding);
  if (!target) {
    return { action: "allow" };
  }
  if (binding.layoutMode === "required") {
    if (installedLayoutIds.includes(target)) {
      return { action: "auto_switch", targetLayoutId: target };
    }
    return { action: "missing_required_layout", targetLayoutId: target };
  }
  if (installedLayoutIds.includes(target)) {
    return { action: "suggest_switch", targetLayoutId: target };
  }
  return { action: "allow" };
}

export function reconcileLayoutSwitch(
  input: LayoutSwitchReconcileInput,
): LayoutSwitchReconcileResult {
  const nextActiveSlotIds: Partial<Record<string, string>> = {
    ...input.activeSlotIds,
    mainShell: input.nextLayoutId,
  };
  const nextFeatureChanges: Record<string, boolean> = {};
  const nextSuspended: Record<string, string> = { ...input.suspendedByLayout };
  const suspendedIds: string[] = [];
  const restoredIds: string[] = [];

  for (const [slot, pluginId] of Object.entries(input.activeSlotIds)) {
    if (slot === "mainShell" || !pluginId) continue;
    const binding = input.slotBindings[pluginId];
    if (
      binding?.layoutMode === "required" &&
      !isPluginCompatibleWithLayout(binding, input.nextLayoutId)
    ) {
      nextSuspended[`slot:${slot}`] = pluginId;
      nextActiveSlotIds[slot] = input.defaultSlotIds[slot] ?? "";
      suspendedIds.push(pluginId);
    }
  }

  for (const [key, suspendedPluginId] of Object.entries(input.suspendedByLayout)) {
    if (!key.startsWith("slot:")) continue;
    const slot = key.slice("slot:".length);
    const binding = input.slotBindings[suspendedPluginId];
    if (isPluginCompatibleWithLayout(binding, input.nextLayoutId)) {
      nextActiveSlotIds[slot] = suspendedPluginId;
      delete nextSuspended[key];
      restoredIds.push(suspendedPluginId);
    }
  }

  for (const [pluginId, enabled] of Object.entries(input.featureEnabledMap)) {
    const binding = input.featureBindings[pluginId];
    if (!enabled) continue;
    if (
      binding?.layoutMode === "required" &&
      !isPluginCompatibleWithLayout(binding, input.nextLayoutId)
    ) {
      nextSuspended[`feature:${pluginId}`] = pluginId;
      nextFeatureChanges[pluginId] = false;
      suspendedIds.push(pluginId);
    }
  }

  for (const [key, suspendedPluginId] of Object.entries(input.suspendedByLayout)) {
    if (!key.startsWith("feature:")) continue;
    const binding = input.featureBindings[suspendedPluginId];
    if (isPluginCompatibleWithLayout(binding, input.nextLayoutId)) {
      nextFeatureChanges[suspendedPluginId] = true;
      delete nextSuspended[key];
      restoredIds.push(suspendedPluginId);
    }
  }

  return {
    nextActiveSlotIds,
    nextFeatureChanges,
    nextSuspendedByLayout: nextSuspended,
    suspendedIds,
    restoredIds,
  };
}
