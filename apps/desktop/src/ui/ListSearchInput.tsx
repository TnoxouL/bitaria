import { Search, X } from "lucide-react";

interface ListSearchInputProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  matchedCount?: number;
  totalCount?: number;
  className?: string;
}

export function ListSearchInput({
  value,
  onChange,
  placeholder = "搜索歌曲、歌手或专辑...",
  matchedCount,
  totalCount,
  className = "",
}: ListSearchInputProps) {
  const hasQuery = value.trim().length > 0;
  return (
    <div
      className={
        "flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.06] " +
        "px-3 py-1 text-xs text-zinc-200 transition focus-within:border-white/25 " +
        `focus-within:bg-white/[0.10] ${className}`
      }
    >
      <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-36 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 outline-none sm:w-44"
      />
      {hasQuery && matchedCount !== undefined && totalCount !== undefined && (
        <span className="shrink-0 font-mono text-[10px] text-zinc-400">
          {matchedCount}/{totalCount}
        </span>
      )}
      {hasQuery && (
        <button
          type="button"
          onClick={() => onChange("")}
          title="清空搜索"
          className={
            "flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center " +
            "rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"
          }
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}
