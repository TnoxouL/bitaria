import type { LyricBundle } from "../types";
import { parseLyricBundle } from "./lyrics";

interface LrcLibRecord {
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

const fallbackCache = new Map<string, LyricBundle | null>();

function normalizeTitle(raw: string): string {
  return raw
    .replace(/\s*[\(\[（【][^)\]）】]*(live|feat|ft\.|remix|ver|version|伴奏|纯音乐)[^)\]）】]*[\)\]）】]/gi, "")
    .trim();
}

function buildBundleFromRecord(rec: LrcLibRecord): LyricBundle | null {
  const synced = typeof rec.syncedLyrics === "string" ? rec.syncedLyrics.trim() : "";
  if (synced !== "") {
    return {
      original_lrc: synced,
      translated_lrc: null,
      romanized_lrc: null,
      word_by_word_yrc: null,
      word_translated_lrc: null,
    };
  }
  const plain = typeof rec.plainLyrics === "string" ? rec.plainLyrics.trim() : "";
  if (plain !== "") {
    const pseudo = plain
      .split(/\r?\n/)
      .filter((l) => l.trim() !== "")
      .map((l, idx) => `[00:${String(Math.min(59, idx)).padStart(2, "0")}.00]${l}`)
      .join("\n");
    return {
      original_lrc: pseudo,
      translated_lrc: null,
      romanized_lrc: null,
      word_by_word_yrc: null,
      word_translated_lrc: null,
    };
  }
  return null;
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export function hasUsableLyrics(bundle: LyricBundle | null | undefined): boolean {
  if (!bundle) return false;
  return parseLyricBundle(bundle).lines.length > 0;
}

export async function fetchFallbackLyrics(params: {
  title: string;
  artist: string;
  album?: string | null;
  durationMs?: number | null;
}): Promise<LyricBundle | null> {
  const cleanTitle = normalizeTitle(params.title);
  const cleanArtist = params.artist.split(/[/,&、]/)[0]?.trim() ?? params.artist.trim();
  if (cleanTitle === "") return null;

  const durationSec =
    params.durationMs !== null && params.durationMs !== undefined && params.durationMs > 0
      ? Math.round(params.durationMs / 1000)
      : null;

  const cacheKey = `${cleanTitle.toLowerCase()}::${cleanArtist.toLowerCase()}::${durationSec ?? 0}`;
  if (fallbackCache.has(cacheKey)) {
    return fallbackCache.get(cacheKey) ?? null;
  }

  const exactQs = new URLSearchParams({ track_name: cleanTitle });
  if (cleanArtist !== "") exactQs.set("artist_name", cleanArtist);
  if (params.album && params.album.trim() !== "") exactQs.set("album_name", params.album.trim());
  if (durationSec !== null) exactQs.set("duration", String(durationSec));

  const exactRaw = await fetchJsonWithTimeout(`https://lrclib.net/api/get?${exactQs.toString()}`, 4000);
  if (exactRaw !== null && typeof exactRaw === "object" && !Array.isArray(exactRaw)) {
    const bundle = buildBundleFromRecord(exactRaw as LrcLibRecord);
    if (bundle !== null) {
      fallbackCache.set(cacheKey, bundle);
      return bundle;
    }
  }

  const searchQs = new URLSearchParams({ track_name: cleanTitle });
  if (cleanArtist !== "") searchQs.set("artist_name", cleanArtist);
  const listRaw = await fetchJsonWithTimeout(`https://lrclib.net/api/search?${searchQs.toString()}`, 4500);
  if (Array.isArray(listRaw) && listRaw.length > 0) {
    const records = listRaw.filter(
      (r): r is LrcLibRecord => typeof r === "object" && r !== null,
    );
    const syncedList = records.filter(
      (r) => typeof r.syncedLyrics === "string" && r.syncedLyrics.trim() !== "",
    );
    const pool = syncedList.length > 0 ? syncedList : records;
    let best = pool[0];
    if (durationSec !== null && pool.length > 1) {
      let bestDiff = Number.POSITIVE_INFINITY;
      for (const rec of pool) {
        const diff =
          typeof rec.duration === "number" ? Math.abs(rec.duration - durationSec) : 9999;
        if (diff < bestDiff) {
          bestDiff = diff;
          best = rec;
        }
      }
    }
    const bundle = best ? buildBundleFromRecord(best) : null;
    fallbackCache.set(cacheKey, bundle);
    return bundle;
  }

  fallbackCache.set(cacheKey, null);
  return null;
}

export async function resolveItemLyrics(
  item:
    | { source_type: "local_file"; path: string; title: string | null }
    | {
        source_type: "provider_track";
        track: {
          id: string;
          title: string;
          artists: string[];
          album: string;
          duration_ms: number | null;
          is_cloud: boolean;
        };
      },
  localEntry: { title: string; artists: string[]; album: string; duration_ms: number | null } | undefined,
  fetchOfficial: (id: string, isCloud: boolean) => Promise<LyricBundle>,
): Promise<LyricBundle | null> {
  if (item.source_type === "local_file") {
    const fallbackName = item.path.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "") ?? "";
    const title = localEntry?.title ?? item.title ?? fallbackName;
    const artist = localEntry?.artists.join(" ") ?? "";
    return fetchFallbackLyrics({
      title,
      artist,
      album: localEntry?.album,
      durationMs: localEntry?.duration_ms,
    });
  }
  try {
    const official = await fetchOfficial(item.track.id, item.track.is_cloud);
    if (hasUsableLyrics(official)) return official;
  } catch {
    void 0;
  }
  return fetchFallbackLyrics({
    title: item.track.title,
    artist: item.track.artists.join(" "),
    album: item.track.album,
    durationMs: item.track.duration_ms,
  });
}
