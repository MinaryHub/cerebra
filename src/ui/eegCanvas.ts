/**
 * Real-time EEG Brainwave Oscilloscope Renderer
 * Synthesizes realistic multi-harmonic cortical oscillations (Theta/Alpha/Beta/Gamma)
 * synchronized to the active neural pathway or emotional state.
 *
 * Performance: capped at 30 fps, pauses redraw when paused, caches its horizontal gradient,
 * and replaces expensive Canvas2D shadowBlur with a crisp 2-pass vector glow.
 */
export class EEGOscilloscope {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private rafId = 0;
  private phase = 0;
  private hz = 14;
  private amplitude = 0.7;
  private color = '#38bdf8';
  private secondaryColor = '#e8c47a';
  private playing = true;
  private speed = 1;
  private lastTime = performance.now();
  private lastDraw = 0;
  private dirty = true;
  private primaryGrad: CanvasGradient | null = null;
  private observer: ResizeObserver | null = null;

  public attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.observer?.disconnect();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.resize();
    this.dirty = true;
    if (!this.rafId) {
      this.lastTime = performance.now();
      this.lastDraw = 0;
      this.rafId = requestAnimationFrame(this.loop);
    }
  }

  /** Stops drawing entirely (anatomy mode has no EEG trace). */
  public detach(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.canvas = null;
    this.ctx = null;
    this.primaryGrad = null;
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  public configure(opts: {
    hz: number;
    amplitude: number;
    color: string;
    secondaryColor: string;
  }): void {
    this.hz = opts.hz;
    this.amplitude = opts.amplitude;
    this.color = opts.color;
    this.secondaryColor = opts.secondaryColor;
    this.rebuildGradient();
    this.dirty = true;
  }

  public setPlaying(playing: boolean): void {
    this.playing = playing;
    this.dirty = true;
  }

  /** Follows the dock speed slider so the trace stays in step with the 3D cascade. */
  public setSpeed(multiplier: number): void {
    this.speed = multiplier;
  }

  private rebuildGradient(): void {
    if (!this.ctx || !this.canvas || this.canvas.width <= 0) return;
    const grad = this.ctx.createLinearGradient(0, 0, this.canvas.width, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0.08)');
    grad.addColorStop(0.2, this.color);
    grad.addColorStop(0.8, this.secondaryColor);
    grad.addColorStop(1, 'rgba(255,255,255,0.08)');
    this.primaryGrad = grad;
  }

  private resize(): void {
    if (!this.canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(220, Math.floor(rect.width || 280));
    const h = Math.max(56, Math.floor(rect.height || 64));
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this.rebuildGradient();
      this.dirty = true;
    } else if (!this.primaryGrad) {
      this.rebuildGradient();
    }
  }

  private loop = (now: number): void => {
    if (!this.canvas || !this.ctx || !this.canvas.isConnected) {
      this.rafId = 0;
      return;
    }
    this.rafId = requestAnimationFrame(this.loop);

    // Cap EEG oscilloscope at ~30 fps and skip redundant redraws while paused
    if (!this.dirty && (!this.playing || now - this.lastDraw < 32)) {
      return;
    }
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;
    this.lastDraw = now;
    this.dirty = false;

    if (this.playing) {
      this.phase += dt * (1.8 + this.hz * 0.14) * this.speed;
    }

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const midY = h * 0.5;
    const step = Math.max(3, Math.round(w / 140));

    ctx.clearRect(0, 0, w, h);

    // Subtle baseline reference
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();

    // Secondary harmonic channel (subtle ghost wave)
    ctx.beginPath();
    const freqNorm = 0.015 + this.hz * 0.0014;
    for (let x = 0; x <= w; x += step) {
      const env = Math.sin((x / w) * Math.PI);
      const y =
        midY +
        (Math.sin(x * freqNorm * 0.65 - this.phase * 0.8) * 0.55 +
          Math.sin(x * freqNorm * 1.45 - this.phase * 1.35) * 0.25) *
          (h * 0.26 * this.amplitude) *
          (0.35 + 0.65 * env);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = this.secondaryColor;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Primary EEG trace: 2-pass lightweight glow stroke (eliminates expensive Canvas2D shadowBlur)
    ctx.beginPath();
    for (let x = 0; x <= w; x += step) {
      const env = Math.sin((x / w) * Math.PI);
      const t = x * freqNorm - this.phase;
      const harmonic =
        Math.sin(t) * 0.58 +
        Math.sin(t * 2.13 + 0.8) * 0.26 +
        Math.sin(t * 3.7 - 0.5) * 0.16;
      const y = midY + harmonic * (h * 0.36 * this.amplitude) * (0.25 + 0.75 * env);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    const strokeStyle = this.primaryGrad ?? this.color;
    ctx.strokeStyle = strokeStyle;
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = 6.0;
    ctx.stroke();

    ctx.globalAlpha = 1.0;
    ctx.lineWidth = 2.0;
    ctx.stroke();
  };
}
