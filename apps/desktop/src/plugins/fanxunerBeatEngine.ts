import type { AudioSpectrumFrame } from "../types";

export type DancerPose = "closed" | "sing" | "excited" | "hype";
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
  vocalActive: boolean;
  idleBreath: number;
}

export class FanxunerBeatEngine {
  private prevLow = 0;
  private avgFlux = 0.04;
  private avgEnergy = 0.12;
  private avgVocal = 0.08;
  private lastBeatTimeSec = -10;
  private intervals: number[] = [];
  private beatPeriodSec = 0.48;
  private beatPhase = 0;
  private beatPulse = 0;
  private elapsedSec = 0;
  private vocalHoldSec = 0;
  private vocalActive = false;
  private currentAutoTier: "base" | "excited" | "hype" = "base";
  private tierHoldSec = 0;
  private hypeChargeSec = 0;
  private excitedChargeSec = 0;

  public reset() {
    this.prevLow = 0;
    this.avgFlux = 0.04;
    this.avgEnergy = 0.12;
    this.avgVocal = 0.08;
    this.lastBeatTimeSec = -10;
    this.intervals = [];
    this.beatPeriodSec = 0.48;
    this.beatPhase = 0;
    this.beatPulse = 0;
    this.vocalHoldSec = 0;
    this.vocalActive = false;
    this.currentAutoTier = "base";
    this.tierHoldSec = 0;
    this.hypeChargeSec = 0;
    this.excitedChargeSec = 0;
  }

  public step(
    frame: AudioSpectrumFrame | null,
    dtSec: number,
    isPlaying: boolean,
    mode: DancerMotionMode,
    sensitivity: DancerSensitivity,
  ): DancerStepOutput {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    this.elapsedSec += dt;

    if (!isPlaying || !frame || !frame.active || frame.bands.length < 32) {
      this.beatPulse = Math.max(0, this.beatPulse - dt * 4.0);
      this.vocalActive = false;
      this.vocalHoldSec = 0;
      const idleBreath = Math.sin(this.elapsedSec * 2.2) * 0.5 + 0.5;
      return {
        pose: mode === "excited" ? "excited" : mode === "hype" ? "hype" : "closed",
        frameIndex: 0,
        beatPulse: 0,
        bpm: Math.round(60 / this.beatPeriodSec),
        vocalActive: false,
        idleBreath,
      };
    }

    const bands = frame.bands;
    let lowSum = 0;
    const lowCount = Math.min(14, bands.length);
    for (let i = 0; i < lowCount; i += 1) lowSum += bands[i];
    const low = lowSum / lowCount;

    let vocalSum = 0;
    const vocalStart = Math.min(18, bands.length - 1);
    const vocalEnd = Math.min(58, bands.length);
    for (let i = vocalStart; i < vocalEnd; i += 1) vocalSum += bands[i];
    const vocal = vocalSum / Math.max(1, vocalEnd - vocalStart);

    let totalSum = 0;
    for (let i = 0; i < bands.length; i += 1) totalSum += bands[i];
    const energy = totalSum / bands.length;

    const sensScale = sensitivity === "high" ? 0.82 : sensitivity === "chill" ? 1.22 : 1.0;
    const flux = Math.max(0, low - this.prevLow);
    this.prevLow = low;

    this.avgFlux = this.avgFlux * 0.92 + flux * 0.08;
    this.avgEnergy = this.avgEnergy * 0.96 + energy * 0.04;
    this.avgVocal = this.avgVocal * 0.94 + vocal * 0.06;

    const minInterval = 0.27;
    const fluxThreshold = Math.max(0.032, this.avgFlux * 1.48) * sensScale;
    const sinceBeat = this.elapsedSec - this.lastBeatTimeSec;

    if (flux > fluxThreshold && low > 0.14 * sensScale && sinceBeat >= minInterval) {
      if (sinceBeat <= 1.2) {
        let normalized = sinceBeat;
        while (normalized < 0.31) normalized *= 2;
        while (normalized > 0.88) normalized *= 0.5;
        this.intervals.push(normalized);
        if (this.intervals.length > 7) this.intervals.shift();
        const sorted = [...this.intervals].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)];
        this.beatPeriodSec = this.beatPeriodSec * 0.72 + median * 0.28;
      }
      this.lastBeatTimeSec = this.elapsedSec;
      this.beatPulse = 1.0;
      const frac = this.beatPhase - Math.floor(this.beatPhase);
      if (frac > 0.65) {
        this.beatPhase = Math.ceil(this.beatPhase);
      } else if (frac < 0.35) {
        this.beatPhase = Math.floor(this.beatPhase);
      }
    } else {
      this.beatPulse = Math.max(0, this.beatPulse - dt * 5.2);
    }

    const activeMotion = energy > 0.045;
    if (activeMotion) {
      this.beatPhase = (this.beatPhase + dt / this.beatPeriodSec) % 2.0;
    }

    const vocalGate = Math.max(0.11, this.avgVocal * 0.88) * sensScale;
    if (vocal > vocalGate && energy > 0.06) {
      this.vocalHoldSec = 0.2;
      this.vocalActive = true;
    } else {
      this.vocalHoldSec = Math.max(0, this.vocalHoldSec - dt);
      if (this.vocalHoldSec <= 0) {
        this.vocalActive = false;
      }
    }

    this.tierHoldSec += dt;
    const isHypeEnergy = energy > 0.36 * sensScale && low > 0.38 * sensScale;
    const isExcitedEnergy = energy > 0.23 * sensScale && low > 0.24 * sensScale;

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
      if (this.hypeChargeSec >= 0.9 && this.currentAutoTier !== "hype") {
        this.currentAutoTier = "hype";
        this.tierHoldSec = 0;
      } else if (
        this.currentAutoTier === "hype" &&
        this.hypeChargeSec < 0.2
      ) {
        this.currentAutoTier = this.excitedChargeSec >= 0.4 ? "excited" : "base";
        this.tierHoldSec = 0;
      } else if (
        this.currentAutoTier === "base" &&
        this.excitedChargeSec >= 1.0 &&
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

    const spec = FANXUNER_SPRITES[pose];
    const cyclePhase = (this.beatPhase % spec.beatsPerCycle) / spec.beatsPerCycle;
    const frameIndex = Math.min(spec.frames - 1, Math.floor(cyclePhase * spec.frames));

    return {
      pose,
      frameIndex,
      beatPulse: this.beatPulse,
      bpm: Math.round(60 / this.beatPeriodSec),
      vocalActive: this.vocalActive,
      idleBreath: 0,
    };
  }
}
