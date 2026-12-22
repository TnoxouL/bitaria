import { bitariaApi } from "../api";
import { appendTracksToHomeCache } from "../skins/HomeGalleryView";
import type { PlayableItem, QueueSnapshot, TrackSummary } from "../types";

export interface RoamingSession {
  mode: string;
  subMode: string | null;
  cacheKey: string;
}

export async function extendRoamingQueue(
  session: RoamingSession,
  existingItems: PlayableItem[],
): Promise<{ queue: QueueSnapshot | null; added: TrackSummary[] }> {
  const seen = new Set<string>();
  for (const item of existingItems) {
    if (item.source_type === "provider_track") {
      seen.add(item.track.id);
    }
  }
  const fetched = await bitariaApi.personalFmMode(session.mode, session.subMode, 8);
  const fresh = fetched.filter((t) => !seen.has(t.id));
  if (fresh.length === 0) {
    return { queue: null, added: [] };
  }
  let latestQueue: QueueSnapshot | null = null;
  for (const track of fresh) {
    latestQueue = await bitariaApi.enqueueItem({ source_type: "provider_track", track });
  }
  appendTracksToHomeCache(session.cacheKey, fresh);
  return { queue: latestQueue, added: fresh };
}

export async function fetchIntelligenceTracks(
  likedPlaylistId: string,
  preferredSeedId: string,
): Promise<TrackSummary[]> {
  let seedId = preferredSeedId;
  if (seedId === "") {
    const detail = await bitariaApi.playlistDetail(likedPlaylistId);
    seedId = detail.tracks[0]?.id ?? "";
  }
  if (seedId === "") {
    return [];
  }
  return bitariaApi.intelligenceList(seedId, likedPlaylistId, seedId, 1);
}
