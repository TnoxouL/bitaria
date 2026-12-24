import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Loader2, MessageSquare, ThumbsUp } from "lucide-react";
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

function CommentAvatar({
  url,
  name,
  sizeClass,
}: {
  url: string | null;
  name: string;
  sizeClass: string;
}) {
  if (url) {
    return (
      <img
        src={url}
        alt=""
        loading="lazy"
        className={`${sizeClass} shrink-0 rounded-full border border-white/10 object-cover`}
      />
    );
  }
  const initial = (name.trim()[0] ?? "?").toUpperCase();
  return (
    <div
      className={
        `${sizeClass} flex shrink-0 items-center justify-center rounded-full border ` +
        "border-white/10 bg-white/[0.08] text-[10px] font-semibold text-zinc-300"
      }
    >
      {initial}
    </div>
  );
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
  const [expandedFloors, setExpandedFloors] = useState<Record<string, boolean>>({});
  const [loadingFloors, setLoadingFloors] = useState<Record<string, boolean>>({});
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
          setExpandedFloors({});
          setLoadingFloors({});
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
      setExpandedFloors({});
      setLoadingFloors({});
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

  async function loadFloor(commentId: string, append = false) {
    if (target === null) {
      return;
    }
    const existing = floorMap[commentId];
    if (!append && existing !== undefined) {
      setExpandedFloors((prev) => ({ ...prev, [commentId]: true }));
      return;
    }
    const timeCursor = append ? (existing?.next_time_ms ?? 0) : 0;
    setLoadingFloors((prev) => ({ ...prev, [commentId]: true }));
    try {
      const floor = await bitariaApi.commentFloor(
        target.resourceType,
        target.resourceId,
        commentId,
        15,
        timeCursor,
      );
      setFloorMap((prev) => {
        if (!append || !prev[commentId]) {
          return { ...prev, [commentId]: floor };
        }
        const seen = new Set(prev[commentId].comments.map((c) => c.comment_id));
        const merged = [
          ...prev[commentId].comments,
          ...floor.comments.filter((c) => !seen.has(c.comment_id)),
        ];
        return {
          ...prev,
          [commentId]: {
            ...floor,
            comments: merged,
          },
        };
      });
      setExpandedFloors((prev) => ({ ...prev, [commentId]: true }));
    } catch (err: unknown) {
      onNotice(`加载楼层回复失败: ${String(err)}`);
    } finally {
      setLoadingFloors((prev) => ({ ...prev, [commentId]: false }));
    }
  }

  function toggleFloor(commentId: string) {
    if (expandedFloors[commentId]) {
      setExpandedFloors((prev) => ({ ...prev, [commentId]: false }));
      return;
    }
    void loadFloor(commentId, false);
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
      <div className="flex items-center justify-between gap-3 border-b border-white/8 px-5 py-3 text-xs">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="ba-accent-soft shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium">
              {resourceTypeLabel(target.resourceType)}
            </span>
            <span className="truncate text-sm font-semibold text-zinc-100">{target.title}</span>
          </div>
          <div className="mt-0.5 tabular-nums text-[11px] text-zinc-500">共 {total} 条评论</div>
        </div>
        <div className="flex shrink-0 gap-1 rounded-lg border border-white/8 bg-zinc-900 p-0.5">
          {(["hot", "latest", "recommend"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setSort(mode)}
              className={`cursor-pointer rounded-md px-2.5 py-1 text-[11px] transition ${
                sort === mode
                  ? "ba-accent-solid font-medium"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {mode === "hot" ? "最热" : mode === "latest" ? "最新" : "推荐"}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
        {loading && comments.length === 0 && (
          <div className="py-8 text-center text-xs text-zinc-500">加载评论中...</div>
        )}
        {!loading && comments.length === 0 && (
          <div className="py-8 text-center text-xs text-zinc-500">暂无评论</div>
        )}
        {comments.map((item) => {
          const floor = floorMap[item.comment_id];
          const isExpanded = Boolean(expandedFloors[item.comment_id]);
          const isFloorLoading = Boolean(loadingFloors[item.comment_id]);
          const floorTotal = floor ? Math.max(floor.total, item.reply_count) : item.reply_count;

          return (
            <div
              key={item.comment_id}
              className="rounded-xl border border-white/8 bg-zinc-900/60 p-3.5 text-xs"
            >
              <div className="flex items-start gap-2.5">
                <CommentAvatar url={item.avatar_url} name={item.nickname} sizeClass="h-8 w-8 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate font-medium text-zinc-200">{item.nickname}</span>
                    <div className="flex shrink-0 items-center gap-2.5 tabular-nums text-[10px] text-zinc-500">
                      <span>{formatCommentTime(item.time_ms)}</span>
                      <span className="inline-flex items-center gap-1">
                        <ThumbsUp className="h-3 w-3" />
                        <span>{item.liked_count}</span>
                      </span>
                    </div>
                  </div>
                  <div className="mt-1.5 whitespace-pre-wrap break-words leading-relaxed text-zinc-200">
                    {item.content}
                  </div>

                  {item.reply_count > 0 && (
                    <div className="mt-2.5 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isFloorLoading && !isExpanded}
                        onClick={() => toggleFloor(item.comment_id)}
                        className={
                          "inline-flex cursor-pointer items-center gap-1.5 rounded-full " +
                          "bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-zinc-300 " +
                          "transition hover:bg-white/[0.10] hover:text-white disabled:opacity-50"
                        }
                      >
                        {isFloorLoading && !isExpanded ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <MessageSquare className="h-3 w-3 opacity-80" />
                        )}
                        <span>
                          {isExpanded ? `收起回复 (${floorTotal})` : `展开回复 (${item.reply_count})`}
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="h-3 w-3 opacity-75" />
                        ) : (
                          <ChevronDown className="h-3 w-3 opacity-75" />
                        )}
                      </button>
                    </div>
                  )}

                  {isExpanded && floor !== undefined && (
                    <div
                      className={
                        "mt-2.5 rounded-xl border border-white/[0.06] bg-black/25 px-3 py-1"
                      }
                    >
                      {floor.comments.length === 0 ? (
                        <div className="py-2.5 text-[11px] text-zinc-500">暂无更多楼层回复</div>
                      ) : (
                        <div className="divide-y divide-white/[0.05]">
                          {floor.comments.map((reply) => (
                            <div key={reply.comment_id} className="flex items-start gap-2.5 py-2.5">
                              <CommentAvatar
                                url={reply.avatar_url}
                                name={reply.nickname}
                                sizeClass="h-6 w-6 mt-0.5"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                  <span className="truncate font-medium text-zinc-300">
                                    {reply.nickname}
                                  </span>
                                  <div
                                    className={
                                      "flex shrink-0 items-center gap-2 tabular-nums " +
                                      "text-[10px] text-zinc-500"
                                    }
                                  >
                                    <span>{formatCommentTime(reply.time_ms)}</span>
                                    {reply.liked_count > 0 && (
                                      <span className="inline-flex items-center gap-0.5">
                                        <ThumbsUp className="h-2.5 w-2.5" />
                                        <span>{reply.liked_count}</span>
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <div
                                  className={
                                    "mt-1 whitespace-pre-wrap break-words text-[11px] " +
                                    "leading-relaxed text-zinc-300"
                                  }
                                >
                                  {reply.content}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {(floor.has_more || floor.comments.length > 3) && (
                        <div
                          className={
                            "flex items-center justify-between border-t " +
                            "border-white/[0.05] py-2 text-[11px]"
                          }
                        >
                          {floor.has_more ? (
                            <button
                              type="button"
                              disabled={isFloorLoading}
                              onClick={() => void loadFloor(item.comment_id, true)}
                              style={{ color: "var(--ba-accent)" }}
                              className={
                                "inline-flex cursor-pointer items-center gap-1 " +
                                "hover:underline disabled:opacity-50"
                              }
                            >
                              {isFloorLoading && <Loader2 className="h-3 w-3 animate-spin" />}
                              <span>
                                {isFloorLoading
                                  ? "加载更多回复..."
                                  : `查看更多回复（已显示 ${floor.comments.length} / ${floorTotal}）`}
                              </span>
                            </button>
                          ) : (
                            <span className="text-[10px] text-zinc-500">
                              共 {floor.comments.length} 条回复
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleFloor(item.comment_id)}
                            className={
                              "inline-flex cursor-pointer items-center gap-0.5 " +
                              "text-zinc-400 hover:text-zinc-200"
                            }
                          >
                            <span>收起</span>
                            <ChevronUp className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        {hasMore && (
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadComments(target, sort, pageNo + 1, cursor, true)}
            className={
              "w-full cursor-pointer rounded-lg border border-white/10 bg-zinc-900 py-2 " +
              "text-xs text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-40"
            }
          >
            {loading ? "加载中..." : "加载更多评论"}
          </button>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handlePostComment();
        }}
        className="shrink-0 border-t border-white/8 px-5 py-3"
      >
        <div className="flex items-center gap-2.5">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={140}
            placeholder="写下你的听歌感受，回车发送..."
            className={
              "min-w-0 flex-1 rounded-xl border border-white/10 bg-zinc-950 " +
              "px-3.5 py-2 text-xs text-zinc-100 outline-none focus:border-white/25"
            }
          />
          <button
            type="submit"
            disabled={posting || draft.trim() === ""}
            className={
              "ba-btn ba-accent-solid shrink-0 cursor-pointer rounded-xl px-4 py-2 text-xs " +
              "font-medium disabled:opacity-40"
            }
          >
            {posting ? "发送中..." : "发表评论"}
          </button>
        </div>
      </form>
    </div>
  );
}
