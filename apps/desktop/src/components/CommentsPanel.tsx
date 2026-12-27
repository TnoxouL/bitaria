import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Loader2, MessageSquare, Reply, ThumbsUp, Trash2, X } from "lucide-react";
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
  const [replyTo, setReplyTo] = useState<{ commentId: string; nickname: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [posting, setPosting] = useState<boolean>(false);
  const [floorMap, setFloorMap] = useState<Record<string, CommentFloorPage>>({});
  const [expandedFloors, setExpandedFloors] = useState<Record<string, boolean>>({});
  const [loadingFloors, setLoadingFloors] = useState<Record<string, boolean>>({});
  const [likingMap, setLikingMap] = useState<Record<string, boolean>>({});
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

  async function handleToggleLike(comment: CommentItem, parentCommentId?: string) {
    if (!target || likingMap[comment.comment_id]) {
      return;
    }
    const nextLiked = !Boolean(comment.liked);
    const delta = nextLiked ? 1 : -1;
    const applyPatch = (item: CommentItem, likedVal: boolean, countDelta: number): CommentItem => ({
      ...item,
      liked: likedVal,
      liked_count: Math.max(0, item.liked_count + countDelta),
    });

    setLikingMap((prev) => ({ ...prev, [comment.comment_id]: true }));
    if (parentCommentId) {
      setFloorMap((prev) => {
        const floor = prev[parentCommentId];
        if (!floor) return prev;
        return {
          ...prev,
          [parentCommentId]: {
            ...floor,
            comments: floor.comments.map((c) =>
              c.comment_id === comment.comment_id ? applyPatch(c, nextLiked, delta) : c,
            ),
          },
        };
      });
    } else {
      setComments((prev) =>
        prev.map((c) => (c.comment_id === comment.comment_id ? applyPatch(c, nextLiked, delta) : c)),
      );
    }

    try {
      await bitariaApi.commentLike(
        target.resourceType,
        target.resourceId,
        comment.comment_id,
        nextLiked,
      );
    } catch (error) {
      if (parentCommentId) {
        setFloorMap((prev) => {
          const floor = prev[parentCommentId];
          if (!floor) return prev;
          return {
            ...prev,
            [parentCommentId]: {
              ...floor,
              comments: floor.comments.map((c) =>
                c.comment_id === comment.comment_id ? applyPatch(c, !nextLiked, -delta) : c,
              ),
            },
          };
        });
      } else {
        setComments((prev) =>
          prev.map((c) =>
            c.comment_id === comment.comment_id ? applyPatch(c, !nextLiked, -delta) : c,
          ),
        );
      }
      onNotice(`点赞失败：${String(error)}`);
    } finally {
      setLikingMap((prev) => ({ ...prev, [comment.comment_id]: false }));
    }
  }

  async function handlePostComment() {
    if (target === null) return;
    const content = draft.trim();
    if (content === "" || posting) return;
    setPosting(true);
    try {
      if (replyTo !== null) {
        await bitariaApi.providerInvokeExtension("netease", "comment.reply", {
          resource_type: target.resourceType,
          resource_id: target.resourceId,
          comment_id: replyTo.commentId,
          content,
        });
        setReplyTo(null);
        onNotice("回复发表成功");
      } else {
        await bitariaApi.commentAdd(target.resourceType, target.resourceId, content);
        onNotice("评论发表成功");
      }
      setDraft("");
      loadedKeyRef.current = "";
      if (sort !== "latest") {
        setSort("latest");
      } else {
        await loadComments(target, "latest", 1, null, false);
      }
    } catch (err: unknown) {
      onNotice(`发表失败: ${String(err)}`);
    } finally {
      setPosting(false);
    }
  }

  async function handleDeleteComment(commentId: string) {
    if (target === null) return;
    try {
      await bitariaApi.providerInvokeExtension("netease", "comment.delete", {
        resource_type: target.resourceType,
        resource_id: target.resourceId,
        comment_id: commentId,
      });
      setComments((prev) => prev.filter((c) => c.comment_id !== commentId));
      setTotal((prev) => Math.max(0, prev - 1));
      setConfirmDeleteId(null);
      onNotice("已删除评论");
    } catch (err: unknown) {
      onNotice(`删除评论失败: ${String(err)}`);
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
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-6 py-3.5 text-xs">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="ba-accent-soft shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium">
              {resourceTypeLabel(target.resourceType)}
            </span>
            <span className="truncate text-sm font-semibold text-zinc-100">{target.title}</span>
          </div>
          <div className="mt-1 tabular-nums text-[11px] text-zinc-500">全部评论 · {total}</div>
        </div>
        <div className="flex shrink-0 gap-1 rounded-full border border-white/[0.08] bg-white/[0.04] p-0.5">
          {(["hot", "latest", "recommend"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setSort(mode)}
              className={`cursor-pointer rounded-full px-3 py-1 text-[11px] transition ${
                sort === mode
                  ? "ba-accent-solid font-medium"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              {mode === "hot" ? "最热" : mode === "latest" ? "最新" : "推荐"}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-2">
        {loading && comments.length === 0 && (
          <div className="py-10 text-center text-xs text-zinc-500">加载评论中...</div>
        )}
        {!loading && comments.length === 0 && (
          <div className="py-10 text-center text-xs text-zinc-500">暂无评论</div>
        )}
        <div className="divide-y divide-white/[0.06]">
          {comments.map((item) => {
            const floor = floorMap[item.comment_id];
            const isExpanded = Boolean(expandedFloors[item.comment_id]);
            const isFloorLoading = Boolean(loadingFloors[item.comment_id]);
            const floorTotal = floor ? Math.max(floor.total, item.reply_count) : item.reply_count;

            return (
              <div key={item.comment_id} className="py-4 text-xs">
                <div className="flex items-start gap-3">
                  <CommentAvatar url={item.avatar_url} name={item.nickname} sizeClass="h-10 w-10 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        style={{ color: "var(--ba-accent)" }}
                        className="truncate text-[12px] font-medium opacity-90"
                      >
                        {item.nickname}
                      </span>
                    </div>
                    <div className="mt-1.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-zinc-100">
                      {item.content}
                    </div>
                    <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-zinc-500">
                      <span className="tabular-nums">{formatCommentTime(item.time_ms)}</span>
                      <div className="flex items-center gap-3.5">
                        <button
                          type="button"
                          onClick={() =>
                            setReplyTo({ commentId: item.comment_id, nickname: item.nickname })
                          }
                          title="回复该评论"
                          className={
                            "inline-flex cursor-pointer items-center gap-1 " +
                            "text-zinc-400 transition hover:text-zinc-100"
                          }
                        >
                          <Reply className="h-3.5 w-3.5" />
                          <span>回复</span>
                        </button>
                        {confirmDeleteId === item.comment_id ? (
                          <button
                            type="button"
                            onClick={() => void handleDeleteComment(item.comment_id)}
                            className={
                              "cursor-pointer rounded bg-rose-500/20 px-2 py-0.5 " +
                              "text-rose-300 hover:bg-rose-500/30"
                            }
                          >
                            确认删除
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.comment_id)}
                            title="删除评论（仅限本人评论）"
                            className={
                              "inline-flex cursor-pointer items-center " +
                              "text-zinc-500 transition hover:text-rose-400"
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={Boolean(likingMap[item.comment_id])}
                          onClick={() => void handleToggleLike(item)}
                          title={item.liked ? "取消点赞" : "点赞"}
                          className={
                            "inline-flex cursor-pointer items-center gap-1 tabular-nums transition " +
                            (item.liked
                              ? "text-rose-400 hover:text-rose-300"
                              : "text-zinc-400 hover:text-zinc-100") +
                            " disabled:opacity-50"
                          }
                        >
                          <span>{item.liked_count > 0 ? item.liked_count : ""}</span>
                          <ThumbsUp className={`h-3.5 w-3.5 ${item.liked ? "fill-current" : ""}`} />
                        </button>
                        {item.reply_count > 0 && (
                          <button
                            type="button"
                            disabled={isFloorLoading && !isExpanded}
                            onClick={() => toggleFloor(item.comment_id)}
                            className={
                              "inline-flex cursor-pointer items-center gap-1 text-[11px] " +
                              "text-zinc-400 transition hover:text-zinc-100 disabled:opacity-50"
                            }
                          >
                            {isFloorLoading && !isExpanded ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <MessageSquare className="h-3.5 w-3.5" />
                            )}
                            <span className="tabular-nums">
                              {isExpanded ? `收起 (${floorTotal})` : `${item.reply_count}`}
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && floor !== undefined && (
                      <div className="mt-3 rounded-xl bg-white/[0.035] px-3.5 py-1">
                        {floor.comments.length === 0 ? (
                          <div className="py-2.5 text-[11px] text-zinc-500">暂无更多楼层回复</div>
                        ) : (
                          <div className="divide-y divide-white/[0.05]">
                            {floor.comments.map((reply) => (
                              <div key={reply.comment_id} className="flex items-start gap-2.5 py-2.5">
                                <CommentAvatar
                                  url={reply.avatar_url}
                                  name={reply.nickname}
                                  sizeClass="h-7 w-7 mt-0.5"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-[11px] font-medium text-zinc-300">
                                    {reply.nickname}
                                  </div>
                                  <div
                                    className={
                                      "mt-1 whitespace-pre-wrap break-words text-[12px] " +
                                      "leading-relaxed text-zinc-200"
                                    }
                                  >
                                    {reply.content}
                                  </div>
                                  <div
                                    className={
                                      "mt-1.5 flex items-center justify-between gap-2 " +
                                      "tabular-nums text-[10px] text-zinc-500"
                                    }
                                  >
                                    <span>{formatCommentTime(reply.time_ms)}</span>
                                    <button
                                      type="button"
                                      disabled={Boolean(likingMap[reply.comment_id])}
                                      onClick={() => void handleToggleLike(reply, item.comment_id)}
                                      title={reply.liked ? "取消点赞" : "点赞"}
                                      className={
                                        "inline-flex cursor-pointer items-center gap-1 transition " +
                                        (reply.liked
                                          ? "text-rose-400 hover:text-rose-300"
                                          : "text-zinc-400 hover:text-zinc-100") +
                                        " disabled:opacity-50"
                                      }
                                    >
                                      {reply.liked_count > 0 && <span>{reply.liked_count}</span>}
                                      <ThumbsUp className={`h-3 w-3 ${reply.liked ? "fill-current" : ""}`} />
                                    </button>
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
        </div>
        {hasMore && (
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadComments(target, sort, pageNo + 1, cursor, true)}
            className={
              "my-3 w-full cursor-pointer rounded-full border border-white/[0.08] bg-white/[0.04] py-2 " +
              "text-xs text-zinc-300 transition hover:bg-white/[0.08] disabled:opacity-40"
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
        className="shrink-0 border-t border-white/[0.06] bg-white/[0.02] px-6 py-3"
      >
        {replyTo !== null && (
          <div
            className={
              "mb-2 flex items-center justify-between rounded-lg " +
              "bg-white/[0.05] px-3 py-1 text-[11px] text-zinc-300"
            }
          >
            <span className="truncate">正在回复 @{replyTo.nickname}</span>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              className="ml-2 cursor-pointer text-zinc-400 hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}
        <div className="flex items-center gap-2.5">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={140}
            placeholder={replyTo ? `回复 @${replyTo.nickname}...` : "说点什么吧，回车发布..."}
            className={
              "min-w-0 flex-1 rounded-full border border-white/[0.08] bg-white/[0.05] " +
              "px-4 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none " +
              "transition focus:border-white/20 focus:bg-white/[0.08]"
            }
          />
          <button
            type="submit"
            disabled={posting || draft.trim() === ""}
            className={
              "ba-btn ba-accent-solid shrink-0 cursor-pointer rounded-full px-4 py-2 text-xs " +
              "font-medium disabled:opacity-40"
            }
          >
            {posting ? "发布中..." : "发布"}
          </button>
        </div>
      </form>
    </div>
  );
}
