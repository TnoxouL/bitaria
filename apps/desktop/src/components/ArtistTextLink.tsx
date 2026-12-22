import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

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
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current !== null &&
        !menuRef.current.contains(target) &&
        btnRef.current !== null &&
        !btnRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onScroll = () => setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScroll, true);
    };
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
    <span className="inline-block max-w-full align-bottom">
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (selectable.length === 1) {
            onSelectArtist(selectable[0].id);
            return;
          }
          if (!open && btnRef.current) {
            const rect = btnRef.current.getBoundingClientRect();
            const left = Math.min(rect.left, window.innerWidth - 210);
            const top = Math.min(rect.bottom + 6, window.innerHeight - 160);
            setPos({ left: Math.max(8, left), top });
          }
          setOpen((v) => !v);
        }}
        className={`max-w-full truncate text-left hover:underline ${className}`}
      >
        {label}
      </button>

      {open &&
        selectable.length > 1 &&
        createPortal(
          <div
            ref={menuRef}
            onClick={(e) => e.stopPropagation()}
            style={{ left: pos.left, top: pos.top }}
            className={
              "fixed z-[95] min-w-[168px] max-w-[240px] rounded-2xl border border-white/12 " +
              "bg-[var(--ba-bg-elevated)]/96 p-1.5 text-xs shadow-2xl backdrop-blur-2xl"
            }
          >
            {selectable.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  onSelectArtist(item.id);
                }}
                className={
                  "block w-full truncate rounded-xl px-3 py-2 text-left " +
                  "text-[var(--ba-text-primary)] hover:bg-white/[0.1]"
                }
              >
                {item.name}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </span>
  );
}
