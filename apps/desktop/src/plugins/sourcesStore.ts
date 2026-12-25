export interface PluginSourceEntry {
  id: string;
  name: string;
  url: string;
  fallbackUrl?: string;
  builtin?: boolean;
  enabled: boolean;
}

const STORAGE_KEY = "bitaria.plugin.sources.v1";

export const OFFICIAL_PLUGIN_SOURCE: PluginSourceEntry = {
  id: "official-registry",
  name: "BitAria 官方插件索引",
  url: "https://raw.githubusercontent.com/TnoxouL/bitaria-plugins-registry/main/registry.json",
  fallbackUrl: "https://cdn.jsdelivr.net/gh/TnoxouL/bitaria-plugins-registry@main/registry.json",
  builtin: true,
  enabled: true,
};

export function loadPluginSources(): PluginSourceEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [OFFICIAL_PLUGIN_SOURCE];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [OFFICIAL_PLUGIN_SOURCE];
    const custom = parsed.filter(
      (item): item is PluginSourceEntry =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as PluginSourceEntry).id === "string" &&
        typeof (item as PluginSourceEntry).url === "string" &&
        (item as PluginSourceEntry).id !== OFFICIAL_PLUGIN_SOURCE.id,
    );
    return [OFFICIAL_PLUGIN_SOURCE, ...custom];
  } catch {
    return [OFFICIAL_PLUGIN_SOURCE];
  }
}

export function savePluginSources(sources: PluginSourceEntry[]): void {
  const custom = sources.filter((s) => !s.builtin);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(custom));
  } catch {
    return;
  }
}
