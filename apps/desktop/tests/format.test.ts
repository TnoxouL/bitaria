import assert from "node:assert/strict";
import test from "node:test";
import type { LocalTrackEntry } from "../src/types.ts";
import {
  formatBitDepth,
  formatBitrate,
  formatDurationMs,
  formatFileSize,
  formatSampleRate,
  localTrackToPlayableItem,
} from "../src/utils/format.ts";

test("formatSampleRate formats standard audio sample rates and invalid inputs", () => {
  assert.equal(formatSampleRate(44100), "44.1 kHz");
  assert.equal(formatSampleRate(48000), "48 kHz");
  assert.equal(formatSampleRate(88200), "88.2 kHz");
  assert.equal(formatSampleRate(96000), "96 kHz");
  assert.equal(formatSampleRate(192000), "192 kHz");
  assert.equal(formatSampleRate(800), "800 Hz");
  assert.equal(formatSampleRate(0), "--");
  assert.equal(formatSampleRate(-48000), "--");
  assert.equal(formatSampleRate(null), "--");
  assert.equal(formatSampleRate(undefined), "--");
  assert.equal(formatSampleRate(Number.NaN), "--");
});

test("formatBitDepth handles numeric bit depths, SampleBitDepth enums, and empty inputs", () => {
  assert.equal(formatBitDepth(16), "16-bit");
  assert.equal(formatBitDepth(24), "24-bit");
  assert.equal(formatBitDepth(32), "32-bit");
  assert.equal(formatBitDepth("pcm16"), "16-bit");
  assert.equal(formatBitDepth("pcm24"), "24-bit");
  assert.equal(formatBitDepth("pcm32"), "32-bit");
  assert.equal(formatBitDepth(0), "--");
  assert.equal(formatBitDepth(-16), "--");
  assert.equal(formatBitDepth(null), "--");
  assert.equal(formatBitDepth(undefined), "--");
});

test("formatDurationMs formats mm:ss, h:mm:ss, and invalid durations", () => {
  assert.equal(formatDurationMs(0), "0:00");
  assert.equal(formatDurationMs(5900), "0:05");
  assert.equal(formatDurationMs(185400), "3:05");
  assert.equal(formatDurationMs(3661000), "1:01:01");
  assert.equal(formatDurationMs(-100), "--:--");
  assert.equal(formatDurationMs(null), "--:--");
  assert.equal(formatDurationMs(undefined), "--:--");
  assert.equal(formatDurationMs(Number.POSITIVE_INFINITY), "--:--");
});

test("formatFileSize and formatBitrate format units cleanly", () => {
  assert.equal(formatFileSize(512), "512 B");
  assert.equal(formatFileSize(1536), "1.5 KB");
  assert.equal(formatFileSize(1048576 * 24.5), "24.5 MB");
  assert.equal(formatFileSize(1073741824 * 1.5), "1.50 GB");
  assert.equal(formatFileSize(null), "--");
  assert.equal(formatFileSize(-1), "--");

  assert.equal(formatBitrate(320000), "320 kbps");
  assert.equal(formatBitrate(1411200), "1411 kbps");
  assert.equal(formatBitrate(0), "--");
  assert.equal(formatBitrate(null), "--");
});

test("localTrackToPlayableItem maps LocalTrackEntry to PlayableItem contract", () => {
  const track: LocalTrackEntry = {
    path: "/music/chopin/nocturne.flac",
    title: "Nocturne Op.9 No.2",
    artists: ["Chopin"],
    album: "Nocturnes",
    album_artist: "Chopin",
    track_number: 2,
    disc_number: 1,
    year: 1995,
    duration_ms: 271000,
    format: "flac",
    sample_rate_hz: 96000,
    bit_depth: 24,
    channels: 2,
    file_size_bytes: 52428800,
  };

  assert.deepEqual(localTrackToPlayableItem(track), {
    source_type: "local_file",
    path: "/music/chopin/nocturne.flac",
    title: "Nocturne Op.9 No.2",
  });

  const blankTitleTrack: LocalTrackEntry = {
    ...track,
    title: "   ",
  };
  assert.deepEqual(localTrackToPlayableItem(blankTitleTrack), {
    source_type: "local_file",
    path: "/music/chopin/nocturne.flac",
    title: null,
  });
});
