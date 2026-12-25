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
  confidence: number;
  tempoChanging: boolean;
  vocalActive: boolean;
  idleBreath: number;
}

function wrappedPhaseError(target: number, current: number): number {
  let err = target - current;
  while (err > 0.5) err -= 1.0;
  while (err < -0.5) err += 1.0;
  return err;
}

export class FanxunerBeatEngine {
  private lastFrameSeq = -1;
  private displayPhase = 0;
  private smoothedBpm = 120;
  private targetBeatPhase = 0;
  private targetConfidence = 0;
  private tempoChanging = false;
  private beatPulse = 0;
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
    this.displayPhase = 0;
    this.smoothedBpm = 120;
    this.targetBeatPhase = 0;
    this.targetConfidence = 0;
    this.tempoChanging = false;
    this.beatPulse = 0;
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
    frame: AudioSpectrumFrame | null,
    dtSec: number,
    isPlaying: boolean,
    mode: DancerMotionMode,
    sensitivity: DancerSensitivity,
  ): DancerStepOutput {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    this.elapsedSec += dt;

    if (!isPlaying || !frame || !frame.active) {
      this.beatPulse = Math.max(0, this.beatPulse - dt * 4.5);
      this.vocalActive = false;
      this.vocalHoldSec = 0;
      const idleBreath = Math.sin(this.elapsedSec * 2.2) * 0.5 + 0.5;
      return {
        pose: mode === "excited" ? "excited" : mode === "hype" ? "hype" : "closed",
        frameIndex: 0,
        beatPulse: 0,
        bpm: Math.round(this.smoothedBpm),
        confidence: 0,
        tempoChanging: false,
        vocalActive: false,
        idleBreath,
      };
    }

    const rhythm = frame.rhythm;
    if (rhythm && rhythm.frame_seq !== this.lastFrameSeq) {
      this.lastFrameSeq = rhythm.frame_seq;
      const rawBpm = Math.min(185, Math.max(65, rhythm.bpm || 120));
      const bpmAlpha = rhythm.tempo_changing ? 0.32 : 0.14;
      this.smoothedBpm = this.smoothedBpm * (1 - bpmAlpha) + rawBpm * bpmAlpha;
      this.targetBeatPhase = ((rhythm.beat_phase % 1) + 1) % 1;
      this.targetConfidence = Math.min(1, Math.max(0, rhythm.beat_confidence));
      this.tempoChanging = Boolean(rhythm.tempo_changing);
      this.energySmooth = this.energySmooth * 0.65 + rhythm.energy * 0.35;
      this.vocalSmooth = this.vocalSmooth * 0.55 + rhythm.vocal_level * 0.45;
      this.beatPulse = Math.max(this.beatPulse, rhythm.beat_pulse);
    } else {
      this.beatPulse = Math.max(0, this.beatPulse - dt * 4.8);
    }

    const sensScale = sensitivity === "high" ? 0.78 : sensitivity === "chill" ? 1.24 : 1.0;
    const activeMotion = this.energySmooth > 0.03;

    if (activeMotion) {
      const baseRate = this.smoothedBpm / 60;
      const curBeatFrac = this.displayPhase % 1;
      const phaseErr = wrappedPhaseError(this.targetBeatPhase, curBeatFrac);
      const lockGain =
        this.targetConfidence > 0.35 ? (this.tempoChanging ? 1.45 : 0.95) : 0.25;
      const rateScale = Math.min(1.28, Math.max(0.80, 1.0 + phaseErr * lockGain));
      this.displayPhase = (this.displayPhase + dt * baseRate * rateScale) % 2.0;
    }

    const vocalOnThreshold = 0.28 * sensScale;
    const vocalOffThreshold = 0.17 * sensScale;
    if (this.vocalSmooth >= vocalOnThreshold && this.energySmooth > 0.05) {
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

    const spec = FANXUNER_SPRITES[pose];
    const cyclePhase = (this.displayPhase % spec.beatsPerCycle) / spec.beatsPerCycle;
    const frameIndex = Math.min(spec.frames - 1, Math.floor(cyclePhase * spec.frames));

    return {
      pose,
      frameIndex,
      beatPulse: this.beatPulse,
      bpm: Math.round(this.smoothedBpm),
      confidence: this.targetConfidence,
      tempoChanging: this.tempoChanging,
      vocalActive: this.vocalActive,
      idleBreath: 0,
    };
  }
}
