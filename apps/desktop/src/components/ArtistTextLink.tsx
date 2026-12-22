import { useEffect, useRef, useState } from "react";

interface ArtistTextLinkProps {
  artists: string[];
  artistIds: string[];
  className?: string;
  onSelectArtist?: (artistId: string) => void;
}

export function ArtistTextLink({
  artists,
  artistIds,
  className = "",
  onSelectArtist,
}: ArtistTextLinkProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  const pairs = artists
    .map((name, i) => ({ name, id: artistIds[i] ?? "" }))
    .filter((p) => p.name.trim() !== "");
  const selectable = pairs.filter((p) => p.id !== "");
  const label = pairs.map((p) => p.name).join(" / ") || "未知艺人";

  if (!onSelectArtist || selectable.length === 0) {
    return <span className={`truncate ${className}`}>{label}</span>;
  }

  return (
    <span ref={rootRef} className="relative inline-block max-w-full align-bottom">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (selectable.length === 1) {
            onSelectArtist(selectable[0].id);
          } else {
            setOpen((v) => !v);
          }
        }}
        className={`max-w-full truncate text-left hover:underline ${className}`}
      >
        {label}
      </button>

      {open && selectable.length > 1 && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={
            "absolute left-0 top-full z-50 mt-1.5 min-w-[168px] max-w-[240px] rounded-xl " +
            "border border-white/12 bg-zinc-950/96 p-1.5 text-xs shadow-2xl backdrop-blur-xl"
          }
        >
          <div className="px-2 py-1 text-[10px] text-zinc-500">选择要查看的歌手</div>
          {selectable.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setOpen(false);
                onSelectArtist(item.id);
              }}
              className={
                "block w-full truncate rounded-lg px-2.5 py-1.5 text-left " +
                "text-zinc-200 hover:bg-white/[0.1] hover:text-white"
              }
            >
              {item.name}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
