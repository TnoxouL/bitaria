import { DiscIcon } from "../components/Icons";
import type { PlaylistSummary } from "../types";

interface SearchCardGridProps {
  playlists: PlaylistSummary[];
  isArtistGrid: boolean;
  onOpenCard: (pl: PlaylistSummary) => void;
}

export function SearchCardGrid({ playlists, isArtistGrid, onOpenCard }: SearchCardGridProps) {
  if (playlists.length === 0) return null;

  return (
    <div
      className={
        isArtistGrid
          ? "mb-6 grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-5"
          : "mb-6 grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4"
      }
    >
      {playlists.map((pl) =>
        isArtistGrid ? (
          <button
            key={pl.id}
            type="button"
            onClick={() => onOpenCard(pl)}
            className="group flex flex-col items-center rounded-2xl p-3 text-center transition hover:bg-white/[0.06]"
          >
            <div
              className={
                "aspect-square w-full max-w-[136px] overflow-hidden rounded-full " +
                "bg-zinc-900 shadow-lg ring-1 ring-white/10"
              }
            >
              {pl.cover_url ? (
                <img
                  src={pl.cover_url}
                  alt={pl.title}
                  className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-zinc-500">
                  <DiscIcon size={28} />
                </div>
              )}
            </div>
            <div className="mt-2.5 w-full truncate text-xs font-semibold text-zinc-100">{pl.title}</div>
            {pl.track_count > 0 && (
              <div className="mt-0.5 text-[11px] text-zinc-400">单曲 {pl.track_count}</div>
            )}
          </button>
        ) : (
          <button
            key={pl.id}
            type="button"
            onClick={() => onOpenCard(pl)}
            className="group flex flex-col rounded-2xl p-2 text-left transition hover:bg-white/[0.06]"
          >
            <div className="relative mb-2.5 pr-4">
              <div
                className={
                  "pointer-events-none absolute right-0 top-1/2 aspect-square w-[76%] -translate-y-1/2 " +
                  "rounded-full bg-[radial-gradient(circle,#262422_0%,#0b0a09_45%,#1c1a18_65%,#090909_100%)] " +
                  "shadow-lg ring-1 ring-white/10 transition duration-500 group-hover:translate-x-1"
                }
              />
              <div
                className={
                  "relative z-10 aspect-square w-full overflow-hidden rounded-2xl " +
                  "bg-zinc-900 shadow-xl ring-1 ring-white/10"
                }
              >
                {pl.cover_url ? (
                  <img
                    src={pl.cover_url}
                    alt={pl.title}
                    className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-zinc-500">
                    <DiscIcon size={24} />
                  </div>
                )}
              </div>
            </div>
            <div className="truncate text-xs font-semibold text-zinc-100">{pl.title}</div>
            <div className="mt-0.5 truncate text-[11px] text-zinc-400">
              {pl.creator_name ?? ""}
              {pl.track_count > 0 ? ` · ${pl.track_count} 首` : ""}
            </div>
          </button>
        ),
      )}
    </div>
  );
}
