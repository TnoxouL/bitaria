import type { AudioSpectrumFrame, BeatGridSnapshot } from "../types";

export type DancerPose = "idle" | "closed" | "sing" | "excited" | "hype";
export type DancerMotionMode = "auto" | "lipsync" | "excited" | "hype";
export type DancerSensitivity = "chill" | "normal" | "high";

export interface DancerSpriteSpec {
  pose: DancerPose;
  url: string;
  frames: number;
  beatsPerCycle: number;
  cellSize: number;
}

export const FANXUNER_SPRITES: Record<DancerPose, DancerSpriteSpec> = {
  idle: {
    pose: "idle",
    url: "/plugins/fanxuner/idle.webp",
    frames: 21,
    beatsPerCycle: 1,
    cellSize: 256,
  },
  closed: {
    pose: "closed",
    url: "/plugins/fanxuner/closed.webp",
    frames: 6,
    beatsPerCycle: 1,
    cellSize: 256,
  },
  sing: {
    pose: "sing",
    url: "/plugins/fanxuner/sing.webp",
    frames: 6,
    beatsPerCycle: 1,
    cellSize: 256,
  },
  excited: {
    pose: "excited",
    url: "/plugins/fanxuner/excited.webp",
    frames: 8,
    beatsPerCycle: 2,
    cellSize: 256,
  },
  hype: {
    pose: "hype",
    url: "/plugins/fanxuner/hype.webp",
    frames: 6,
    beatsPerCycle: 1,
    cellSize: 256,
  },
};

export interface DancerStepOutput {
  pose: DancerPose;
  frameIndex: number;
  beatPulse: number;
  bpm: number;
  gridStatusLabel: string;
  vocalActive: boolean;
  idleBreath: number;
}

function locateBeatPosition(
  beats: number[],
  positionMs: number,
  fallbackBpm: number,
): { beatIndex: number; beatFrac: number; localBpm: number } {
  const n = beats.length;
  if (n < 2) {
    return { beatIndex: 0, beatFrac: 0, localBpm: fallbackBpm };
  }
  const firstPeriod = Math.max(240, beats[1] - beats[0]);
  if (positionMs < beats[0]) {
    const before = (beats[0] - positionMs) / firstPeriod;
    const steps = Math.ceil(before);
    const frac = 1 - (before - Math.floor(before));
    return {
      beatIndex: ((100000 - steps) % 2 + 2) % 2,
      beatFrac: frac >= 1 ? 0 : frac,
      localBpm: 60000 / firstPeriod,
    };
  }
  const lastPeriod = Math.max(240, beats[n - 1] - beats[n - 2]);
  if (positionMs >= beats[n - 1]) {
    const after = (positionMs - beats[n - 1]) / lastPeriod;
    const steps = Math.floor(after);
    return {
      beatIndex: n - 1 + steps,
      beatFrac: after - steps,
      localBpm: 60000 / lastPeriod,
    };
  }

  let lo = 0;
  let hi = n - 2;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (positionMs < beats[mid]) {
      hi = mid - 1;
    } else if (positionMs >= beats[mid + 1]) {
      lo = mid + 1;
    } else {
      const span = Math.max(180, beats[mid + 1] - beats[mid]);
      return {
        beatIndex: mid,
        beatFrac: Math.min(0.9999, Math.max(0, (positionMs - beats[mid]) / span)),
        localBpm: 60000 / span,
      };
    }
  }
  return { beatIndex: 0, beatFrac: 0, localBpm: fallbackBpm };
}

export class FanxunerBeatEngine {
  private lastFrameSeq = -1;
  private elapsedSec = 0;
  private vocalHoldSec = 0;
  private vocalActive = false;
  private energySmooth = 0;
  private vocalSmooth = 0;
  private currentAutoTier: "base" | "excited" | "hype" = "base";
  private tierHoldSec = 0;
  private hypeChargeSec = 0;
  private excitedChargeSec = 0;

  public reset() {
    this.lastFrameSeq = -1;
    this.elapsedSec = 0;
    this.vocalHoldSec = 0;
    this.vocalActive = false;
    this.energySmooth = 0;
    this.vocalSmooth = 0;
    this.currentAutoTier = "base";
    this.tierHoldSec = 0;
    this.hypeChargeSec = 0;
    this.excitedChargeSec = 0;
  }

  public step(
    grid: BeatGridSnapshot | null,
    positionMs: number,
    frame: AudioSpectrumFrame | null,
    dtSec: number,
    isPlaying: boolean,
    mode: DancerMotionMode,
    sensitivity: DancerSensitivity,
  ): DancerStepOutput {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    this.elapsedSec += dt;

    const gridReady =
      isPlaying &&
      grid !== null &&
      (grid.status === "partial" || grid.status === "complete") &&
      grid.beat_times_ms.length >= 2;

    if (!gridReady) {
      this.vocalActive = false;
      this.vocalHoldSec = 0;
      const idleCycleSec = 3.43;
      const idleFrame = Math.min(
        FANXUNER_SPRITES.idle.frames - 1,
        Math.floor(((this.elapsedSec % idleCycleSec) / idleCycleSec) * FANXUNER_SPRITES.idle.frames),
      );
      const idleBreath = Math.sin(this.elapsedSec * 2.0) * 0.5 + 0.5;
      const statusText = !isPlaying
        ? "已暂停 · 小酌休息"
        : grid?.status === "failed"
          ? "分析失败"
          : "分析节奏中...";
      return {
        pose: "idle",
        frameIndex: idleFrame,
        beatPulse: 0,
        bpm: grid ? Math.round(grid.bpm) : 0,
        gridStatusLabel: statusText,
        vocalActive: false,
        idleBreath,
      };
    }

    const rhythm = frame?.rhythm;
    if (frame?.active && rhythm && rhythm.frame_seq !== this.lastFrameSeq) {
      this.lastFrameSeq = rhythm.frame_seq;
      this.energySmooth = this.energySmooth * 0.65 + rhythm.energy * 0.35;
      this.vocalSmooth = this.vocalSmooth * 0.55 + rhythm.vocal_level * 0.45;
    }

    const sensScale = sensitivity === "high" ? 0.78 : sensitivity === "chill" ? 1.24 : 1.0;

    const vocalOnThreshold = 0.28 * sensScale;
    const vocalOffThreshold = 0.17 * sensScale;
    if (this.vocalSmooth >= vocalOnThreshold && this.energySmooth > 0.04) {
      this.vocalHoldSec = 0.18;
      this.vocalActive = true;
    } else if (this.vocalSmooth < vocalOffThreshold) {
      this.vocalHoldSec = Math.max(0, this.vocalHoldSec - dt);
      if (this.vocalHoldSec <= 0) {
        this.vocalActive = false;
      }
    }

    this.tierHoldSec += dt;
    const isHypeEnergy = this.energySmooth > 0.48 * sensScale;
    const isExcitedEnergy = this.energySmooth > 0.30 * sensScale;

    if (isHypeEnergy) {
      this.hypeChargeSec = Math.min(2.0, this.hypeChargeSec + dt);
    } else {
      this.hypeChargeSec = Math.max(0, this.hypeChargeSec - dt * 0.8);
    }
    if (isExcitedEnergy) {
      this.excitedChargeSec = Math.min(2.0, this.excitedChargeSec + dt);
    } else {
      this.excitedChargeSec = Math.max(0, this.excitedChargeSec - dt * 0.6);
    }

    if (this.tierHoldSec >= 2.2) {
      if (this.hypeChargeSec >= 0.85 && this.currentAutoTier !== "hype") {
        this.currentAutoTier = "hype";
        this.tierHoldSec = 0;
      } else if (this.currentAutoTier === "hype" && this.hypeChargeSec < 0.2) {
        this.currentAutoTier = this.excitedChargeSec >= 0.4 ? "excited" : "base";
        this.tierHoldSec = 0;
      } else if (
        this.currentAutoTier === "base" &&
        this.excitedChargeSec >= 0.95 &&
        !this.vocalActive
      ) {
        this.currentAutoTier = "excited";
        this.tierHoldSec = 0;
      } else if (this.currentAutoTier === "excited" && this.excitedChargeSec < 0.2) {
        this.currentAutoTier = "base";
        this.tierHoldSec = 0;
      }
    }

    let pose: DancerPose;
    if (mode === "excited") {
      pose = "excited";
    } else if (mode === "hype") {
      pose = "hype";
    } else if (mode === "lipsync") {
      pose = this.vocalActive ? "sing" : "closed";
    } else if (this.currentAutoTier === "hype") {
      pose = "hype";
    } else if (this.currentAutoTier === "excited") {
      pose = "excited";
    } else {
      pose = this.vocalActive ? "sing" : "closed";
    }

    const located = locateBeatPosition(grid.beat_times_ms, positionMs, grid.bpm || 120);
    const spec = FANXUNER_SPRITES[pose];
    const cyclePos =
      ((located.beatIndex % spec.beatsPerCycle) + located.beatFrac) / spec.beatsPerCycle;
    const frameIndex = Math.min(spec.frames - 1, Math.floor(cyclePos * spec.frames));
    const beatPulse = Math.exp(-located.beatFrac * 7.5);

    const statusSuffix =
      grid.status === "partial"
        ? "前段预览"
        : grid.tempo_kind === "variable"
          ? "变速网格"
          : "固定网格";
    const bpmText =
      grid.tempo_kind === "variable" && grid.status === "complete"
        ? `${Math.round(located.localBpm)} BPM`
        : `${Math.round(grid.bpm)} BPM`;

    return {
      pose,
      frameIndex,
      beatPulse,
      bpm: Math.round(located.localBpm),
      gridStatusLabel: `${bpmText} · ${statusSuffix}`,
      vocalActive: this.vocalActive,
      idleBreath: 0,
    };
  }
}
