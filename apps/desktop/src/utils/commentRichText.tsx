import type { ReactNode } from "react";

export interface NcmEmojiDef {
  code: string;
  id: string;
}

export const NCM_EMOJIS: NcmEmojiDef[] = [
  { code: "[大笑]", id: "86" },
  { code: "[可爱]", id: "85" },
  { code: "[憨笑]", id: "359" },
  { code: "[色]", id: "95" },
  { code: "[亲亲]", id: "363" },
  { code: "[惊恐]", id: "96" },
  { code: "[流泪]", id: "356" },
  { code: "[亲]", id: "362" },
  { code: "[呆]", id: "352" },
  { code: "[哀伤]", id: "342" },
  { code: "[呲牙]", id: "343" },
  { code: "[吐舌]", id: "348" },
  { code: "[撇嘴]", id: "353" },
  { code: "[怒]", id: "361" },
  { code: "[奸笑]", id: "341" },
  { code: "[汗]", id: "97" },
  { code: "[痛苦]", id: "346" },
  { code: "[惶恐]", id: "354" },
  { code: "[生病]", id: "350" },
  { code: "[口罩]", id: "351" },
  { code: "[大哭]", id: "357" },
  { code: "[晕]", id: "355" },
  { code: "[发怒]", id: "115" },
  { code: "[开心]", id: "360" },
  { code: "[鬼脸]", id: "94" },
  { code: "[皱眉]", id: "87" },
  { code: "[流感]", id: "358" },
  { code: "[爱心]", id: "33" },
  { code: "[心碎]", id: "34" },
  { code: "[钟情]", id: "303" },
  { code: "[星星]", id: "309" },
  { code: "[生气]", id: "314" },
  { code: "[便便]", id: "89" },
  { code: "[强]", id: "13" },
  { code: "[弱]", id: "372" },
  { code: "[拜]", id: "14" },
  { code: "[牵手]", id: "379" },
  { code: "[跳舞]", id: "380" },
  { code: "[禁止]", id: "374" },
  { code: "[这边]", id: "262" },
  { code: "[爱意]", id: "106" },
  { code: "[示爱]", id: "376" },
  { code: "[嘴唇]", id: "367" },
  { code: "[狗]", id: "81" },
  { code: "[猫]", id: "78" },
  { code: "[猪]", id: "100" },
  { code: "[兔子]", id: "459" },
  { code: "[小鸡]", id: "450" },
  { code: "[公鸡]", id: "461" },
  { code: "[幽灵]", id: "116" },
  { code: "[圣诞]", id: "411" },
  { code: "[外星]", id: "101" },
  { code: "[钻石]", id: "52" },
  { code: "[礼物]", id: "107" },
  { code: "[男孩]", id: "0" },
  { code: "[女孩]", id: "1" },
  { code: "[蛋糕]", id: "337" },
  { code: "[18]", id: "186" },
  { code: "[圈]", id: "312" },
  { code: "[叉]", id: "313" },
];

const EMOJI_LOOKUP = new Map<string, NcmEmojiDef>(NCM_EMOJIS.map((e) => [e.code, e]));

export function getNcmEmojiUrl(id: string): string {
  return `https://music.163.com/st/webplayer/public/assets/img/common/emt/emoji_${id}.webp`;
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
  dynamicEmojiMap?: ReadonlyMap<string, string>,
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
      const dynamicUrl = dynamicEmojiMap?.get(token);
      const def = EMOJI_LOOKUP.get(token);
      const imgUrl = dynamicUrl ?? (def ? getNcmEmojiUrl(def.id) : null);
      if (imgUrl) {
        parts.push(
          <img
            key={`em-${keyIdx++}`}
            src={imgUrl}
            alt={token}
            title={token}
            referrerPolicy="no-referrer"
            className="mx-0.5 inline-block h-[18px] w-[18px] align-text-bottom"
          />,
        );
      } else {
        parts.push(token);
      }
    } else if (token.startsWith("@")) {
      const nickname = token.slice(1);
      parts.push(
        <button
          key={`at-${keyIdx++}`}
          type="button"
          onClick={() => onMentionClick?.(nickname)}
          className="cursor-pointer font-medium text-sky-400 hover:underline"
        >
          {token}
        </button>,
      );
    } else if (token.startsWith("#") && token.endsWith("#") && token.length > 2) {
      const topic = token.slice(1, -1);
      parts.push(
        <button
          key={`tp-${keyIdx++}`}
          type="button"
          onClick={() => onTopicClick?.(topic)}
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
