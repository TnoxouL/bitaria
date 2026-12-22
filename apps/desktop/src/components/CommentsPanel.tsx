import { useCallback, useEffect, useRef, useState } from "react";
import { bitariaApi } from "../api";
import type {
  CommentFloorPage,
  CommentItem,
  CommentResourceType,
  CommentSortOrder,
} from "../types";

export interface CommentTarget {
  resourceType: CommentResourceType;
  resourceId: string;
  title: string;
}

interface CommentsPanelProps {
  target: CommentTarget | null;
  onNotice: (msg: string) => void;
}

function formatCommentTime(ms: number): string {
  if (ms <= 0) {
    return "";
  }
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function resourceTypeLabel(type: CommentResourceType): string {
  switch (type) {
    case "track":
      return "单曲";
    case "playlist":
      return "歌单";
    case "album":
      return "专辑";
    case "podcast":
      return "播客";
  }
}

export function CommentsPanel({ target, onNotice }: CommentsPanelProps) {
  const [sort, setSort] = useState<CommentSortOrder>("hot");
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [pageNo, setPageNo] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [draft, setDraft] = useState<string>("");
  const [posting, setPosting] = useState<boolean>(false);
  const [floorMap, setFloorMap] = useState<Record<string, CommentFloorPage>>({});
  const noticeRef = useRef(onNotice);
  noticeRef.current = onNotice;
  const loadedKeyRef = useRef<string>("");

  const loadComments = useCallback(
    async (
      nextTarget: CommentTarget,
      nextSort: CommentSortOrder,
      nextPage: number,
      nextCursor: string | null,
      append: boolean,
    ) => {
      setLoading(true);
      try {
        const page = await bitariaApi.commentList(
          nextTarget.resourceType,
          nextTarget.resourceId,
          nextSort,
          nextPage,
          20,
          nextCursor,
        );
        setComments((prev) => (append ? [...prev, ...page.comments] : page.comments));
        setTotal(page.total);
        setHasMore(page.has_more);
        setCursor(page.cursor);
        setPageNo(nextPage);
        if (!append) {
          setFloorMap({});
        }
      } catch (err: unknown) {
        noticeRef.current(`加载评论失败: ${String(err)}`);
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const targetType = target?.resourceType ?? "";
  const targetId = target?.resourceId ?? "";
  const targetTitle = target?.title ?? "";

  useEffect(() => {
    if (targetType === "" || targetId === "") {
      loadedKeyRef.current = "";
      setComments([]);
      setTotal(0);
      setHasMore(false);
      setCursor(null);
      setFloorMap({});
      return;
    }
    const key = `${targetType}:${targetId}:${sort}`;
    if (loadedKeyRef.current === key) {
      return;
    }
    loadedKeyRef.current = key;
    void loadComments(
      { resourceType: targetType as CommentResourceType, resourceId: targetId, title: targetTitle },
      sort,
      1,
      null,
      false,
    );
  }, [targetType, targetId, targetTitle, sort, loadComments]);

  async function loadFloor(commentId: string) {
    if (target === null) {
      return;
    }
    try {
      const floor = await bitariaApi.commentFloor(
        target.resourceType,
        target.resourceId,
        commentId,
        15,
        0,
      );
      setFloorMap((prev) => ({ ...prev, [commentId]: floor }));
    } catch (err: unknown) {
      onNotice(`加载楼层回复失败: ${String(err)}`);
    }
  }

  async function handlePostComment() {
    if (target === null) return;
    const content = draft.trim();
    if (content === "" || posting) return;
    setPosting(true);
    try {
      await bitariaApi.commentAdd(target.resourceType, target.resourceId, content);
      setDraft("");
      onNotice("评论发表成功");
      loadedKeyRef.current = "";
      if (sort !== "latest") {
        setSort("latest");
      } else {
        await loadComments(target, "latest", 1, null, false);
      }
    } catch (err: unknown) {
      onNotice(`发表评论失败: ${String(err)}`);
    } finally {
      setPosting(false);
    }
  }

  if (target === null) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-zinc-500">
        播放线上曲目或点击歌曲、歌单、专辑旁的“评论”按钮查看热评与楼层回复
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-white/8 px-4 py-2.5 text-xs">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-300">
              {resourceTypeLabel(target.resourceType)}
            </span>
            <span className="truncate font-medium text-zinc-100">{target.title}</span>
          </div>
          <div className="mt-0.5 tabular-nums text-[10px] text-zinc-500">共 {total} 条评论</div>
        </div>
        <div className="flex shrink-0 gap-1 rounded-lg border border-white/8 bg-zinc-900 p-0.5">
          {(["hot", "latest", "recommend"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setSort(mode)}
              className={`rounded-md px-2 py-1 text-[10px] transition ${
                sort === mode
                  ? "bg-sky-600 font-medium text-white"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {mode === "hot" ? "最热" : mode === "latest" ? "最新" : "推荐"}
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handlePostComment();
        }}
        className="border-b border-white/8 px-4 py-3"
      >
        <div className="flex items-end gap-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                void handlePostComment();
              }
            }}
            rows={2}
            maxLength={140}
            placeholder="写下你的听歌感受... (Ctrl+Enter 发送)"
            className={
              "min-w-0 flex-1 resize-none rounded-xl border border-white/10 bg-zinc-950 " +
              "px-3 py-2 text-xs text-zinc-100 outline-none focus:border-sky-500/50"
            }
          />
          <button
            type="submit"
            disabled={posting || draft.trim() === ""}
            className={
              "ba-btn shrink-0 cursor-pointer rounded-xl bg-sky-600 px-4 py-2 text-xs " +
              "font-medium text-white hover:bg-sky-500 disabled:opacity-40"
            }
          >
            {posting ? "发送中..." : "发表评论"}
          </button>
        </div>
      </form>

      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
        {loading && comments.length === 0 && (
          <div className="py-8 text-center text-xs text-zinc-500">加载评论中...</div>
        )}
        {!loading && comments.length === 0 && (
          <div className="py-8 text-center text-xs text-zinc-500">暂无评论</div>
        )}
        {comments.map((item) => {
          const floor = floorMap[item.comment_id];
          return (
            <div
              key={item.comment_id}
              className="rounded-xl border border-white/8 bg-zinc-900/60 p-3 text-xs"
            >
              <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                <div className="flex min-w-0 items-center gap-2">
                  {item.avatar_url && (
                    <img
                      src={item.avatar_url}
                      alt=""
                      className="h-5 w-5 shrink-0 rounded-full object-cover"
                    />
                  )}
                  <span className="truncate font-medium text-zinc-200">{item.nickname}</span>
                </div>
                <span className="shrink-0 tabular-nums text-[10px] text-zinc-500">
                  {formatCommentTime(item.time_ms)} · 赞 {item.liked_count}
                </span>
              </div>
              <div className="mt-2 whitespace-pre-wrap break-words leading-relaxed text-zinc-200">
                {item.content}
              </div>
              {item.reply_count > 0 && floor === undefined && (
                <button
                  type="button"
                  onClick={() => void loadFloor(item.comment_id)}
                  className="mt-2 text-[11px] text-sky-400 hover:text-sky-300 hover:underline"
                >
                  展开楼层回复 ({item.reply_count})
                </button>
              )}
              {floor !== undefined && (
                <div className="mt-2.5 space-y-1.5 border-l-2 border-sky-500/40 pl-2.5">
                  {floor.comments.map((reply) => (
                    <div key={reply.comment_id} className="text-[11px] leading-relaxed text-zinc-300">
                      <span className="font-medium text-zinc-400">{reply.nickname}: </span>
                      <span>{reply.content}</span>
                    </div>
                  ))}
                  {floor.comments.length === 0 && (
                    <div className="text-[11px] text-zinc-500">暂无更多楼层回复</div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {hasMore && (
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadComments(target, sort, pageNo + 1, cursor, true)}
            className={
              "w-full rounded-lg border border-white/10 bg-zinc-900 py-2 " +
              "text-xs text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-40"
            }
          >
            {loading ? "加载中..." : "加载更多评论"}
          </button>
        )}
      </div>
    </div>
  );
}
