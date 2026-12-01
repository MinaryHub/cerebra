import type { CircuitConfig, SceneController, ViewStyle } from './BrainScene';
import { CascadeClock, type CascadeState } from './CascadeClock';
import type { Vec3Tuple } from '../data/neuroscience';

/**
 * Stand-in used when WebGL is unavailable. There is nothing to draw, but the UI
 * (atlas lists, inspector, EEG, staged timeline) keeps working as a 2D atlas:
 * this class drives the same CascadeClock the 3D scene uses, so stage timing,
 * seeking and the timeline bar behave identically.
 */
export class FallbackScene implements SceneController {
  private readonly onStageChange: (stageIndex: number) => void;
  private readonly onTimeline: (state: CascadeState) => void;
  private readonly clock = new CascadeClock();
  private hasCircuit = false;
  private lastStage = -1;
  private playing = true;
  private speed = 1;
  private lastTick = performance.now();
  private readonly timer: number;

  constructor(callbacks: { onStageChange: (i: number) => void; onTimeline: (s: CascadeState) => void }) {
    this.onStageChange = callbacks.onStageChange;
    this.onTimeline = callbacks.onTimeline;
    this.timer = window.setInterval(this.tick, 50);
  }

  private tick = (): void => {
    const now = performance.now();
    const dt = Math.min((now - this.lastTick) / 1000, 0.25);
    this.lastTick = now;
    if (!this.hasCircuit) return;
    if (this.playing) this.clock.advance(dt * this.speed);
    const state = this.clock.getState();
    if (state.stageIndex !== this.lastStage) {
      this.lastStage = state.stageIndex;
      this.onStageChange(state.stageIndex);
    }
    this.onTimeline(state);
  };

  public setCircuit(config: CircuitConfig): void {
    this.clock.configure(config.stageTimesMs, config.stageRegions.length);
    this.hasCircuit = config.stageRegions.length > 0;
    this.lastStage = -1;
  }

  public focusRegion(_regionId: string): void {
    this.hasCircuit = false;
    this.lastStage = -1;
  }

  public seekStage(index: number): void {
    this.clock.seekStage(index);
  }

  public seekMs(tMs: number): void {
    this.clock.seekMs(tMs);
  }

  public setPlaying(playing: boolean): void {
    this.playing = playing;
  }

  public setSpeed(multiplier: number): void {
    this.speed = multiplier;
  }

  public applyViewStyle(_style: ViewStyle): void {}
  public flyTo(_pos: Vec3Tuple, _target: Vec3Tuple, _immediate?: boolean): void {}
  public resetCamera(): void {}
  public snapToGoal(): void {}
  public setShowLabels(_show: boolean): void {}
  public setAutoRotate(_enabled: boolean): void {}
  public relayout(): void {}
  public setLobeColors(_on: boolean): void {}
  public setReducedMotion(_reduce: boolean): void {}
  // Micro levels need WebGL; the 2D fallback stays at the whole-brain level
  public setLevel(_level: number): void {}
  public getLevel(): number {
    return 0;
  }
  public setMicroContext(): void {}
  public seekSynapseStage(_index: number): void {}

  public dispose(): void {
    window.clearInterval(this.timer);
  }
}
