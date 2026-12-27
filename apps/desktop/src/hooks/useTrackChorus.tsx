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
}

const EMPTY_META: TrackMetaState = { chorus: [], redCountDesc: "" };
const TrackMetaContext = createContext<TrackMetaState>(EMPTY_META);
const chorusCache = new Map<string, ChorusSegment[]>();
const redCountCache = new Map<string, string>();

export function useChorusSegments(): ChorusSegment[] {
  return useContext(TrackMetaContext).chorus;
}

export function useTrackRedCount(): string {
  return useContext(TrackMetaContext).redCountDesc;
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
    if (cachedChorus !== undefined && cachedRed !== undefined) {
      setMeta({ chorus: cachedChorus, redCountDesc: cachedRed });
      return;
    }

    let cancelled = false;
    setMeta({
      chorus: cachedChorus ?? [],
      redCountDesc: cachedRed ?? "",
    });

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
    };
  }, [currentItem]);

  return <TrackMetaContext.Provider value={meta}>{children}</TrackMetaContext.Provider>;
}
