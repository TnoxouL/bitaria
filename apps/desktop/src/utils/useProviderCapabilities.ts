import { useEffect, useState } from "react";
import { bitariaApi } from "../api";
import type { AudioProviderStatus, ProviderCapabilities } from "../types";

export interface ProviderCapabilitiesState {
  providers: AudioProviderStatus[];
  primaryProvider: AudioProviderStatus | null;
  anyCapability: ProviderCapabilities;
  syncSeq: number;
}

const EMPTY_CAPABILITIES: ProviderCapabilities = {
  daily_signin: false,
  cloud_drive: false,
  heartbeat_mode: false,
  personal_roaming: false,
  listen_together: false,
  comments: false,
  qr_login: false,
};

function mergeCapabilities(list: AudioProviderStatus[]): ProviderCapabilities {
  const out: ProviderCapabilities = { ...EMPTY_CAPABILITIES };
  for (const p of list) {
    if (!p.enabled || !p.capabilities) continue;
    const c = p.capabilities;
    out.daily_signin ||= c.daily_signin;
    out.cloud_drive ||= c.cloud_drive;
    out.heartbeat_mode ||= c.heartbeat_mode;
    out.personal_roaming ||= c.personal_roaming;
    out.listen_together ||= c.listen_together;
    out.comments ||= c.comments;
    out.qr_login ||= c.qr_login;
  }
  return out;
}

let cachedList: AudioProviderStatus[] | null = null;

export function useProviderCapabilities(): ProviderCapabilitiesState {
  const [list, setList] = useState<AudioProviderStatus[]>(() => cachedList ?? []);
  const [syncSeq, setSyncSeq] = useState(0);

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void bitariaApi
        .listAudioProviders()
        .then((next) => {
          if (!alive) return;
          cachedList = next;
          setList(next);
          setSyncSeq((s) => s + 1);
        })
        .catch(() => {});
    };
    refresh();
    window.addEventListener("bitaria:providers-changed", refresh);
    return () => {
      alive = false;
      window.removeEventListener("bitaria:providers-changed", refresh);
    };
  }, []);

  const enabled = list.filter((p) => p.enabled);
  const primaryProvider =
    enabled.find((p) => p.is_primary) ?? enabled[0] ?? null;

  return {
    providers: enabled,
    primaryProvider,
    anyCapability: mergeCapabilities(enabled),
    syncSeq,
  };
}
