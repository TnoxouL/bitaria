import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { bitariaApi } from "../api";
import type { PlayableItem } from "../types";

export interface ChorusSegment {
  start_ms: number;
  end_ms: number;
}

interface TrackMetaState {
  chorus: ChorusSegment[];
  redCountDesc: string;
  onlineCountText: string;
}

const EMPTY_META: TrackMetaState = { chorus: [], redCountDesc: "", onlineCountText: "" };
const TrackMetaContext = createContext<TrackMetaState>(EMPTY_META);
const chorusCache = new Map<string, ChorusSegment[]>();
const redCountCache = new Map<string, string>();

export function useChorusSegments(): ChorusSegment[] {
  return useContext(TrackMetaContext).chorus;
}

export function useTrackRedCount(): string {
  return useContext(TrackMetaContext).redCountDesc;
}

export function useTrackOnlineCount(): string {
  return useContext(TrackMetaContext).onlineCountText;
}

interface ChorusProviderProps {
  currentItem: PlayableItem | null;
  children: ReactNode;
}

export function ChorusProvider({ currentItem, children }: ChorusProviderProps) {
  const [meta, setMeta] = useState<TrackMetaState>(EMPTY_META);

  useEffect(() => {
    if (!currentItem || currentItem.source_type !== "provider_track") {
      setMeta(EMPTY_META);
      return;
    }
    const providerId = currentItem.track.provider_id || "netease";
    const trackId = currentItem.track.id;
    if (!providerId || !trackId) {
      setMeta(EMPTY_META);
      return;
    }
    const cacheKey = `${providerId}:${trackId}`;
    const cachedChorus = chorusCache.get(cacheKey);
    const cachedRed = redCountCache.get(cacheKey);

    let cancelled = false;
    let onlineTimer: number | null = null;
    setMeta({
      chorus: cachedChorus ?? [],
      redCountDesc: cachedRed ?? "",
      onlineCountText: "",
    });

    const pollOnlineCount = () => {
      void (
        bitariaApi.providerInvokeExtension(providerId, "track.online_count", {
          track_id: trackId,
        }) as Promise<{
          count?: number;
          text?: string;
          interval_seconds?: number;
          show?: boolean;
        }>
      )
        .then((res) => {
          if (cancelled) return;
          const text =
            res?.show === false
              ? ""
              : (res?.text?.trim() ??
                (typeof res?.count === "number" && res.count > 0 ? `${res.count}人正在听` : ""));
          setMeta((prev) => ({ ...prev, onlineCountText: text }));
          const sec =
            typeof res?.interval_seconds === "number" && res.interval_seconds >= 45
              ? Math.min(180, res.interval_seconds)
              : 60;
          onlineTimer = window.setTimeout(pollOnlineCount, sec * 1000);
        })
        .catch(() => {});
    };
    pollOnlineCount();

    if (cachedChorus === undefined) {
      void (
        bitariaApi.providerInvokeExtension(providerId, "track.chorus", {
          track_id: trackId,
        }) as Promise<{ chorus?: ChorusSegment[] }>
      )
        .then((res) => {
          if (cancelled) return;
          const list = Array.isArray(res?.chorus)
            ? res.chorus.filter(
                (s) =>
                  typeof s?.start_ms === "number" &&
                  typeof s?.end_ms === "number" &&
                  s.end_ms > s.start_ms &&
                  s.start_ms >= 0,
              )
            : [];
          chorusCache.set(cacheKey, list);
          if (chorusCache.size > 200) {
            const firstKey = chorusCache.keys().next().value;
            if (firstKey) chorusCache.delete(firstKey);
          }
          setMeta((prev) => ({ ...prev, chorus: list }));
        })
        .catch(() => {
          if (!cancelled) {
            chorusCache.set(cacheKey, []);
          }
        });
    }

    if (cachedRed === undefined) {
      void (
        bitariaApi.providerInvokeExtension(providerId, "track.red_count", {
          track_id: trackId,
        }) as Promise<{ count?: number; count_desc?: string }>
      )
        .then((res) => {
          if (cancelled) return;
          let desc = res?.count_desc?.trim() ?? "";
          if (!desc && typeof res?.count === "number" && res.count > 0) {
            desc = res.count >= 10000 ? `${Math.floor(res.count / 10000)}w+` : String(res.count);
          }
          redCountCache.set(cacheKey, desc);
          if (redCountCache.size > 200) {
            const firstKey = redCountCache.keys().next().value;
            if (firstKey) redCountCache.delete(firstKey);
          }
          setMeta((prev) => ({ ...prev, redCountDesc: desc }));
        })
        .catch(() => {
          if (!cancelled) {
            redCountCache.set(cacheKey, "");
          }
        });
    }

    return () => {
      cancelled = true;
      if (onlineTimer !== null) window.clearTimeout(onlineTimer);
    };
  }, [currentItem]);

  return <TrackMetaContext.Provider value={meta}>{children}</TrackMetaContext.Provider>;
}
