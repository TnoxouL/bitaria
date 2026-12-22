import type { LyricBundle } from "../types.ts";

export interface SyncedLyricWord {
  startMs: number;
  durationMs: number;
  endMs: number;
  text: string;
}

export interface SyncedLyricLine {
  startMs: number;
  durationMs: number | null;
  endMs: number | null;
  text: string;
  translation: string | null;
  romanization: string | null;
  words: SyncedLyricWord[];
}

export interface SyncedLyricTimeline {
  mode: "yrc" | "lrc";
  lines: SyncedLyricLine[];
}

export interface ActiveLyricCursor {
  lineIndex: number;
  wordIndex: number;
  wordProgress: number;
}

interface TimedTextLine {
  startMs: number;
  text: string;
  order: number;
}

const ALIGN_TOLERANCE_MS = 200;
const LRC_LINE_REGEX = /^\s*((?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]\s*)+)(.*)$/;
const LRC_TAG_REGEX = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const LRC_OFFSET_REGEX = /^\s*\[offset:\s*([+-]?\d+)\s*\]\s*$/i;
const YRC_LINE_REGEX = /^\s*\[(\d+),(\d+)\](.*)$/;
const YRC_WORD_REGEX = /\((\d+),(\d+),(\d+)\)/g;

function parseLrcTimestampMs(minStr: string, secStr: string, fracStr: string | undefined): number {
  const minutes = Number.parseInt(minStr, 10);
  const seconds = Number.parseInt(secStr, 10);
  const fracMs =
    fracStr !== undefined && fracStr !== ""
      ? Number.parseInt(fracStr.padEnd(3, "0").slice(0, 3), 10)
      : 0;
  return (minutes * 60 + seconds) * 1000 + fracMs;
}

function parseLrcTimedLines(raw: string | null | undefined): TimedTextLine[] {
  if (typeof raw !== "string" || raw.trim() === "") {
    return [];
  }
  const lines = raw.split(/\r?\n/);
  let offsetMs = 0;
  for (const line of lines) {
    const offsetMatch = LRC_OFFSET_REGEX.exec(line);
    if (offsetMatch !== null) {
      const parsed = Number.parseInt(offsetMatch[1], 10);
      if (Number.isFinite(parsed)) {
        offsetMs = parsed;
      }
      break;
    }
  }

  const out: TimedTextLine[] = [];
  let order = 0;
  for (const line of lines) {
    const lineMatch = LRC_LINE_REGEX.exec(line);
    if (lineMatch === null) {
      continue;
    }
    const text = lineMatch[2].trim();
    if (text === "") {
      continue;
    }
    LRC_TAG_REGEX.lastIndex = 0;
    let tagMatch = LRC_TAG_REGEX.exec(lineMatch[1]);
    while (tagMatch !== null) {
      const rawMs = parseLrcTimestampMs(tagMatch[1], tagMatch[2], tagMatch[3]);
      const startMs = Math.max(0, rawMs - offsetMs);
      out.push({ startMs, text, order });
      order += 1;
      tagMatch = LRC_TAG_REGEX.exec(lineMatch[1]);
    }
  }

  out.sort((a, b) => (a.startMs !== b.startMs ? a.startMs - b.startMs : a.order - b.order));
  return out;
}

function parseAuxiliaryTimedLines(raw: string | null | undefined): TimedTextLine[] {
  if (typeof raw !== "string" || raw.trim() === "") {
    return [];
  }
  const lrcLines = parseLrcTimedLines(raw);
  if (lrcLines.length > 0) {
    return lrcLines;
  }

  const out: TimedTextLine[] = [];
  let order = 0;
  for (const line of raw.split(/\r?\n/)) {
    const match = YRC_LINE_REGEX.exec(line);
    if (match === null) {
      continue;
    }
    const startMs = Number.parseInt(match[1], 10);
    const cleaned = match[3].replace(YRC_WORD_REGEX, "").trim();
    if (cleaned !== "") {
      out.push({ startMs, text: cleaned, order });
      order += 1;
    }
  }
  out.sort((a, b) => (a.startMs !== b.startMs ? a.startMs - b.startMs : a.order - b.order));
  return out;
}

function alignAuxiliaryField(
  lines: SyncedLyricLine[],
  auxRaw: string | null | undefined,
  field: "translation" | "romanization",
): void {
  const auxLines = parseAuxiliaryTimedLines(auxRaw);
  if (lines.length === 0 || auxLines.length === 0) {
    return;
  }

  const auxUsed = new Array<boolean>(auxLines.length).fill(false);
  const exactBuckets = new Map<number, number[]>();
  for (let j = 0; j < auxLines.length; j += 1) {
    const ts = auxLines[j].startMs;
    const bucket = exactBuckets.get(ts);
    if (bucket !== undefined) {
      bucket.push(j);
    } else {
      exactBuckets.set(ts, [j]);
    }
  }

  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i][field] !== null) {
      continue;
    }
    const bucket = exactBuckets.get(lines[i].startMs);
    if (bucket !== undefined && bucket.length > 0) {
      const auxIdx = bucket.shift() as number;
      auxUsed[auxIdx] = true;
      lines[i][field] = auxLines[auxIdx].text;
    }
  }

  const candidates: Array<{ lineIdx: number; auxIdx: number; diff: number }> = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i][field] !== null) {
      continue;
    }
    for (let j = 0; j < auxLines.length; j += 1) {
      if (auxUsed[j]) {
        continue;
      }
      const diff = Math.abs(lines[i].startMs - auxLines[j].startMs);
      if (diff <= ALIGN_TOLERANCE_MS) {
        candidates.push({ lineIdx: i, auxIdx: j, diff });
      }
    }
  }

  candidates.sort((a, b) =>
    a.diff !== b.diff ? a.diff - b.diff : a.lineIdx !== b.lineIdx ? a.lineIdx - b.lineIdx : a.auxIdx - b.auxIdx,
  );

  for (const cand of candidates) {
    if (lines[cand.lineIdx][field] === null && !auxUsed[cand.auxIdx]) {
      auxUsed[cand.auxIdx] = true;
      lines[cand.lineIdx][field] = auxLines[cand.auxIdx].text;
    }
  }
}

export function parseYrcLines(
  raw: string | null | undefined,
  translatedRaw?: string | null,
  romanizedRaw?: string | null,
): SyncedLyricLine[] {
  if (typeof raw !== "string" || raw.trim() === "") {
    return [];
  }
  const parsed: Array<{ line: SyncedLyricLine; order: number }> = [];
  let order = 0;

  for (const rawLine of raw.split(/\r?\n/)) {
    const match = YRC_LINE_REGEX.exec(rawLine);
    if (match === null) {
      continue;
    }
    const startMs = Number.parseInt(match[1], 10);
    const durationMs = Number.parseInt(match[2], 10);
    const endMs = startMs + durationMs;
    const rest = match[3];

    const tokenMatches: Array<{ startMs: number; durationMs: number; endIndex: number; startIndex: number }> = [];
    YRC_WORD_REGEX.lastIndex = 0;
    let wm = YRC_WORD_REGEX.exec(rest);
    while (wm !== null) {
      tokenMatches.push({
        startMs: Number.parseInt(wm[1], 10),
        durationMs: Number.parseInt(wm[2], 10),
        startIndex: wm.index,
        endIndex: wm.index + wm[0].length,
      });
      wm = YRC_WORD_REGEX.exec(rest);
    }

    const words: SyncedLyricWord[] = [];
    for (let k = 0; k < tokenMatches.length; k += 1) {
      const cur = tokenMatches[k];
      const nextStart = k + 1 < tokenMatches.length ? tokenMatches[k + 1].startIndex : rest.length;
      const wordText = rest.slice(cur.endIndex, nextStart);
      if (wordText === "") {
        continue;
      }
      words.push({
        startMs: cur.startMs,
        durationMs: cur.durationMs,
        endMs: cur.startMs + cur.durationMs,
        text: wordText,
      });
    }

    const text = words.length > 0 ? words.map((w) => w.text).join("") : rest.trim();
    if (text.trim() === "") {
      continue;
    }
    parsed.push({
      line: {
        startMs,
        durationMs,
        endMs,
        text,
        translation: null,
        romanization: null,
        words,
      },
      order,
    });
    order += 1;
  }

  parsed.sort((a, b) =>
    a.line.startMs !== b.line.startMs ? a.line.startMs - b.line.startMs : a.order - b.order,
  );
  const lines = parsed.map((item) => item.line);
  alignAuxiliaryField(lines, translatedRaw, "translation");
  alignAuxiliaryField(lines, romanizedRaw, "romanization");
  return lines;
}

export function parseLrcLines(
  raw: string | null | undefined,
  translatedRaw?: string | null,
  romanizedRaw?: string | null,
): SyncedLyricLine[] {
  const timed = parseLrcTimedLines(raw);
  const lines: SyncedLyricLine[] = timed.map((item) => ({
    startMs: item.startMs,
    durationMs: null,
    endMs: null,
    text: item.text,
    translation: null,
    romanization: null,
    words: [],
  }));
  alignAuxiliaryField(lines, translatedRaw, "translation");
  alignAuxiliaryField(lines, romanizedRaw, "romanization");
  return lines;
}

export function parseLyricBundle(
  bundle: Partial<LyricBundle> | null | undefined,
): SyncedLyricTimeline {
  if (bundle === null || bundle === undefined || typeof bundle !== "object") {
    return { mode: "lrc", lines: [] };
  }
  const originalLrc = typeof bundle.original_lrc === "string" ? bundle.original_lrc : "";
  const translatedLrc = typeof bundle.translated_lrc === "string" ? bundle.translated_lrc : null;
  const romanizedLrc = typeof bundle.romanized_lrc === "string" ? bundle.romanized_lrc : null;
  const wordByWordYrc =
    typeof bundle.word_by_word_yrc === "string" ? bundle.word_by_word_yrc : null;
  const wordTranslatedLrc =
    typeof bundle.word_translated_lrc === "string" ? bundle.word_translated_lrc : null;

  if (wordByWordYrc !== null && wordByWordYrc.trim() !== "") {
    const yrcLines = parseYrcLines(
      wordByWordYrc,
      wordTranslatedLrc ?? translatedLrc,
      romanizedLrc,
    );
    if (yrcLines.length > 0 && wordTranslatedLrc !== null && translatedLrc !== null) {
      alignAuxiliaryField(yrcLines, translatedLrc, "translation");
    }
    if (yrcLines.length > 0) {
      return { mode: "yrc", lines: yrcLines };
    }
  }
  const lrcLines = parseLrcLines(
    originalLrc,
    translatedLrc ?? wordTranslatedLrc,
    romanizedLrc,
  );
  return { mode: "lrc", lines: lrcLines };
}

export function findActiveLyricCursor(
  timeline: SyncedLyricTimeline | null | undefined,
  positionMs: number,
): ActiveLyricCursor {
  if (timeline === null || timeline === undefined || !Array.isArray(timeline.lines)) {
    return { lineIndex: -1, wordIndex: -1, wordProgress: 0 };
  }
  const lines = timeline.lines;
  if (lines.length === 0 || !Number.isFinite(positionMs) || positionMs < lines[0].startMs) {
    return { lineIndex: -1, wordIndex: -1, wordProgress: 0 };
  }

  let lo = 0;
  let hi = lines.length - 1;
  let lineIndex = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].startMs <= positionMs) {
      lineIndex = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const words = lines[lineIndex].words;
  if (words.length === 0 || positionMs < words[0].startMs) {
    return { lineIndex, wordIndex: -1, wordProgress: 0 };
  }

  let wLo = 0;
  let wHi = words.length - 1;
  let wordIndex = 0;
  while (wLo <= wHi) {
    const wMid = (wLo + wHi) >> 1;
    if (words[wMid].startMs <= positionMs) {
      wordIndex = wMid;
      wLo = wMid + 1;
    } else {
      wHi = wMid - 1;
    }
  }

  const activeWord = words[wordIndex];
  let wordProgress = 1;
  if (activeWord.durationMs > 0 && positionMs < activeWord.endMs) {
    wordProgress = Math.min(
      1,
      Math.max(0, (positionMs - activeWord.startMs) / activeWord.durationMs),
    );
  }

  return { lineIndex, wordIndex, wordProgress };
}
