import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AtSign,
  ChevronDown,
  ChevronUp,
  Hash,
  Loader2,
  Reply,
  Smile,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";
import { bitariaApi } from "../api";
import type {
  CommentFloorPage,
  CommentItem,
  CommentResourceType,
  CommentSortOrder,
} from "../types";
import {
  formatMobileCommentTime,
  getNcmEmojiUrl,
  NCM_EMOJIS,
  renderCommentRichText,
} from "../utils/commentRichText";

export interface CommentTarget {
  resourceType: CommentResourceType;
  resourceId: string;
  title: string;
}

interface SongNoteItem {
  id: string;
  text: string;
  cover_url: string | null;
  user_id: string;
  nickname: string;
  avatar_url: string | null;
  liked_count: number;
  time_ms: number;
}

interface HotTopicItem {
  id: string;
  title: string;
  participate_count: number;
  read_cnt?: string;
}

interface OfficialEmojiItem {
  code: string;
  name: string;
  url: string;
  vip?: boolean;
}

interface MentionUserHit {
  user_id: string;
  nickname: string;
  avatar_url: string | null;
}

interface CommentsPanelProps {
  target: CommentTarget | null;
  onNotice: (msg: string) => void;
  onOpenUserProfile?: (userId: string, hint?: { nickname?: string; avatar_url?: string | null }) => void;
  onSearchMention?: (nickname: string) => void;
}

function CommentAvatar({
  url,
  name,
  sizeClass,
  onClick,
}: {
  url: string | null;
  name: string;
  sizeClass: string;
  onClick?: () => void;
}) {
  const cls = `${sizeClass} shrink-0 rounded-full border border-white/10 object-cover ${
    onClick ? "cursor-pointer transition hover:brightness-110" : ""
  }`;
  if (url) {
    return <img src={url} alt="" loading="lazy" onClick={onClick} className={cls} />;
  }
  const initial = (name.trim()[0] ?? "?").toUpperCase();
  return (
    <div
      onClick={onClick}
      className={
        `${sizeClass} flex shrink-0 items-center justify-center rounded-full border ` +
        `border-white/10 bg-white/[0.08] text-[10px] font-semibold text-zinc-300 ` +
        (onClick ? "cursor-pointer" : "")
      }
    >
      {initial}
    </div>
  );
}

export function CommentsPanel({
  target,
  onNotice,
  onOpenUserProfile,
  onSearchMention,
}: CommentsPanelProps) {
  const [activeTab, setActiveTab] = useState<"comments" | "notes">("comments");
  const [sort, setSort] = useState<CommentSortOrder>("recommend");
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [pageNo, setPageNo] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [notes, setNotes] = useState<SongNoteItem[]>([]);
  const [notesLoading, setNotesLoading] = useState<boolean>(false);
  const [topics, setTopics] = useState<HotTopicItem[]>([]);
  const [officialEmojis, setOfficialEmojis] = useState<OfficialEmojiItem[]>([]);
  const [draft, setDraft] = useState<string>("");
  const [replyTo, setReplyTo] = useState<{ commentId: string; nickname: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [posting, setPosting] = useState<boolean>(false);
  const [emojiOpen, setEmojiOpen] = useState<boolean>(false);
  const [mentionOpen, setMentionOpen] = useState<boolean>(false);
  const [mentionQuery, setMentionQuery] = useState<string>("");
  const [mentionHits, setMentionHits] = useState<MentionUserHit[]>([]);
  const [topicOpen, setTopicOpen] = useState<boolean>(false);
  const [topicQuery, setTopicQuery] = useState<string>("");
  const [topicSearchHits, setTopicSearchHits] = useState<HotTopicItem[]>([]);
  const [floorMap, setFloorMap] = useState<Record<string, CommentFloorPage>>({});
  const [expandedFloors, setExpandedFloors] = useState<Record<string, boolean>>({});
  const [loadingFloors, setLoadingFloors] = useState<Record<string, boolean>>({});
  const [likingMap, setLikingMap] = useState<Record<string, boolean>>({});
  const noticeRef = useRef(onNotice);
  noticeRef.current = onNotice;
  const loadedKeyRef = useRef<string>("");
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const emojiMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const em of officialEmojis) {
      map.set(em.code, em.url);
    }
    return map;
  }, [officialEmojis]);

  useEffect(() => {
    let cancelled = false;
    void (
      bitariaApi.providerInvokeExtension("netease", "catalog.hot_topics", { limit: 20 }) as Promise<{
        topics?: HotTopicItem[];
      }>
    )
      .then((res) => {
        if (cancelled || !Array.isArray(res?.topics) || res.topics.length === 0) return;
        const valid = res.topics.filter((t) => Boolean(t?.title?.trim()));
        if (valid.length > 0) setTopics(valid);
      })
      .catch(() => {});
    void (
      bitariaApi.providerInvokeExtension("netease", "catalog.emojis", {}) as Promise<{
        emojis?: OfficialEmojiItem[];
      }>
    )
      .then((res) => {
        if (cancelled || !Array.isArray(res?.emojis) || res.emojis.length === 0) return;
        setOfficialEmojis(res.emojis);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const q = topicQuery.trim();
    if (!topicOpen || q === "") {
      setTopicSearchHits([]);
      return undefined;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (
        bitariaApi.providerInvokeExtension("netease", "catalog.search_topics", {
          keyword: q,
          limit: 15,
        }) as Promise<{ topics?: HotTopicItem[] }>
      )
        .then((res) => {
          if (!cancelled && Array.isArray(res?.topics)) {
            setTopicSearchHits(res.topics);
          }
        })
        .catch(() => {
          if (!cancelled) setTopicSearchHits([]);
        });
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [topicOpen, topicQuery]);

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
        }
      } catch (err: unknown) {
        noticeRef.current(`加载评论失败: ${String(err)}`);
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (target === null) {
      loadedKeyRef.current = "";
      setComments([]);
      setTotal(0);
      setHasMore(false);
      setCursor(null);
      setNotes([]);
      return;
    }
    const key = `${target.resourceType}:${target.resourceId}:${sort}`;
    if (loadedKeyRef.current === key) return;
    loadedKeyRef.current = key;
    void loadComments(target, sort, 1, null, false);
  }, [target, sort, loadComments]);

  useEffect(() => {
    if (activeTab !== "notes" || target === null || target.resourceType !== "track") return;
    let cancelled = false;
    setNotesLoading(true);
    void (
      bitariaApi.providerInvokeExtension("netease", "catalog.song_notes", {
        track_id: target.resourceId,
        limit: 20,
      }) as Promise<{ notes?: SongNoteItem[] }>
    )
      .then((res) => {
        if (!cancelled) setNotes(Array.isArray(res?.notes) ? res.notes : []);
      })
      .catch(() => {
        if (!cancelled) setNotes([]);
      })
      .finally(() => {
        if (!cancelled) setNotesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, target]);

  useEffect(() => {
    if (activeTab !== "comments" || !hasMore || loading || target === null) return undefined;
    const node = sentinelRef.current;
    if (!node) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void loadComments(target, sort, pageNo + 1, cursor, true);
        }
      },
      { rootMargin: "180px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [activeTab, hasMore, loading, target, sort, pageNo, cursor, loadComments]);

  useEffect(() => {
    const q = mentionQuery.trim();
    if (!mentionOpen || q === "") {
      setMentionHits([]);
      return undefined;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (
        bitariaApi.providerInvokeExtension("netease", "catalog.search_users", {
          keyword: q,
          limit: 8,
          offset: 0,
        }) as Promise<{ users?: MentionUserHit[] }>
      )
        .then((res) => {
          if (!cancelled) setMentionHits(Array.isArray(res?.users) ? res.users : []);
        })
        .catch(() => {
          if (!cancelled) setMentionHits([]);
        });
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mentionOpen, mentionQuery]);

  async function loadFloor(parentCommentId: string, timeMs: number | null, append: boolean) {
    if (target === null) return;
    setLoadingFloors((prev) => ({ ...prev, [parentCommentId]: true }));
    try {
      const page = await bitariaApi.commentFloor(
        target.resourceType,
        target.resourceId,
        parentCommentId,
        20,
        timeMs ?? 0,
      );
      setFloorMap((prev) => {
        const existing = prev[parentCommentId];
        if (append && existing) {
          return {
            ...prev,
            [parentCommentId]: {
              ...page,
              comments: [...existing.comments, ...page.comments],
            },
          };
        }
        return { ...prev, [parentCommentId]: page };
      });
      setExpandedFloors((prev) => ({ ...prev, [parentCommentId]: true }));
    } catch (err: unknown) {
      onNotice(`加载楼层回复失败: ${String(err)}`);
    } finally {
      setLoadingFloors((prev) => ({ ...prev, [parentCommentId]: false }));
    }
  }

  function toggleFloor(parentCommentId: string) {
    if (expandedFloors[parentCommentId]) {
      setExpandedFloors((prev) => ({ ...prev, [parentCommentId]: false }));
      return;
    }
    if (floorMap[parentCommentId]) {
      setExpandedFloors((prev) => ({ ...prev, [parentCommentId]: true }));
      return;
    }
    void loadFloor(parentCommentId, null, false);
  }

  async function handleToggleLike(comment: CommentItem, parentCommentId?: string) {
    if (target === null || likingMap[comment.comment_id]) return;
    const nextLiked = !comment.liked;
    const delta = nextLiked ? 1 : -1;
    setLikingMap((prev) => ({ ...prev, [comment.comment_id]: true }));
    const applyPatch = (c: CommentItem, liked: boolean, diff: number): CommentItem => ({
      ...c,
      liked,
      liked_count: Math.max(0, c.liked_count + diff),
    });
    const updateList = (liked: boolean, diff: number) => {
      if (parentCommentId) {
        setFloorMap((prev) => {
          const floor = prev[parentCommentId];
          if (!floor) return prev;
          return {
            ...prev,
            [parentCommentId]: {
              ...floor,
              comments: floor.comments.map((c) =>
                c.comment_id === comment.comment_id ? applyPatch(c, liked, diff) : c,
              ),
            },
          };
        });
      } else {
        setComments((prev) =>
          prev.map((c) => (c.comment_id === comment.comment_id ? applyPatch(c, liked, diff) : c)),
        );
      }
    };
    updateList(nextLiked, delta);
    try {
      await bitariaApi.commentLike(
        target.resourceType,
        target.resourceId,
        comment.comment_id,
        nextLiked,
      );
    } catch (error) {
      updateList(!nextLiked, -delta);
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
      setEmojiOpen(false);
      setMentionOpen(false);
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

  function insertIntoDraft(snippet: string) {
    setDraft((prev) => `${prev}${snippet}`);
    inputRef.current?.focus();
  }

  if (target === null) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-zinc-500">
        播放线上曲目或点击歌曲、歌单、专辑旁的“评论”按钮查看热评与云村笔记
      </div>
    );
  }

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <div className="flex items-center justify-between gap-4 border-b border-white/[0.06] px-2 py-3">
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={() => setActiveTab("comments")}
            className={`relative cursor-pointer pb-1 text-sm font-semibold transition ${
              activeTab === "comments" ? "text-white" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            评论
            {activeTab === "comments" && (
              <span className="absolute inset-x-1 -bottom-0.5 h-[2.5px] rounded-full bg-rose-500" />
            )}
          </button>
          {target.resourceType === "track" && (
            <button
              type="button"
              onClick={() => setActiveTab("notes")}
              className={`relative cursor-pointer pb-1 text-sm font-semibold transition ${
                activeTab === "notes" ? "text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              笔记
              {activeTab === "notes" && (
                <span className="absolute inset-x-1 -bottom-0.5 h-[2.5px] rounded-full bg-rose-500" />
              )}
            </button>
          )}
        </div>

        {activeTab === "comments" && (
          <div className="flex shrink-0 items-center gap-4 text-xs">
            {(["recommend", "hot", "latest"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setSort(mode)}
                className={`cursor-pointer transition ${
                  sort === mode ? "font-semibold text-white" : "text-zinc-500 hover:text-zinc-200"
                }`}
              >
                {mode === "recommend" ? "推荐" : mode === "hot" ? "最热" : "最新"}
              </button>
            ))}
          </div>
        )}
      </div>

      {activeTab === "comments" ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          <div className="pb-1 pt-2 text-xs font-medium text-zinc-400">评论 ({total})</div>
          {loading && comments.length === 0 && (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>加载评论中...</span>
            </div>
          )}
          {!loading && comments.length === 0 && (
            <div className="py-12 text-center text-xs text-zinc-500">暂无评论，来抢个沙发吧</div>
          )}

          <div className="divide-y divide-white/[0.05]">
            {comments.map((item) => {
              const floor = floorMap[item.comment_id];
              const isExpanded = Boolean(expandedFloors[item.comment_id]);
              const isFloorLoading = Boolean(loadingFloors[item.comment_id]);
              const floorTotal = floor ? Math.max(floor.total, item.reply_count) : item.reply_count;
              const openUser = () => {
                if (item.user_id > 0) {
                  onOpenUserProfile?.(String(item.user_id), {
                    nickname: item.nickname,
                    avatar_url: item.avatar_url,
                  });
                }
              };

              return (
                <div key={item.comment_id} className="group py-4 text-xs">
                  <div className="flex items-start gap-3">
                    <CommentAvatar
                      url={item.avatar_url}
                      name={item.nickname}
                      sizeClass="h-9 w-9 mt-0.5"
                      onClick={openUser}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={openUser}
                              className={
                                "cursor-pointer truncate text-[13px] font-medium text-zinc-200 " +
                                "hover:text-white hover:underline"
                              }
                            >
                              {item.nickname}
                            </button>
                            {item.vip_icon_url && (
                              <img
                                src={item.vip_icon_url}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="h-3.5 w-auto object-contain"
                              />
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-500">
                            <span className="tabular-nums">{formatMobileCommentTime(item.time_ms)}</span>
                            {item.ip_location && <span>{item.ip_location}</span>}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-3 pt-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              setReplyTo({ commentId: item.comment_id, nickname: item.nickname })
                            }
                            title="回复"
                            className={
                              "cursor-pointer text-zinc-500 opacity-0 transition " +
                              "hover:text-zinc-100 group-hover:opacity-100"
                            }
                          >
                            <Reply className="h-3.5 w-3.5" />
                          </button>
                          {confirmDeleteId === item.comment_id ? (
                            <button
                              type="button"
                              onClick={() => void handleDeleteComment(item.comment_id)}
                              className="cursor-pointer rounded bg-rose-500/20 px-2 py-0.5 text-[11px] text-rose-300"
                            >
                              确认删
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.comment_id)}
                              title="删除（仅本人评论）"
                              className={
                                "cursor-pointer text-zinc-500 opacity-0 transition " +
                                "hover:text-rose-400 group-hover:opacity-100"
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={Boolean(likingMap[item.comment_id])}
                            onClick={() => void handleToggleLike(item)}
                            className={
                              "inline-flex cursor-pointer items-center gap-1 text-[12px] tabular-nums transition " +
                              (item.liked ? "text-rose-400" : "text-zinc-400 hover:text-zinc-100")
                            }
                          >
                            {item.liked_count > 0 && <span>{item.liked_count}</span>}
                            <ThumbsUp className={`h-3.5 w-3.5 ${item.liked ? "fill-current" : ""}`} />
                          </button>
                        </div>
                      </div>

                      <div className="mt-2 whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-zinc-100">
                        {renderCommentRichText(
                          item.content,
                          (nick) => onSearchMention?.(nick),
                          (topic) => insertIntoDraft(` #${topic}# `),
                          emojiMap,
                        )}
                      </div>

                      {item.be_replied && (
                        <div className="mt-2 border-l-2 border-white/15 pl-2.5 text-[12px] text-zinc-400">
                          <span className="font-medium text-sky-400">@{item.be_replied.nickname}</span>
                          <span>：{item.be_replied.content}</span>
                        </div>
                      )}

                      {item.reply_count > 0 && (
                        <button
                          type="button"
                          disabled={isFloorLoading && !isExpanded}
                          onClick={() => toggleFloor(item.comment_id)}
                          className={
                            "mt-2.5 inline-flex cursor-pointer items-center gap-1.5 " +
                            "text-[11.5px] text-sky-400/90 hover:text-sky-300"
                          }
                        >
                          <span className="h-[1px] w-4 bg-white/15" />
                          {isFloorLoading && !isExpanded ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : null}
                          <span>{isExpanded ? `收起回复 (${floorTotal})` : `展开${item.reply_count}条回复`}</span>
                          {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                        </button>
                      )}

                      {isExpanded && floor !== undefined && (
                        <div className="mt-2.5 rounded-xl bg-white/[0.03] px-3 py-1">
                          <div className="divide-y divide-white/[0.05]">
                            {floor.comments.map((reply) => (
                              <div key={reply.comment_id} className="flex items-start gap-2.5 py-2.5">
                                <CommentAvatar
                                  url={reply.avatar_url}
                                  name={reply.nickname}
                                  sizeClass="h-6 w-6 mt-0.5"
                                  onClick={() => {
                                    if (reply.user_id > 0) {
                                      onOpenUserProfile?.(String(reply.user_id), {
                                        nickname: reply.nickname,
                                        avatar_url: reply.avatar_url,
                                      });
                                    }
                                  }}
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="truncate text-[11.5px] font-medium text-zinc-300">
                                      {reply.nickname}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={Boolean(likingMap[reply.comment_id])}
                                      onClick={() => void handleToggleLike(reply, item.comment_id)}
                                      className={`inline-flex cursor-pointer items-center gap-1 text-[11px] ${
                                        reply.liked ? "text-rose-400" : "text-zinc-500 hover:text-zinc-200"
                                      }`}
                                    >
                                      {reply.liked_count > 0 && <span>{reply.liked_count}</span>}
                                      <ThumbsUp className={`h-3 w-3 ${reply.liked ? "fill-current" : ""}`} />
                                    </button>
                                  </div>
                                  <div className="mt-1 whitespace-pre-wrap break-words text-[12.5px] text-zinc-200">
                                    {renderCommentRichText(
                                      reply.content,
                                      (nick) => onSearchMention?.(nick),
                                      (topic) => insertIntoDraft(` #${topic}# `),
                                      emojiMap,
                                    )}
                                  </div>
                                  <div className="mt-1 text-[10px] text-zinc-500">
                                    {formatMobileCommentTime(reply.time_ms)}
                                    {reply.ip_location ? ` · ${reply.ip_location}` : ""}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                          {floor.has_more && floor.next_time_ms !== null && (
                            <button
                              type="button"
                              disabled={isFloorLoading}
                              onClick={() => void loadFloor(item.comment_id, floor.next_time_ms, true)}
                              className="py-1.5 text-[11px] text-sky-400 hover:underline disabled:opacity-40"
                            >
                              {isFloorLoading ? "加载中..." : "查看更多回复"}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div ref={sentinelRef} className="flex h-10 items-center justify-center text-[11px] text-zinc-500">
            {loading && comments.length > 0 ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                正在自动加载更多评论...
              </span>
            ) : !hasMore && comments.length > 0 ? (
              <span>已加载全部评论</span>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {notesLoading ? (
            <div className="flex items-center justify-center gap-2 py-14 text-xs text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>加载相关云村笔记...</span>
            </div>
          ) : notes.length === 0 ? (
            <div className="py-14 text-center text-xs text-zinc-500">这首歌暂无公开云村笔记</div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {notes.map((note) => (
                <div key={note.id} className="overflow-hidden rounded-2xl bg-white/[0.03] p-3 text-xs">
                  {note.cover_url && (
                    <img
                      src={note.cover_url}
                      alt=""
                      loading="lazy"
                      className="mb-2.5 h-36 w-full rounded-xl object-cover"
                    />
                  )}
                  <p className="line-clamp-3 text-[12.5px] leading-relaxed text-zinc-100">
                    {renderCommentRichText(note.text, (nick) => onSearchMention?.(nick))}
                  </p>
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                    <button
                      type="button"
                      onClick={() =>
                        note.user_id &&
                        onOpenUserProfile?.(note.user_id, {
                          nickname: note.nickname,
                          avatar_url: note.avatar_url,
                        })
                      }
                      className="flex min-w-0 cursor-pointer items-center gap-1.5 hover:text-white"
                    >
                      <CommentAvatar url={note.avatar_url} name={note.nickname} sizeClass="h-5 w-5" />
                      <span className="truncate">{note.nickname || "云村用户"}</span>
                    </button>
                    <span className="inline-flex shrink-0 items-center gap-1 tabular-nums text-zinc-500">
                      <ThumbsUp className="h-3 w-3" />
                      {note.liked_count}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="shrink-0 px-2 pb-1 pt-2">
        {topics.length > 0 && (
          <div className="mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => {
                setTopicOpen((v) => !v);
                setEmojiOpen(false);
                setMentionOpen(false);
              }}
              className={
                "shrink-0 cursor-pointer rounded-full bg-white/[0.08] px-2.5 py-0.5 " +
                "font-medium text-zinc-200 transition hover:bg-white/[0.14]"
              }
            >
              # 话题 ›
            </button>
            {topics.slice(0, 8).map((topic) => (
              <button
                key={topic.id || topic.title}
                type="button"
                onClick={() => insertIntoDraft(` #${topic.title}# `)}
                className={
                  "shrink-0 cursor-pointer rounded-full bg-white/[0.06] px-2.5 py-0.5 " +
                  "text-zinc-300 transition hover:bg-white/[0.12] hover:text-white"
                }
              >
                # {topic.title}
              </button>
            ))}
          </div>
        )}

        {replyTo !== null && (
          <div
            className={
              "mb-1.5 flex items-center justify-between rounded-lg " +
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

        <div className="relative">
          {emojiOpen && (
            <div
              className={
                "absolute bottom-full right-14 z-40 mb-1.5 w-[340px] rounded-2xl border " +
                "border-white/10 bg-zinc-950/95 p-3 shadow-[0_8px_24px_rgba(15,23,42,0.14)] backdrop-blur-2xl"
              }
            >
              <div className="mb-2 text-[11px] font-medium text-zinc-400">小黄脸表情</div>
              <div className="grid max-h-56 grid-cols-7 gap-1.5 overflow-y-auto pr-1">
                {(officialEmojis.length > 0
                  ? officialEmojis
                  : NCM_EMOJIS.map((em) => ({
                      code: em.code,
                      name: em.code.slice(1, -1),
                      url: getNcmEmojiUrl(em.id),
                    }))
                ).map((em) => (
                  <button
                    key={em.code}
                    type="button"
                    title={em.code}
                    onClick={() => insertIntoDraft(em.code)}
                    className={
                      "flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl " +
                      "transition hover:scale-110 hover:bg-white/10"
                    }
                  >
                    <img
                      src={em.url}
                      alt={em.code}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="h-6 w-6 object-contain"
                    />
                  </button>
                ))}
              </div>
            </div>
          )}

          {mentionOpen && (
            <div
              className={
                "absolute bottom-full right-8 z-40 mb-1.5 w-64 rounded-2xl border border-white/10 " +
                "bg-zinc-950/95 p-2.5 text-xs shadow-[0_8px_24px_rgba(15,23,42,0.14)] backdrop-blur-2xl"
              }
            >
              <input
                type="text"
                autoFocus
                value={mentionQuery}
                onChange={(e) => setMentionQuery(e.target.value)}
                placeholder="输入昵称 @ 提及用户..."
                className="mb-2 w-full rounded-lg bg-white/[0.07] px-2.5 py-1.5 text-xs text-zinc-100 outline-none"
              />
              <div className="max-h-44 space-y-0.5 overflow-y-auto">
                {mentionHits.length === 0 ? (
                  <div className="py-2 text-center text-[11px] text-zinc-500">
                    {mentionQuery.trim() ? "未找到用户" : "输入关键词搜索用户"}
                  </div>
                ) : (
                  mentionHits.map((u) => (
                    <button
                      key={u.user_id}
                      type="button"
                      onClick={() => {
                        insertIntoDraft(`@${u.nickname} `);
                        setMentionOpen(false);
                        setMentionQuery("");
                      }}
                      className={
                        "flex w-full cursor-pointer items-center gap-2 rounded-lg " +
                        "px-2 py-1.5 text-left hover:bg-white/10"
                      }
                    >
                      <CommentAvatar url={u.avatar_url} name={u.nickname} sizeClass="h-5 w-5" />
                      <span className="truncate text-zinc-200">{u.nickname}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {topicOpen && (
            <div
              className={
                "absolute bottom-full right-2 z-40 mb-1.5 w-80 rounded-2xl border border-white/10 " +
                "bg-zinc-950/95 p-3 text-xs shadow-[0_8px_24px_rgba(15,23,42,0.14)] backdrop-blur-2xl"
              }
            >
              <div className="mb-2 text-[11px] font-medium text-zinc-400">推荐话题</div>
              <input
                type="text"
                autoFocus
                value={topicQuery}
                onChange={(e) => setTopicQuery(e.target.value)}
                placeholder="输入话题关键词搜索..."
                className="mb-2 w-full rounded-lg bg-white/[0.07] px-2.5 py-1.5 text-xs text-zinc-100 outline-none"
              />
              <div className="max-h-56 space-y-0.5 overflow-y-auto">
                {(topicQuery.trim() ? topicSearchHits : topics).length === 0 ? (
                  <div className="py-3 text-center text-[11px] text-zinc-500">
                    {topicQuery.trim() ? "未找到相关话题" : "暂无推荐话题"}
                  </div>
                ) : (
                  (topicQuery.trim() ? topicSearchHits : topics).map((tp) => (
                    <button
                      key={tp.id || tp.title}
                      type="button"
                      onClick={() => {
                        insertIntoDraft(` #${tp.title}# `);
                        setTopicOpen(false);
                        setTopicQuery("");
                      }}
                      className={
                        "flex w-full cursor-pointer items-center justify-between gap-2 " +
                        "rounded-lg px-2 py-1.5 text-left hover:bg-white/10"
                      }
                    >
                      <span className="truncate font-medium text-zinc-100"># {tp.title}</span>
                      {tp.read_cnt ? (
                        <span className="shrink-0 text-[10px] text-zinc-500">{tp.read_cnt}</span>
                      ) : tp.participate_count > 0 ? (
                        <span className="shrink-0 text-[10px] text-zinc-500">
                          {tp.participate_count}参与
                        </span>
                      ) : null}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handlePostComment();
            }}
            className={
              "flex items-center gap-1.5 rounded-full border border-white/[0.08] " +
              "bg-white/[0.05] py-1 pl-4 pr-1.5 shadow-sm backdrop-blur-xl transition " +
              "focus-within:border-white/20 focus-within:bg-white/[0.08]"
            }
          >
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={140}
              placeholder={replyTo ? `回复 @${replyTo.nickname}...` : "评论为舟，载Ta入星途..."}
              className={
                "min-w-0 flex-1 bg-transparent py-1.5 text-xs text-zinc-100 " +
                "placeholder:text-zinc-500 outline-none"
              }
            />
            <button
              type="button"
              onClick={() => {
                setEmojiOpen((v) => !v);
                setMentionOpen(false);
                setTopicOpen(false);
              }}
              title="小黄脸表情"
              className={
                "flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center " +
                "rounded-full text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
              }
            >
              <Smile className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setMentionOpen((v) => !v);
                setEmojiOpen(false);
                setTopicOpen(false);
              }}
              title="@ 提及用户"
              className={
                "flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center " +
                "rounded-full text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
              }
            >
              <AtSign className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setTopicOpen((v) => !v);
                setEmojiOpen(false);
                setMentionOpen(false);
              }}
              title="选择或搜索推荐话题"
              className={
                "flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center " +
                "rounded-full text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
              }
            >
              <Hash className="h-4 w-4" />
            </button>
            <button
              type="submit"
              disabled={posting || draft.trim() === ""}
              className={
                "ba-btn ba-accent-solid shrink-0 cursor-pointer rounded-full " +
                "px-4 py-1.5 text-xs font-medium disabled:opacity-40"
              }
            >
              {posting ? "发送中" : "发送"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
