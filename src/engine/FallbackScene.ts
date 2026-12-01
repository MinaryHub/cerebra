import type { CircuitConfig, SceneController, ViewStyle } from './BrainScene';
import type { Vec3Tuple } from '../data/neuroscience';

/** Same per-stage cadence as NeuralPathwaySystem so the timeline feels identical without WebGL. */
const STAGE_SECONDS = 1.45;

/**
 * Stand-in used when WebGL is unavailable. There is nothing to draw, but the UI
 * (atlas lists, inspector, EEG, staged timeline) keeps working as a 2D atlas:
 * this class only advances the live stage index on the same clock the 3D scene uses.
 */
export class FallbackScene implements SceneController {
  private readonly onStageChange: (stageIndex: number) => void;
  private stageCount = 0;
  private simTime = 0;
  private lastStage = -1;
  private playing = true;
  private speed = 1;
  private lastTick = performance.now();
  private readonly timer: number;

  constructor(onStageChange: (stageIndex: number) => void) {
    this.onStageChange = onStageChange;
    this.timer = window.setInterval(this.tick, 100);
  }

  private tick = (): void => {
    const now = performance.now();
    const dt = Math.min((now - this.lastTick) / 1000, 0.25);
    this.lastTick = now;
    if (this.stageCount === 0) return;
    if (this.playing) this.simTime += dt * this.speed;
    const stage = Math.floor(this.simTime / STAGE_SECONDS) % this.stageCount;
    if (stage !== this.lastStage) {
      this.lastStage = stage;
      this.onStageChange(stage);
    }
  };

  public setCircuit(config: CircuitConfig): void {
    this.stageCount = config.stageRegions.length;
    this.simTime = 0;
    this.lastStage = -1;
  }

  public focusRegion(_regionId: string): void {
    this.stageCount = 0;
    this.lastStage = -1;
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

  public dispose(): void {
    window.clearInterval(this.timer);
  }
}
