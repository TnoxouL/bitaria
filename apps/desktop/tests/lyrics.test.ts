import assert from "node:assert/strict";
import test from "node:test";
import type { LyricBundle } from "../src/types.ts";
import {
  findActiveLyricCursor,
  parseLrcLines,
  parseLyricBundle,
  parseYrcLines,
} from "../src/utils/lyrics.ts";

test("parseLyricBundle parses YRC words with translation and romanization alignment", () => {
  const bundle: LyricBundle = {
    original_lrc: "[00:00.00]Fallback Line",
    translated_lrc: "[00:00.00]备用翻译",
    romanized_lrc: "[00:01.00]he-lo wa-ru-do\n[00:03.50]bi-ta-ri-a",
    word_by_word_yrc: [
      '{"t":0,"c":[{"tx":"作词: Test"}]}',
      "[1000,1500](1000,500,0)Hello (1500,1000,0)World",
      "[3505,1200](3505,600,0)Bit(4105,600,0)Aria",
    ].join("\n"),
    word_translated_lrc: "[00:01.000]你好世界\n[00:03.500]比特咏叹",
  };

  const timeline = parseLyricBundle(bundle);
  assert.equal(timeline.mode, "yrc");
  assert.equal(timeline.lines.length, 2);

  const line0 = timeline.lines[0];
  assert.equal(line0.startMs, 1000);
  assert.equal(line0.durationMs, 1500);
  assert.equal(line0.endMs, 2500);
  assert.equal(line0.text, "Hello World");
  assert.equal(line0.translation, "你好世界");
  assert.equal(line0.romanization, "he-lo wa-ru-do");
  assert.deepEqual(line0.words, [
    { startMs: 1000, durationMs: 500, endMs: 1500, text: "Hello " },
    { startMs: 1500, durationMs: 1000, endMs: 2500, text: "World" },
  ]);

  const line1 = timeline.lines[1];
  assert.equal(line1.startMs, 3505);
  assert.equal(line1.text, "BitAria");
  assert.equal(line1.translation, "比特咏叹");
  assert.equal(line1.romanization, "bi-ta-ri-a");
});

test("findActiveLyricCursor performs binary search with word progress bounds", () => {
  const timeline = parseLyricBundle({
    original_lrc: "",
    translated_lrc: null,
    romanized_lrc: null,
    word_by_word_yrc: [
      "[1000,1200](1000,400,0)First (1400,800,0)Line",
      "[3000,1000](3200,0,0)Instant (3200,800,0)End",
    ].join("\n"),
    word_translated_lrc: null,
  });

  assert.deepEqual(findActiveLyricCursor(timeline, 500), {
    lineIndex: -1,
    wordIndex: -1,
    wordProgress: 0,
  });

  assert.deepEqual(findActiveLyricCursor(timeline, 1200), {
    lineIndex: 0,
    wordIndex: 0,
    wordProgress: 0.5,
  });

  assert.deepEqual(findActiveLyricCursor(timeline, 1800), {
    lineIndex: 0,
    wordIndex: 1,
    wordProgress: 0.5,
  });

  assert.deepEqual(findActiveLyricCursor(timeline, 2600), {
    lineIndex: 0,
    wordIndex: 1,
    wordProgress: 1,
  });

  assert.deepEqual(findActiveLyricCursor(timeline, 3100), {
    lineIndex: 1,
    wordIndex: -1,
    wordProgress: 0,
  });

  assert.deepEqual(findActiveLyricCursor(timeline, 3600), {
    lineIndex: 1,
    wordIndex: 1,
    wordProgress: 0.5,
  });

  assert.deepEqual(findActiveLyricCursor(timeline, 9999), {
    lineIndex: 1,
    wordIndex: 1,
    wordProgress: 1,
  });
});

test("parseLrcLines expands multi-timestamp lines, sorts chronologically, and aligns auxiliaries", () => {
  const lrc = [
    "[ti:Song Title]",
    "[ar:Artist Name]",
    "[00:30.500]Late Line",
    "[00:05.00][00:20.25]Chorus Line",
    "[00:10.00]   ",
  ].join("\n");
  const trans = "[00:05.00][00:20.25]副歌行\n[00:30.50]晚到的行";
  const roma = "[00:05.00]ko-ra-su\n[00:20.250]ko-ra-su";

  const lines = parseLrcLines(lrc, trans, roma);
  assert.equal(lines.length, 3);
  assert.deepEqual(
    lines.map((line) => ({
      startMs: line.startMs,
      text: line.text,
      translation: line.translation,
      romanization: line.romanization,
    })),
    [
      {
        startMs: 5000,
        text: "Chorus Line",
        translation: "副歌行",
        romanization: "ko-ra-su",
      },
      {
        startMs: 20250,
        text: "Chorus Line",
        translation: "副歌行",
        romanization: "ko-ra-su",
      },
      {
        startMs: 30500,
        text: "Late Line",
        translation: "晚到的行",
        romanization: null,
      },
    ],
  );

  const timeline = { mode: "lrc" as const, lines };
  assert.deepEqual(findActiveLyricCursor(timeline, 4999), {
    lineIndex: -1,
    wordIndex: -1,
    wordProgress: 0,
  });
  assert.deepEqual(findActiveLyricCursor(timeline, 20250), {
    lineIndex: 1,
    wordIndex: -1,
    wordProgress: 0,
  });
  assert.deepEqual(findActiveLyricCursor(timeline, 60000), {
    lineIndex: 2,
    wordIndex: -1,
    wordProgress: 0,
  });
});

test("parseLrcLines respects [offset] tag and handles empty or malformed inputs", () => {
  assert.deepEqual(parseLrcLines(""), []);
  assert.deepEqual(parseYrcLines("not valid yrc\n[bad,data]text"), []);
  assert.deepEqual(parseLyricBundle(null), { mode: "lrc", lines: [] });

  const emptyTimeline = parseLyricBundle(undefined);
  assert.deepEqual(findActiveLyricCursor(emptyTimeline, 1000), {
    lineIndex: -1,
    wordIndex: -1,
    wordProgress: 0,
  });

  const withOffset = parseLrcLines("[offset:500]\n[00:00.30]Early\n[00:02.00]Second");
  assert.equal(withOffset[0].startMs, 0);
  assert.equal(withOffset[1].startMs, 1500);

  const fallbackTimeline = parseLyricBundle({
    original_lrc: "[00:01.00]Plain LRC",
    translated_lrc: "[00:01.00]普通翻译",
    romanized_lrc: null,
    word_by_word_yrc: "malformed-yrc-payload",
    word_translated_lrc: null,
  });
  assert.equal(fallbackTimeline.mode, "lrc");
  assert.equal(fallbackTimeline.lines.length, 1);
  assert.equal(fallbackTimeline.lines[0].translation, "普通翻译");
});

test("parseLyricBundle fills missing ytlrc lines from translated_lrc without overwriting ytlrc", () => {
  const timeline = parseLyricBundle({
    original_lrc: "[00:01.00]Line 1\n[00:04.00]Line 2",
    translated_lrc: "[00:01.00]标准翻译1\n[00:04.00]标准翻译2",
    romanized_lrc: null,
    word_by_word_yrc: "[1000,1000](1000,1000,0)Line 1\n[4000,1000](4000,1000,0)Line 2",
    word_translated_lrc: "[00:01.000]逐字翻译1",
  });
  assert.equal(timeline.mode, "yrc");
  assert.equal(timeline.lines[0].translation, "逐字翻译1");
  assert.equal(timeline.lines[1].translation, "标准翻译2");
});

test("lyrics parsers safely handle partial, null, and undefined runtime payloads", () => {
  assert.deepEqual(parseLrcLines(null), []);
  assert.deepEqual(parseLrcLines(undefined), []);
  assert.deepEqual(parseYrcLines(null), []);
  assert.deepEqual(parseYrcLines(undefined), []);

  assert.deepEqual(parseLyricBundle({}), { mode: "lrc", lines: [] });
  assert.deepEqual(
    parseLyricBundle({
      original_lrc: undefined,
      word_by_word_yrc: undefined,
      translated_lrc: undefined,
      romanized_lrc: undefined,
      word_translated_lrc: undefined,
    }),
    { mode: "lrc", lines: [] },
  );

  const lrcOnlyPartial = parseLyricBundle({
    original_lrc: "[00:02.00]Safe LRC",
  });
  assert.equal(lrcOnlyPartial.mode, "lrc");
  assert.equal(lrcOnlyPartial.lines.length, 1);
  assert.equal(lrcOnlyPartial.lines[0].text, "Safe LRC");

  const nullOriginal = parseLyricBundle({
    original_lrc: null as unknown as string,
    word_by_word_yrc: "[1000,500](1000,500,0)Word",
  });
  assert.equal(nullOriginal.mode, "yrc");
  assert.equal(nullOriginal.lines.length, 1);
  assert.equal(nullOriginal.lines[0].text, "Word");

  assert.deepEqual(findActiveLyricCursor(null, 500), {
    lineIndex: -1,
    wordIndex: -1,
    wordProgress: 0,
  });
});
