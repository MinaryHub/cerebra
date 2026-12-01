/**
 * Playback clock for a staged neural cascade.
 *
 * Stage boundaries come from the real cumulative conduction latencies in the data
 * (e.g. vision: 35 → 65 → 105 → 140 ms), so a 120 ms stage lasts proportionally longer
 * than a 25 ms one. The cascade is replayed in slow motion: each circuit gets a "nice"
 * factor (×8 … ×60) chosen so one cascade lasts roughly TARGET_SECONDS, then holds
 * on the final stage briefly before looping.
 */

const TARGET_SECONDS = 5.8;
const HOLD_SECONDS = 1.4;
const NICE_FACTORS = [5, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100];
/** Used when a circuit has no latency data: evenly spaced stages, real-time. */
const UNIFORM_STAGE_MS = 1450;

export interface CascadeState {
  /** Index of the stage currently lit (0-based). */
  stageIndex: number;
  /** Continuous position in stage units: stage i spans [i, i+1). */
  stagePos: number;
  /** Simulated neural time since stimulus onset, in ms (clamped to totalMs during the hold). */
  tMs: number;
  totalMs: number;
  /** Cumulative end time of each stage, in ms. */
  stageEndsMs: readonly number[];
  /** Playback slow-motion factor (1 = real time). */
  slowmo: number;
  stageCount: number;
}

/** Parses "35 ms", "450 ms+", "450 ms (부호화)" → 35 / 450. Returns NaN when no number is present. */
export function parseLatencyMs(label: string): number {
  const m = /([\d.]+)/.exec(label);
  return m ? parseFloat(m[1]) : Number.NaN;
}

export class CascadeClock {
  private stageEndsMs: number[] = [];
  private stageStartsMs: number[] = [];
  private totalMs = 0;
  private slowmo = 1;
  private time = 0; // playback seconds within the current loop

  /** Configure from cumulative stage latencies (ms). Falls back to uniform spacing when invalid. */
  public configure(stageTimesMs: readonly number[] | undefined, stageCount: number): void {
    const valid =
      !!stageTimesMs &&
      stageTimesMs.length === stageCount &&
      stageCount > 0 &&
      stageTimesMs.every((t, i) => Number.isFinite(t) && t > (i === 0 ? 0 : stageTimesMs[i - 1]));

    if (valid) {
      this.stageEndsMs = [...stageTimesMs!];
      this.totalMs = this.stageEndsMs[stageCount - 1];
      const ideal = (TARGET_SECONDS * 1000) / this.totalMs;
      this.slowmo = NICE_FACTORS.reduce((best, f) =>
        Math.abs(Math.log(f / ideal)) < Math.abs(Math.log(best / ideal)) ? f : best
      );
    } else {
      this.stageEndsMs = Array.from({ length: Math.max(1, stageCount) }, (_, i) => (i + 1) * UNIFORM_STAGE_MS);
      this.totalMs = this.stageEndsMs[this.stageEndsMs.length - 1];
      this.slowmo = 1;
    }
    this.stageStartsMs = this.stageEndsMs.map((_, i) => (i === 0 ? 0 : this.stageEndsMs[i - 1]));
    this.time = 0;
  }

  private get cascadeSeconds(): number {
    return (this.totalMs * this.slowmo) / 1000;
  }

  private get loopSeconds(): number {
    return this.cascadeSeconds + HOLD_SECONDS;
  }

  public advance(seconds: number): void {
    if (this.totalMs <= 0) return;
    this.time = (this.time + seconds) % this.loopSeconds;
  }

  /** Jump to just after the start of a stage (so its pulse is already on the way). */
  public seekStage(index: number): void {
    const i = Math.max(0, Math.min(this.stageEndsMs.length - 1, index));
    const start = this.stageStartsMs[i];
    const dur = this.stageEndsMs[i] - start;
    this.seekMs(start + dur * 0.08);
  }

  public seekMs(tMs: number): void {
    const clamped = Math.max(0, Math.min(this.totalMs, tMs));
    this.time = (clamped * this.slowmo) / 1000;
  }

  public getState(): CascadeState {
    const n = this.stageEndsMs.length;
    const tMs = Math.min(this.totalMs, (this.time * 1000) / this.slowmo);
    let stageIndex = n - 1;
    for (let i = 0; i < n; i++) {
      if (tMs < this.stageEndsMs[i]) {
        stageIndex = i;
        break;
      }
    }
    const start = this.stageStartsMs[stageIndex] ?? 0;
    const dur = (this.stageEndsMs[stageIndex] ?? 1) - start;
    const frac = Math.min(1, Math.max(0, (tMs - start) / Math.max(dur, 1e-6)));
    return {
      stageIndex,
      stagePos: stageIndex + frac,
      tMs,
      totalMs: this.totalMs,
      stageEndsMs: this.stageEndsMs,
      slowmo: this.slowmo,
      stageCount: n,
    };
  }
}
