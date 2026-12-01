/**
 * Pure Web Audio API Harmonic Neural Soundscape
 * Muted by default; when enabled by the user, creates a soft, contemplative harmonic resonance
 * tuned to the active emotion or cognitive pathway.
 */
export class NeuralSoundscape {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private osc1: OscillatorNode | null = null;
  private osc2: OscillatorNode | null = null;
  private osc3: OscillatorNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private enabled = false;
  private volume = 0.7;
  private chimeBus: GainNode | null = null;
  private currentChord: [number, number, number] = [196.0, 293.66, 392.0];

  // Curated gentle harmonic root frequencies (Hz) for emotional moods
  private static readonly MOOD_CHORDS: Record<string, [number, number, number]> = {
    joy: [261.63, 329.63, 392.0],      // C major luminous
    anger: [146.83, 220.0, 233.08],    // D minor tension
    sorrow: [196.0, 233.08, 293.66],   // G minor deep contemplative
    pleasure: [220.0, 277.18, 329.63], // A major warm serene
    love: [246.94, 311.13, 369.99],    // B major gentle radiance
    awe: [174.61, 261.63, 329.63],     // F major7 expansive
    // Cognitive / sensory pathways each get their own colour
    vision: [329.63, 415.3, 493.88],   // E major — bright, luminous
    touch: [293.66, 369.99, 440.0],    // D major — warm, tactile
    hearing: [220.0, 293.66, 440.0],   // A sus4 — open, resonant
    memory: [185.0, 220.0, 277.18],    // F# minor — nostalgic
    decision: [196.0, 246.94, 349.23], // G7 colour — poised, unresolved
    default: [196.0, 293.66, 392.0],   // Open fifth neutral observatory
  };

  public toggle(): boolean {
    if (!this.enabled) {
      this.start();
    } else {
      this.stop();
    }
    return this.enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private start(): void {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.0001;

      this.filter = this.ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = 680;
      this.filter.Q.value = 0.8;

      this.filter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
      // Stage chimes bypass the low-pass so they read as distinct events over the drone
      this.chimeBus = this.ctx.createGain();
      this.chimeBus.gain.value = this.volume;
      this.chimeBus.connect(this.ctx.destination);

      this.osc1 = this.ctx.createOscillator();
      this.osc2 = this.ctx.createOscillator();
      this.osc3 = this.ctx.createOscillator();

      this.osc1.type = 'sine';
      this.osc2.type = 'triangle';
      this.osc3.type = 'sine';

      const g1 = this.ctx.createGain();
      const g2 = this.ctx.createGain();
      const g3 = this.ctx.createGain();
      g1.gain.value = 0.45;
      g2.gain.value = 0.22;
      g3.gain.value = 0.28;

      this.osc1.connect(g1).connect(this.filter);
      this.osc2.connect(g2).connect(this.filter);
      this.osc3.connect(g3).connect(this.filter);

      const chord = NeuralSoundscape.MOOD_CHORDS.default;
      this.osc1.frequency.value = chord[0];
      this.osc2.frequency.value = chord[1];
      this.osc3.frequency.value = chord[2];

      this.osc1.start();
      this.osc2.start();
      this.osc3.start();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(0.08 * this.volume, this.ctx.currentTime, 0.55);
    }
    this.enabled = true;
  }

  private stop(): void {
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.35);
    }
    this.enabled = false;
  }

  /** 0..1 master volume for drone and chimes. */
  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (!this.ctx || !this.masterGain || !this.chimeBus) return;
    const now = this.ctx.currentTime;
    if (this.enabled) this.masterGain.gain.setTargetAtTime(0.08 * this.volume, now, 0.15);
    this.chimeBus.gain.setTargetAtTime(this.volume, now, 0.05);
  }

  /**
   * Soft bell for a cascade stage: climbs the current chord (root, third, fifth, then the
   * octave above), so a full cascade sounds like a rising arpeggio.
   */
  public chime(stageIndex: number): void {
    if (!this.enabled || !this.ctx || !this.chimeBus) return;
    const ctx = this.ctx;
    const freq = this.currentChord[stageIndex % 3] * 2 * 2 ** Math.floor(stageIndex / 3);
    const now = ctx.currentTime;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.06, now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 1.1);
    env.connect(this.chimeBus);
    for (const [mult, type, level] of [
      [1, 'sine', 1],
      [2.01, 'triangle', 0.25],
    ] as const) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq * mult;
      g.gain.value = level;
      osc.connect(g).connect(env);
      osc.start(now);
      osc.stop(now + 1.15);
    }
  }

  public setMood(key: string): void {
    if (!this.ctx || !this.osc1 || !this.osc2 || !this.osc3) return;
    const chord = NeuralSoundscape.MOOD_CHORDS[key] ?? NeuralSoundscape.MOOD_CHORDS.default;
    this.currentChord = chord;
    const now = this.ctx.currentTime;
    this.osc1.frequency.setTargetAtTime(chord[0], now, 0.7);
    this.osc2.frequency.setTargetAtTime(chord[1], now, 0.7);
    this.osc3.frequency.setTargetAtTime(chord[2], now, 0.7);
  }
}
