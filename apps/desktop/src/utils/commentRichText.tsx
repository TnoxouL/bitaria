import type { ReactNode } from "react";

export interface NcmEmojiDef {
  code: string;
  id?: string;
  fallback: string;
}

export const NCM_EMOJIS: NcmEmojiDef[] = [
  { code: "[大笑]", id: "86", fallback: "😄" },
  { code: "[可爱]", id: "85", fallback: "😊" },
  { code: "[憨笑]", id: "359", fallback: "😁" },
  { code: "[色]", id: "95", fallback: "😍" },
  { code: "[亲亲]", id: "363", fallback: "😘" },
  { code: "[惊恐]", id: "96", fallback: "😱" },
  { code: "[流泪]", id: "356", fallback: "😢" },
  { code: "[大哭]", id: "357", fallback: "😭" },
  { code: "[害羞]", id: "362", fallback: "😳" },
  { code: "[撇嘴]", id: "353", fallback: "😒" },
  { code: "[吐舌]", id: "361", fallback: "😜" },
  { code: "[怒]", id: "341", fallback: "😠" },
  { code: "[生气]", id: "341", fallback: "😤" },
  { code: "[奸笑]", id: "343", fallback: "😏" },
  { code: "[汗]", id: "342", fallback: "😅" },
  { code: "[痛苦]", id: "344", fallback: "😣" },
  { code: "[惊恐]", id: "96", fallback: "😨" },
  { code: "[拜拜]", id: "346", fallback: "👋" },
  { code: "[晕]", id: "348", fallback: "😵" },
  { code: "[哀伤]", id: "355", fallback: "😔" },
  { code: "[皱眉]", id: "352", fallback: "😟" },
  { code: "[鬼脸]", id: "360", fallback: "😝" },
  { code: "[口罩]", id: "351", fallback: "😷" },
  { code: "[发呆]", id: "349", fallback: "😶" },
  { code: "[开心]", id: "350", fallback: "😃" },
  { code: "[星星]", id: "309", fallback: "⭐" },
  { code: "[爱心]", id: "34", fallback: "❤️" },
  { code: "[心碎]", id: "35", fallback: "💔" },
  { code: "[强]", id: "13", fallback: "👍" },
  { code: "[赞]", id: "13", fallback: "👍" },
  { code: "[鼓掌]", id: "476", fallback: "👏" },
  { code: "[耶]", id: "479", fallback: "✌️" },
  { code: "[狗头]", fallback: "🐶" },
  { code: "[笑哭]", fallback: "😂" },
  { code: "[裂开]", fallback: "🫠" },
  { code: "[捂脸]", fallback: "🤦" },
  { code: "[吃瓜]", fallback: "🍉" },
  { code: "[星星眼]", fallback: "🤩" },
  { code: "[欣赏音乐]", fallback: "🎧" },
  { code: "[听歌]", fallback: "🎵" },
];

const EMOJI_LOOKUP = new Map<string, NcmEmojiDef>(NCM_EMOJIS.map((e) => [e.code, e]));

export function getNcmEmojiUrl(id: string): string {
  return `https://s1.music.126.net/style/web2/emt/emoji_${id}.png`;
}

export function formatMobileCommentTime(ms: number): string {
  if (ms <= 0) return "";
  const d = new Date(ms);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const isSameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isSameDay) return hhmm;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate();
  if (isYesterday) return `昨天 ${hhmm}`;
  if (d.getFullYear() === now.getFullYear()) {
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const TOKEN_RE = /(\[[^[\]\s]{1,10}\]|@[^\s@#：:]{1,24}|#[^#\n]{1,30}#)/g;

export function renderCommentRichText(
  text: string,
  onMentionClick?: (nickname: string) => void,
  onTopicClick?: (topic: string) => void,
): ReactNode[] {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;
  TOKEN_RE.lastIndex = 0;

  while ((match = TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("[") && token.endsWith("]")) {
      const def = EMOJI_LOOKUP.get(token);
      if (def?.id) {
        parts.push(
          <img
            key={`em-${keyIdx++}`}
            src={getNcmEmojiUrl(def.id)}
            alt={def.fallback}
            title={token}
            onError={(e) => {
              const span = document.createElement("span");
              span.textContent = def.fallback;
              e.currentTarget.replaceWith(span);
            }}
            className="mx-0.5 inline-block h-[18px] w-[18px] align-text-bottom"
          />,
        );
      } else if (def) {
        parts.push(
          <span key={`em-${keyIdx++}`} title={token} className="mx-0.5 inline-block">
            {def.fallback}
          </span>,
        );
      } else {
        parts.push(token);
      }
    } else if (token.startsWith("@")) {
      const nick = token.slice(1);
      parts.push(
        <button
          key={`at-${keyIdx++}`}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onMentionClick?.(nick);
          }}
          className="cursor-pointer font-medium text-sky-400 hover:underline"
        >
          {token}
        </button>,
      );
    } else if (token.startsWith("#") && token.endsWith("#")) {
      const topic = token.slice(1, -1);
      parts.push(
        <button
          key={`tp-${keyIdx++}`}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onTopicClick?.(topic);
          }}
          className="cursor-pointer font-medium text-sky-400 hover:underline"
        >
          {token}
        </button>,
      );
    } else {
      parts.push(token);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}
