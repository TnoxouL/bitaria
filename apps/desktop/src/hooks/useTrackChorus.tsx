import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { bitariaApi } from "../api";
import type { PlayableItem } from "../types";

export interface ChorusSegment {
  start_ms: number;
  end_ms: number;
}

const ChorusContext = createContext<ChorusSegment[]>([]);
const chorusCache = new Map<string, ChorusSegment[]>();

export function useChorusSegments(): ChorusSegment[] {
  return useContext(ChorusContext);
}

interface ChorusProviderProps {
  currentItem: PlayableItem | null;
  children: ReactNode;
}

export function ChorusProvider({ currentItem, children }: ChorusProviderProps) {
  const [segments, setSegments] = useState<ChorusSegment[]>([]);

  useEffect(() => {
    if (!currentItem || currentItem.source_type !== "provider_track") {
      setSegments([]);
      return;
    }
    const providerId = currentItem.track.provider_id || "netease";
    const trackId = currentItem.track.id;
    if (!providerId || !trackId) {
      setSegments([]);
      return;
    }
    const cacheKey = `${providerId}:${trackId}`;
    const cached = chorusCache.get(cacheKey);
    if (cached !== undefined) {
      setSegments(cached);
      return;
    }

    let cancelled = false;
    setSegments([]);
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
        setSegments(list);
      })
      .catch(() => {
        if (!cancelled) {
          chorusCache.set(cacheKey, []);
          setSegments([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [currentItem]);

  return <ChorusContext.Provider value={segments}>{children}</ChorusContext.Provider>;
}
