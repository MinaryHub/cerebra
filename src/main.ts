import './style.css';
import {
  BRAIN_REGIONS,
  EMOTION_PROFILES,
  NEURAL_PATHWAYS,
  REGION_MAP,
  type BrainRegion,
  type EmotionProfile,
  type NeuralPathway,
} from './data/neuroscience';
import { BrainScene, type SafeArea, type SceneController, type ViewStyle } from './engine/BrainScene';
import { FallbackScene } from './engine/FallbackScene';
import { parseLatencyMs, type CascadeState } from './engine/CascadeClock';
import { EEGOscilloscope } from './ui/eegCanvas';
import { NeuralSoundscape } from './ui/ambientAudio';

type AppMode = 'anatomy' | 'pathways' | 'emotions';

interface TourStep {
  mode: 'pathways' | 'emotions';
  id: string;
  view: ViewStyle;
}

/** Guided tour "감각에서 감정까지": each scene plays one full cascade, then advances. */
const TOUR: TourStep[] = [
  { mode: 'pathways', id: 'vision', view: 'translucent' },
  { mode: 'pathways', id: 'touch', view: 'translucent' },
  { mode: 'pathways', id: 'hearing', view: 'cortex' },
  { mode: 'pathways', id: 'memory', view: 'split' },
  { mode: 'pathways', id: 'decision', view: 'connectome' },
  { mode: 'emotions', id: 'joy', view: 'translucent' },
  { mode: 'emotions', id: 'anger', view: 'translucent' },
  { mode: 'emotions', id: 'sorrow', view: 'translucent' },
  { mode: 'emotions', id: 'pleasure', view: 'translucent' },
];

class CerebraApp {
  private readonly scene: SceneController;
  private applyPlaying: () => void = () => {};
  private readonly eeg = new EEGOscilloscope();
  private readonly sound = new NeuralSoundscape();

  private mode: AppMode = 'pathways';
  private activeRegionId: string = 'pfc';
  private activePathwayId: string = 'vision';
  private activeEmotionId: string = 'joy';
  private playing = true;
  private showLabels = true;
  private autoRotate = true;
  private liveStageIndex = 0;
  private liveStageLabels: string[] = [];
  private lastChimedStage = -1;
  private viewStyle: ViewStyle = 'translucent';
  private lobes = false;
  private compareEmotionId: string | null = null;
  private tourIndex = -1; // -1 = tour inactive
  private toastTimer = 0;
  private stageCount = 0;
  // Timeline bar elements (re-bound after each inspector render)
  private tlClock: HTMLElement | null = null;
  private tlSlowmo: HTMLElement | null = null;
  private tlFill: HTMLElement | null = null;
  private tlTotalMs = 0;
  private lastTimelineMs = -1;
  private lastTimelineSlowmo = -1;
  private lastInspectorUserScroll = Number.NEGATIVE_INFINITY;

  // DOM References
  private readonly leftKicker = document.getElementById('left-panel-kicker')!;
  private readonly leftTitle = document.getElementById('left-panel-title')!;
  private readonly leftList = document.getElementById('left-list')!;
  private readonly inspectorContent = document.getElementById('inspector-content')!;
  private readonly atmosphere = document.getElementById('emotion-atmosphere')!;
  private readonly tooltip = document.getElementById('region-tooltip')!;
  private readonly tooltipName = this.tooltip.querySelector('.tooltip-name')!;
  private readonly tooltipLatin = this.tooltip.querySelector('.tooltip-latin')!;
  private readonly hint = document.getElementById('interaction-hint')!;
  private readonly inspector = document.getElementById('right-inspector')!;
  private readonly sheetToggle = document.getElementById('sheet-toggle') as HTMLButtonElement;
  private readonly sheetTitle = document.getElementById('sheet-title')!;
  private readonly sheetLive = document.getElementById('sheet-live')!;
  private readonly webglNotice = document.getElementById('webgl-notice')!;

  constructor() {
    const viewport = document.getElementById('viewport-container')!;
    const canvas = document.getElementById('brain-canvas') as HTMLCanvasElement;
    const labelsLayer = document.getElementById('labels-layer')!;

    this.scene = this.createScene(viewport, canvas, labelsLayer);

    this.bindControls();
    this.applyReducedMotion(); // after bindControls: it toggles the auto-rotate button

    // Support URL hash presets (great for sharing specific views & screenshots!)
    this.applyInitialStateFromHash();
    window.addEventListener('hashchange', () => this.applyInitialStateFromHash());

    // Auto-fade interaction hint after user starts interacting
    window.setTimeout(() => this.hint.classList.add('faded'), 8500);
    canvas.addEventListener('pointerdown', () => this.hint.classList.add('faded'), { once: true });
  }

  /**
   * Build the WebGL scene, or fall back to a 2D-only atlas when WebGL is unavailable
   * (blocked GPU, old browser, headless). The panels, EEG and stage timeline keep working either way.
   */
  private createScene(viewport: HTMLElement, canvas: HTMLCanvasElement, labelsLayer: HTMLElement): SceneController {
    const onStageChange = (stageIdx: number) => this.handleLiveStageUpdate(stageIdx);
    const onTimeline = (state: CascadeState) => this.handleTimeline(state);

    if (CerebraApp.supportsWebGL2()) {
      try {
        const scene = new BrainScene(viewport, canvas, labelsLayer, {
          onRegionSelect: (regionId) => this.handleDirectRegionSelect(regionId),
          onRegionHover: (regionId, x, y) => this.handleRegionHover(regionId, x, y),
          onStageChange,
          onTimeline,
          getSafeArea: () => this.computeSafeArea(),
        });
        canvas.addEventListener('webglcontextlost', () => this.showWebGLNotice(true));
        canvas.addEventListener('webglcontextrestored', () => this.showWebGLNotice(false));
        return scene;
      } catch (err) {
        console.error('[CEREBRA] WebGL scene failed to initialise, using 2D fallback.', err);
      }
    }

    canvas.classList.add('hidden');
    labelsLayer.classList.add('hidden');
    this.hint.classList.add('hidden');
    document.body.classList.add('no-webgl');
    this.showWebGLNotice(true);
    return new FallbackScene({ onStageChange, onTimeline });
  }

  /**
   * Free area of the viewport not covered by floating UI, so the 3D brain is centred and
   * fitted between the panels. Uses layout offsets (not getBoundingClientRect) so panels
   * mid slide-in/out transition are measured at their resting positions.
   */
  private computeSafeArea(): SafeArea {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const topBar = document.querySelector<HTMLElement>('.top-bar')!;
    const dock = document.querySelector<HTMLElement>('.bottom-dock')!;
    const leftRail = document.getElementById('left-rail')!;
    const area: SafeArea = {
      left: 0,
      right: w,
      top: topBar.offsetTop + topBar.offsetHeight + 8,
      bottom: Math.min(h, dock.offsetTop - 8),
    };
    const tourBar = document.getElementById('tour-bar')!;
    if (this.tourIndex >= 0 && tourBar.offsetHeight > 0) {
      area.top = Math.max(area.top, tourBar.offsetTop + tourBar.offsetHeight + 8);
    }
    if (document.body.classList.contains('immersive-mode')) return area;

    if (window.matchMedia('(max-width: 860px)').matches) {
      // Phone layout: selector strip + collapsed sheet handle are stacked above the dock
      const handleH = this.sheetToggle.offsetHeight || 52;
      area.bottom = Math.min(area.bottom, leftRail.offsetTop - 8 - handleH - 8);
    } else {
      area.left = leftRail.offsetLeft + leftRail.offsetWidth + 8;
      area.right = this.inspector.offsetLeft - 8;
    }
    return area;
  }

  /**
   * prefers-reduced-motion: start without auto-rotation, and let the scene drop its idle
   * motion (breathing float, drifting dust, large particle swirls). Follows live changes.
   */
  private applyReducedMotion(): void {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = (reduce: boolean) => {
      this.scene.setReducedMotion(reduce);
      if (reduce && this.autoRotate) document.getElementById('btn-autorotate')?.click();
    };
    apply(mq.matches);
    mq.addEventListener('change', (e) => apply(e.matches));
  }

  private static supportsWebGL2(): boolean {
    try {
      const probe = document.createElement('canvas');
      return !!(window.WebGL2RenderingContext && probe.getContext('webgl2'));
    } catch {
      return false;
    }
  }

  private showWebGLNotice(show: boolean): void {
    this.webglNotice.classList.toggle('hidden', !show);
  }

  private applyInitialStateFromHash(): void {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const mode = params.get('mode') as AppMode | null;
    const id = params.get('id');
    const view = params.get('view') as ViewStyle | null;

    // A link without `view` means the default view, not "whatever was showing before"
    this.setViewStyle(view && ['translucent', 'split', 'connectome', 'cortex'].includes(view) ? view : 'translucent');
    this.setLobes(params.get('lobes') === '1');
    const cmp = params.get('cmp');
    this.compareEmotionId = cmp && EMOTION_PROFILES.some((e) => e.id === cmp) ? cmp : null;

    if (mode === 'emotions') {
      if (id && EMOTION_PROFILES.some((e) => e.id === id)) this.activeEmotionId = id;
      this.setMode('emotions');
    } else if (mode === 'anatomy') {
      if (id && REGION_MAP.has(id)) this.activeRegionId = id;
      this.setMode('anatomy');
    } else {
      if (id && NEURAL_PATHWAYS.some((p) => p.id === id)) this.activePathwayId = id;
      this.setMode('pathways');
    }

    if (params.get('snap') === '1') {
      this.scene.snapToGoal();
    }
  }

  /**
   * Mirror the current scene into the URL hash (replaceState: no history spam, no hashchange),
   * so the address bar is always a shareable deep link.
   */
  private syncHash(): void {
    const params = new URLSearchParams();
    params.set('mode', this.mode);
    params.set(
      'id',
      this.mode === 'anatomy' ? this.activeRegionId : this.mode === 'pathways' ? this.activePathwayId : this.activeEmotionId
    );
    if (this.viewStyle !== 'translucent') params.set('view', this.viewStyle);
    if (this.lobes) params.set('lobes', '1');
    if (this.mode === 'emotions' && this.compareEmotionId) params.set('cmp', this.compareEmotionId);
    const hash = `#${params.toString()}`;
    if (hash !== window.location.hash) history.replaceState(null, '', hash);
  }

  private showToast(message: string): void {
    const toast = document.getElementById('toast')!;
    toast.textContent = message;
    toast.classList.add('visible');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 2200);
  }

  private async copyShareLink(): Promise<void> {
    this.syncHash();
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      this.showToast('현재 장면 링크를 복사했습니다');
    } catch {
      // Clipboard API blocked (insecure context / permissions): fall back to a prompt
      window.prompt('이 링크를 복사하세요', url);
    }
  }

  private setLobes(on: boolean): void {
    this.lobes = on;
    const btn = document.getElementById('btn-lobes')!;
    btn.setAttribute('aria-pressed', String(on));
    btn.classList.toggle('active', on);
    this.scene.setLobeColors(on);
  }

  /* =========================================================
     GUIDED TOUR
     ========================================================= */
  private startTour(index = 0): void {
    this.tourIndex = index;
    document.getElementById('tour-bar')!.classList.remove('hidden');
    document.getElementById('btn-tour')!.setAttribute('aria-pressed', 'true');
    document.body.classList.add('tour-active');
    this.scene.relayout();
    this.showTourStep();
  }

  private stopTour(): void {
    if (this.tourIndex < 0) return;
    this.tourIndex = -1;
    document.getElementById('tour-bar')!.classList.add('hidden');
    document.getElementById('btn-tour')!.setAttribute('aria-pressed', 'false');
    document.body.classList.remove('tour-active');
    this.scene.relayout();
  }

  private showTourStep(): void {
    const step = TOUR[this.tourIndex];
    this.setViewStyle(step.view);
    if (step.mode === 'pathways') this.activePathwayId = step.id;
    else this.activeEmotionId = step.id;
    this.setMode(step.mode);
    this.setPlaying(true);

    const title =
      step.mode === 'pathways'
        ? NEURAL_PATHWAYS.find((p) => p.id === step.id)!.nameKo
        : EMOTION_PROFILES.find((e) => e.id === step.id)!.nameKo;
    const caption =
      step.mode === 'pathways'
        ? NEURAL_PATHWAYS.find((p) => p.id === step.id)!.tagline
        : EMOTION_PROFILES.find((e) => e.id === step.id)!.poeticTitle;
    document.getElementById('tour-step')!.textContent = `${this.tourIndex + 1}/${TOUR.length}`;
    document.getElementById('tour-title')!.textContent = title;
    document.getElementById('tour-caption')!.textContent = caption;
  }

  private advanceTour(delta: number): void {
    if (this.tourIndex < 0) return;
    const next = this.tourIndex + delta;
    if (next >= TOUR.length) {
      this.stopTour();
      this.showToast('가이드 투어를 마쳤습니다');
      return;
    }
    this.tourIndex = Math.max(0, next);
    this.showTourStep();
  }

  private bindControls(): void {
    // Top Mode Tabs (WAI-ARIA tabs pattern: roving tabindex + arrow/Home/End keys)
    const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.mode-tab'));
    tabs.forEach((btn, idx) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.mode as AppMode;
        if (nextMode) this.setMode(nextMode);
      });
      btn.addEventListener('keydown', (e) => {
        let next = -1;
        if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = tabs.length - 1;
        if (next < 0) return;
        e.preventDefault();
        tabs[next].focus();
        const nextMode = tabs[next].dataset.mode as AppMode;
        if (nextMode) this.setMode(nextMode);
      });
    });

    // Mobile bottom sheet
    this.sheetToggle.addEventListener('click', () => this.setSheetOpen(!this.isSheetOpen()));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isSheetOpen()) {
        this.setSheetOpen(false);
        this.sheetToggle.focus();
      }
    });

    // Remember when the user scrolls the inspector so live-stage auto-scroll doesn't fight them
    const markUserScroll = () => {
      this.lastInspectorUserScroll = performance.now();
    };
    this.inspectorContent.addEventListener('wheel', markUserScroll, { passive: true });
    this.inspectorContent.addEventListener('touchmove', markUserScroll, { passive: true });

    // View Style Buttons
    document.querySelectorAll<HTMLButtonElement>('.view-modes .dock-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const style = btn.dataset.view as ViewStyle;
        if (style) this.setViewStyle(style);
      });
    });

    // Play / Pause
    const playPauseBtn = document.getElementById('btn-play-pause')!;
    const iconPause = document.getElementById('icon-pause')!;
    const iconPlay = document.getElementById('icon-play')!;
    this.applyPlaying = () => {
      this.scene.setPlaying(this.playing);
      this.eeg.setPlaying(this.playing);
      iconPause.classList.toggle('hidden', !this.playing);
      iconPlay.classList.toggle('hidden', this.playing);
      const label = this.playing ? '애니메이션 일시정지' : '애니메이션 재생';
      playPauseBtn.setAttribute('aria-label', label);
      playPauseBtn.title = label;
      this.inspectorContent.querySelector('.cascade-timeline')?.classList.toggle('is-paused', !this.playing);
    };
    playPauseBtn.addEventListener('click', () => this.setPlaying(!this.playing));

    // Global shortcuts: Space = play/pause, ←/→ = previous/next stage
    document.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest('input, textarea, select, [role="tab"]') || (e.key === ' ' && t.closest('button')))) return;
      if (e.key === ' ') {
        e.preventDefault();
        this.setPlaying(!this.playing);
      } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && this.stageCount > 0) {
        e.preventDefault();
        this.stepStage(e.key === 'ArrowRight' ? 1 : -1);
      } else {
        // Single-key shortcuts (also shown in each control's tooltip / aria-keyshortcuts)
        const views: Record<string, ViewStyle> = { '1': 'translucent', '2': 'split', '3': 'connectome', '4': 'cortex' };
        const buttons: Record<string, string> = { l: 'btn-labels', a: 'btn-autorotate', r: 'btn-reset-cam', o: 'btn-lobes', m: 'btn-sound', t: 'btn-tour' };
        const key = e.key.toLowerCase();
        if (views[key]) this.setViewStyle(views[key]);
        else if (buttons[key]) document.getElementById(buttons[key])?.click();
        else return;
        e.preventDefault();
      }
    });

    // Speed Slider
    const speedSlider = document.getElementById('speed-slider') as HTMLInputElement;
    const speedValue = document.getElementById('speed-value')!;
    speedSlider.addEventListener('input', () => {
      const v = parseFloat(speedSlider.value);
      speedValue.textContent = `${v.toFixed(1)}×`;
      this.scene.setSpeed(v);
      this.eeg.setSpeed(v);
    });

    // Lobe colouring toggle
    document.getElementById('btn-lobes')!.addEventListener('click', () => {
      this.setLobes(!this.lobes);
      this.syncHash();
    });

    // Share current scene
    document.getElementById('btn-share')!.addEventListener('click', () => void this.copyShareLink());

    // Guided tour
    document.getElementById('btn-tour')!.addEventListener('click', () => {
      if (this.tourIndex >= 0) this.stopTour();
      else this.startTour(0);
    });
    document.getElementById('tour-prev')!.addEventListener('click', () => this.advanceTour(-1));
    document.getElementById('tour-next')!.addEventListener('click', () => this.advanceTour(1));
    document.getElementById('tour-stop')!.addEventListener('click', () => this.stopTour());
    // Any manual navigation ends the tour (programmatic selection never fires trusted clicks)
    const endTourOnUserNav = (e: Event) => {
      if (!e.isTrusted) return;
      const t = e.target as HTMLElement;
      if (t.closest('.selector-item, .mode-tab, .jump-region, .jump-pathway, .jump-emotion, .pin-label')) this.stopTour();
    };
    document.addEventListener('click', endTourOnUserNav, true);
    document.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement).closest?.('.mode-tab') && e.key.startsWith('Arrow')) this.stopTour();
    }, true);

    // Labels Toggle
    const labelsBtn = document.getElementById('btn-labels')!;
    labelsBtn.addEventListener('click', () => {
      this.showLabels = !this.showLabels;
      labelsBtn.classList.toggle('active', this.showLabels);
      labelsBtn.setAttribute('aria-pressed', String(this.showLabels));
      this.scene.setShowLabels(this.showLabels);
    });

    // Auto-Rotate Toggle
    const rotateBtn = document.getElementById('btn-autorotate')!;
    rotateBtn.addEventListener('click', () => {
      this.autoRotate = !this.autoRotate;
      rotateBtn.classList.toggle('active', this.autoRotate);
      rotateBtn.setAttribute('aria-pressed', String(this.autoRotate));
      this.scene.setAutoRotate(this.autoRotate);
    });

    // Reset Camera
    document.getElementById('btn-reset-cam')!.addEventListener('click', () => {
      this.scene.resetCamera();
    });

    // Soundscape Toggle
    const soundBtn = document.getElementById('btn-sound')!;
    soundBtn.addEventListener('click', () => {
      const on = this.sound.toggle();
      soundBtn.setAttribute('aria-pressed', String(on));
      volumePop.classList.toggle('hidden', !on);
      if (on) this.sound.setMood(this.currentMoodKey());
    });
    const volumePop = document.querySelector<HTMLElement>('.volume-pop')!;
    const volumeSlider = document.getElementById('volume-slider') as HTMLInputElement;
    volumeSlider.addEventListener('input', () => this.sound.setVolume(parseFloat(volumeSlider.value)));

    // Immersive Observation Mode Toggle
    const panelsBtn = document.getElementById('btn-toggle-panels')!;
    panelsBtn.addEventListener('click', () => {
      const immersive = document.body.classList.toggle('immersive-mode');
      panelsBtn.setAttribute('aria-pressed', String(immersive));
      this.scene.relayout(); // re-centre / re-fit the brain to the newly freed space
    });
  }

  private setViewStyle(style: ViewStyle): void {
    this.viewStyle = style;
    this.scene.applyViewStyle(style);
    document.querySelectorAll<HTMLButtonElement>('.view-modes .dock-btn').forEach((btn) => {
      const active = btn.dataset.view === style;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    this.syncHash();
  }

  public setMode(mode: AppMode): void {
    this.mode = mode;

    document.querySelectorAll<HTMLButtonElement>('.mode-tab').forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
      btn.tabIndex = active ? 0 : -1;
    });

    if (mode === 'anatomy') {
      this.leftKicker.textContent = `ANATOMICAL ATLAS · ${BRAIN_REGIONS.length} REGIONS`;
      this.leftTitle.textContent = '대뇌 · 변연계 · 심부 구조';
      this.atmosphere.style.boxShadow = 'none';
      this.sound.setMood('default');
      this.renderAnatomyList();
      this.selectRegion(this.activeRegionId);
    } else if (mode === 'pathways') {
      this.leftKicker.textContent = 'NEURAL PATHWAYS';
      this.leftTitle.textContent = '감각 · 기억 · 판단 회로';
      this.atmosphere.style.boxShadow = 'none';
      this.renderPathwayList();
      this.selectPathway(this.activePathwayId);
    } else {
      this.leftKicker.textContent = 'AFFECTIVE NEUROSCIENCE';
      this.leftTitle.textContent = '인생의 희노애락 · 감정 회로';
      this.renderEmotionList();
      this.selectEmotion(this.activeEmotionId);
    }
  }

  private currentMoodKey(): string {
    return this.mode === 'emotions' ? this.activeEmotionId : this.mode === 'pathways' ? this.activePathwayId : 'default';
  }

  private handleDirectRegionSelect(regionId: string): void {
    if (!REGION_MAP.has(regionId)) return;
    this.stopTour();
    this.activeRegionId = regionId;
    if (this.mode !== 'anatomy') {
      this.setMode('anatomy');
    } else {
      this.selectRegion(regionId);
    }
  }

  private handleRegionHover(regionId: string | null, x: number, y: number): void {
    if (!regionId) {
      this.tooltip.classList.add('hidden');
      return;
    }
    const reg = REGION_MAP.get(regionId);
    if (!reg) return;
    this.tooltipName.textContent = reg.nameKo;
    this.tooltipLatin.textContent = reg.nameEn;
    this.tooltip.style.left = `${x}px`;
    this.tooltip.style.top = `${y}px`;
    this.tooltip.classList.remove('hidden');
    // Open toward the left near the right edge so the tooltip never runs off-screen
    this.tooltip.classList.toggle('flip-x', x + this.tooltip.offsetWidth + 24 > window.innerWidth);
  }

  private handleLiveStageUpdate(stageIdx: number): void {
    // Tour: one full cascade per scene. A wrap from the last stage back to 0 while playing = done.
    if (this.tourIndex >= 0 && this.playing && stageIdx === 0 && this.stageCount > 1 && this.liveStageIndex === this.stageCount - 1) {
      this.advanceTour(1);
      return;
    }
    this.liveStageIndex = stageIdx;
    const stageEls = this.inspectorContent.querySelectorAll<HTMLElement>('.stage-item');
    stageEls.forEach((el, idx) => {
      const live = idx === stageIdx;
      el.classList.toggle('is-live', live);
      if (live) {
        el.setAttribute('aria-current', 'step');
        this.scrollStageIntoView(el);
      } else {
        el.removeAttribute('aria-current');
      }
    });
    if (stageIdx !== this.lastChimedStage) {
      this.lastChimedStage = stageIdx;
      if (this.playing && this.stageCount > 0) this.sound.chime(stageIdx);
    }
    // Emotion neurochemistry builds up as the cascade unfolds, peaking at the final stage
    if (this.mode === 'emotions' && this.stageCount > 0) {
      const k = 0.45 + 0.55 * ((stageIdx + 1) / this.stageCount);
      this.inspectorContent.querySelectorAll<HTMLElement>('.nt-fill').forEach((bar) => {
        bar.style.width = `${(Number(bar.dataset.level) * k).toFixed(1)}%`;
      });
    }
    this.inspectorContent.querySelectorAll<HTMLElement>('.tl-seg').forEach((seg, idx) => {
      seg.classList.toggle('is-live', idx === stageIdx);
      seg.classList.toggle('is-past', idx < stageIdx);
    });
    this.updateSheetLive();
  }

  private setPlaying(playing: boolean): void {
    this.playing = playing;
    this.applyPlaying();
  }

  /** Jump to a stage, pause there so it can be read, and frame its region. */
  private goToStage(index: number): void {
    if (this.stageCount === 0) return;
    const i = ((index % this.stageCount) + this.stageCount) % this.stageCount;
    this.scene.seekStage(i);
    this.setPlaying(false);
    this.handleLiveStageUpdate(i);
    const el = this.inspectorContent.querySelectorAll<HTMLElement>('.stage-item')[i];
    const reg = el?.dataset.region ? REGION_MAP.get(el.dataset.region) : undefined;
    if (reg) {
      this.scene.flyTo(reg.cameraOffset, [reg.position[0] * 0.3, reg.position[1] * 0.3, reg.position[2] * 0.3]);
    }
  }

  private stepStage(delta: number): void {
    this.lastInspectorUserScroll = Number.NEGATIVE_INFINITY; // explicit navigation: follow it
    this.goToStage(this.liveStageIndex + delta);
  }

  /** Per-frame cascade clock → "t = 65 ms" readout + progress fill. Writes the DOM only on change. */
  private handleTimeline(state: CascadeState): void {
    if (!this.tlClock || !this.tlFill || this.stageCount === 0) return;
    const ms = Math.round(state.tMs);
    if (ms !== this.lastTimelineMs) {
      this.lastTimelineMs = ms;
      this.tlClock.textContent = `t = ${ms} ms`;
      this.tlFill.style.transform = `scaleX(${(state.tMs / Math.max(1, state.totalMs)).toFixed(4)})`;
    }
    if (this.tourIndex >= 0) {
      const fill = document.getElementById('tour-progress-fill');
      if (fill) fill.style.transform = `scaleX(${((this.tourIndex + state.tMs / Math.max(1, state.totalMs)) / TOUR.length).toFixed(4)})`;
    }
    if (state.slowmo !== this.lastTimelineSlowmo && this.tlSlowmo) {
      this.lastTimelineSlowmo = state.slowmo;
      this.tlSlowmo.textContent = `실제 ${Math.round(state.totalMs)} ms · 슬로모션 ×${state.slowmo}`;
    }
  }

  /** Timeline bar markup: stage segments sized by their real latency share. */
  private renderTimeline(stages: { labelKo: string; timeMs: string }[]): string {
    const ends = stages.map((s) => parseLatencyMs(s.timeMs));
    const total = ends[ends.length - 1] || 1;
    const segs = ends
      .map((end, i) => {
        const start = i === 0 ? 0 : ends[i - 1];
        return `<span class="tl-seg ${i === 0 ? 'is-live' : ''}" style="left:${((start / total) * 100).toFixed(2)}%;width:${(((end - start) / total) * 100).toFixed(2)}%"></span>`;
      })
      .join('');
    return `
      <div class="cascade-timeline ${this.playing ? '' : 'is-paused'}">
        <div class="tl-head">
          <span class="tl-clock" aria-hidden="true">t = 0 ms</span>
          <span class="tl-slowmo"></span>
        </div>
        <div class="tl-row">
          <button type="button" class="tl-step" data-step="-1" aria-label="이전 단계" title="이전 단계 (←)">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><polygon points="16,5 6,12 16,19" /></svg>
          </button>
          <div class="tl-track" title="클릭하거나 드래그하여 시점 이동">
            ${segs}
            <span class="tl-fill"></span>
          </div>
          <button type="button" class="tl-step" data-step="1" aria-label="다음 단계" title="다음 단계 (→)">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><polygon points="8,5 18,12 8,19" /></svg>
          </button>
        </div>
      </div>`;
  }

  /** Bind the freshly rendered timeline: step buttons + click/drag scrubbing on the track. */
  private bindTimeline(totalMs: number): void {
    const root = this.inspectorContent.querySelector<HTMLElement>('.cascade-timeline');
    this.tlClock = root?.querySelector('.tl-clock') ?? null;
    this.tlSlowmo = root?.querySelector('.tl-slowmo') ?? null;
    this.tlFill = root?.querySelector('.tl-fill') ?? null;
    this.tlTotalMs = totalMs;
    this.lastTimelineMs = -1;
    this.lastTimelineSlowmo = -1;
    if (!root) return;

    root.querySelectorAll<HTMLButtonElement>('.tl-step').forEach((btn) => {
      btn.addEventListener('click', () => this.stepStage(Number(btn.dataset.step)));
    });

    const track = root.querySelector<HTMLElement>('.tl-track')!;
    const seekFromPointer = (e: PointerEvent) => {
      const r = track.getBoundingClientRect();
      const frac = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      this.scene.seekMs(frac * this.tlTotalMs);
    };
    track.addEventListener('pointerdown', (e) => {
      track.setPointerCapture(e.pointerId);
      this.setPlaying(false);
      this.lastInspectorUserScroll = Number.NEGATIVE_INFINITY;
      seekFromPointer(e);
    });
    track.addEventListener('pointermove', (e) => {
      if (track.hasPointerCapture(e.pointerId)) seekFromPointer(e);
    });
  }

  /**
   * Keep the live stage visible inside the inspector, without touching page scroll and
   * without overriding the reader: skipped for a few seconds after they scroll the panel themselves.
   */
  private scrollStageIntoView(el: HTMLElement): void {
    if (performance.now() - this.lastInspectorUserScroll < 4000) return;
    const container = this.inspectorContent;
    if (container.clientHeight === 0) return; // collapsed sheet / hidden panel
    const c = container.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const margin = 12;
    let delta = 0;
    if (r.bottom > c.bottom - margin) delta = r.bottom - c.bottom + margin;
    else if (r.top < c.top + margin) delta = r.top - c.top - margin;
    if (delta === 0) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    container.scrollBy({ top: delta, behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  /* =========================================================
     MOBILE BOTTOM SHEET
     ========================================================= */
  private isSheetOpen(): boolean {
    return this.inspector.classList.contains('is-expanded');
  }

  private setSheetOpen(open: boolean): void {
    this.inspector.classList.toggle('is-expanded', open);
    document.body.classList.toggle('sheet-open', open);
    this.sheetToggle.setAttribute('aria-expanded', String(open));
  }

  /** Called after each inspector render: title + context shown on the collapsed sheet handle. */
  private setSheetSummary(title: string, stageLabels: string[], fallbackLive: string): void {
    this.sheetTitle.textContent = title;
    this.liveStageLabels = stageLabels;
    this.lastChimedStage = -1;
    this.stageCount = stageLabels.length;
    this.sheetLive.dataset.fallback = fallbackLive;
    this.lastInspectorUserScroll = Number.NEGATIVE_INFINITY;
    this.inspectorContent.scrollTop = 0;
    this.updateSheetLive();
  }

  private updateSheetLive(): void {
    // Stage labels already carry their own "1." prefix; drop it since the counter shows the step
    const label = this.liveStageLabels[this.liveStageIndex]?.replace(/^\d+\.\s*/, '');
    this.sheetLive.textContent = label
      ? `${this.liveStageIndex + 1}/${this.liveStageLabels.length} · ${label}`
      : this.sheetLive.dataset.fallback ?? '';
  }

  /* =========================================================
     1. ANATOMY ATLAS MODE
     ========================================================= */
  private renderAnatomyList(): void {
    const groups: { key: BrainRegion['category']; label: string }[] = [
      { key: 'cortex', label: '대뇌 신피질 · Cortex' },
      { key: 'limbic', label: '변연계 · Limbic System' },
      { key: 'subcortical', label: '심부 피질하 · Subcortical' },
      { key: 'hindbrain', label: '후뇌 · Cerebellum & Brainstem' },
      { key: 'sensory', label: '감각 기관 · Sense Organs' },
    ];

    this.leftList.innerHTML = groups
      .map((g) => {
        const items = BRAIN_REGIONS.filter((r) => r.category === g.key);
        return `
          <div class="group-heading">${g.label}</div>
          ${items
            .map(
              (r) => `
            <button type="button" class="selector-item ${r.id === this.activeRegionId ? 'active' : ''}" data-id="${r.id}" aria-current="${r.id === this.activeRegionId}">
              <span class="item-swatch" style="background:${r.color}"></span>
              <div class="item-meta">
                <div class="item-name">${r.nameKo}</div>
                <div class="item-sub">${r.nameEn}</div>
              </div>
            </button>
          `
            )
            .join('')}
        `;
      })
      .join('');

    this.leftList.querySelectorAll<HTMLButtonElement>('.selector-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.id) this.selectRegion(btn.dataset.id);
      });
    });
  }

  private selectRegion(regionId: string): void {
    const reg = REGION_MAP.get(regionId);
    if (!reg) return;
    this.activeRegionId = regionId;

    this.leftList.querySelectorAll<HTMLButtonElement>('.selector-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.id === regionId);
      btn.setAttribute('aria-current', String(btn.dataset.id === regionId));
    });

    this.scene.focusRegion(regionId);
    this.eeg.detach();

    // Find pathways & emotions involving this region for seamless cross-exploration
    const relatedPathways = NEURAL_PATHWAYS.filter((p) => p.activeRegions.includes(regionId));
    const relatedEmotions = EMOTION_PROFILES.filter((e) => e.activeRegions.includes(regionId));

    this.inspectorContent.innerHTML = `
      <div class="insp-kicker-row">
        <span class="insp-kicker">${reg.categoryKo}</span>
        ${reg.brodmann ? `<span class="insp-metric">${reg.brodmann}</span>` : ''}
      </div>
      <div class="insp-title">${reg.nameKo}</div>
      <div class="insp-latin">${reg.nameEn}</div>
      <p class="insp-desc">${reg.summary}</p>

      <div class="insp-section">
        <div class="insp-section-title"><span>핵심 신경 기능</span></div>
        <ul class="fn-list">
          ${reg.functions.map((f) => `<li>${f}</li>`).join('')}
        </ul>
      </div>

      <div class="insp-section">
        <div class="insp-section-title"><span>주요 신경전달물질</span></div>
        <div class="chip-row">
          ${reg.neurotransmitters
            .map(
              (nt) =>
                `<span class="region-chip" style="cursor:default"><span class="pin-dot" style="background:${reg.color}"></span>${nt}</span>`
            )
            .join('')}
        </div>
      </div>

      <div class="insp-section">
        <div class="insp-section-title"><span>뇌과학 인사이트</span></div>
        <div class="fact-note">${reg.funFact}</div>
      </div>

      ${
        relatedPathways.length > 0 || relatedEmotions.length > 0
          ? `
        <div class="insp-section">
          <div class="insp-section-title"><span>연결된 신경 회로 탐색</span></div>
          <div class="chip-row">
            ${relatedPathways
              .map(
                (p) => `
              <button type="button" class="region-chip jump-pathway" data-id="${p.id}">
                <span class="pin-dot" style="background:${p.color}"></span>${p.nameKo}
              </button>
            `
              )
              .join('')}
            ${relatedEmotions
              .map(
                (e) => `
              <button type="button" class="region-chip jump-emotion" data-id="${e.id}">
                <span class="pin-dot" style="background:${e.color}"></span>${e.hanja} · ${e.nameKo.replace(/^.*·\s*/, '')}
              </button>
            `
              )
              .join('')}
          </div>
        </div>
      `
          : ''
      }
    `;

    this.setSheetSummary(reg.nameKo, [], reg.categoryKo);
    this.bindTimeline(0);
    this.syncHash();

    this.inspectorContent.querySelectorAll<HTMLButtonElement>('.jump-pathway').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.id) {
          this.activePathwayId = btn.dataset.id;
          this.setMode('pathways');
        }
      });
    });

    this.inspectorContent.querySelectorAll<HTMLButtonElement>('.jump-emotion').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.id) {
          this.activeEmotionId = btn.dataset.id;
          this.setMode('emotions');
        }
      });
    });
  }

  /* =========================================================
     2. SENSORY, MEMORY & JUDGMENT PATHWAYS MODE
     ========================================================= */
  private renderPathwayList(): void {
    const groups: { key: NeuralPathway['category']; label: string }[] = [
      { key: 'sensory', label: '감각 · 지각 회로 (Sensory)' },
      { key: 'cognition', label: '기억 · 판단 회로 (Cognition)' },
    ];

    this.leftList.innerHTML = groups
      .map((g) => {
        const items = NEURAL_PATHWAYS.filter((p) => p.category === g.key);
        return `
          <div class="group-heading">${g.label}</div>
          ${items
            .map(
              (p) => `
            <button type="button" class="selector-item ${p.id === this.activePathwayId ? 'active' : ''}" data-id="${p.id}" aria-current="${p.id === this.activePathwayId}">
              <span class="item-swatch" style="background:${p.color}"></span>
              <div class="item-meta">
                <div class="item-name">${p.nameKo}</div>
                <div class="item-sub">${p.tagline}</div>
                <div class="item-badge">전달 지연 ${p.totalLatencyMs} · ${p.stages.length}단계</div>
              </div>
            </button>
          `
            )
            .join('')}
        `;
      })
      .join('');

    this.leftList.querySelectorAll<HTMLButtonElement>('.selector-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.id) this.selectPathway(btn.dataset.id);
      });
    });
  }

  private selectPathway(pathwayId: string): void {
    const pathway = NEURAL_PATHWAYS.find((p) => p.id === pathwayId);
    if (!pathway) return;
    this.activePathwayId = pathwayId;
    this.liveStageIndex = 0;
    this.sound.setMood(pathwayId);

    this.leftList.querySelectorAll<HTMLButtonElement>('.selector-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.id === pathwayId);
      btn.setAttribute('aria-current', String(btn.dataset.id === pathwayId));
    });

    this.scene.setCircuit({
      tracts: pathway.tracts,
      activeRegions: pathway.activeRegions,
      stageRegions: pathway.stages.map((s) => s.regionId),
      stageTimesMs: pathway.stages.map((s) => parseLatencyMs(s.timeMs)),
      color: pathway.color,
      secondaryColor: pathway.secondaryColor,
      motionMode: 'flow',
      cameraPos: pathway.cameraPos,
      cameraTarget: pathway.cameraTarget,
    });

    this.inspectorContent.innerHTML = `
      <div class="insp-kicker-row">
        <span class="insp-kicker">${pathway.categoryKo}</span>
        <span class="insp-metric">총 전달 ${pathway.totalLatencyMs}</span>
      </div>
      <div class="insp-title">${pathway.nameKo}</div>
      <div class="insp-latin">${pathway.nameEn}</div>
      <p class="insp-desc">${pathway.description}</p>

      <div class="insp-section">
        <div class="insp-section-title">
          <span>실시간 뇌파 공명 (EEG)</span>
          <span>${pathway.eegBand}</span>
        </div>
        <div class="eeg-box">
          <div class="eeg-meta">
            <span>CORTICAL OSCILLATION</span>
            <span>~${pathway.eegHz} Hz</span>
          </div>
          <canvas id="eeg-canvas"></canvas>
        </div>
      </div>

      <div class="insp-section">
        <div class="insp-section-title">
          <span>신경 신호 전달 단계 (실시간 동기화)</span>
        </div>
        ${this.renderTimeline(pathway.stages)}
        <div class="stage-list">
          ${pathway.stages
            .map(
              (s, i) => `
            <button type="button" class="stage-item ${i === 0 ? 'is-live' : ''}" data-region="${s.regionId}"${i === 0 ? ' aria-current="step"' : ''}>
              <span class="stage-head">
                <span class="stage-label">${s.labelKo}</span>
                <span class="stage-time">${s.timeMs}</span>
              </span>
              <span class="stage-detail">${s.detail}</span>
            </button>
          `
            )
            .join('')}
        </div>
      </div>

      <div class="insp-section">
        <div class="insp-section-title"><span>활성 참여 영역 (클릭하여 해부 보기)</span></div>
        <div class="chip-row">
          ${pathway.activeRegions
            .map((rid) => {
              const r = REGION_MAP.get(rid);
              if (!r) return '';
              return `
                <button type="button" class="region-chip jump-region" data-id="${r.id}">
                  <span class="pin-dot" style="background:${r.color}"></span>${r.nameKo}
                </button>
              `;
            })
            .join('')}
        </div>
      </div>
    `;

    this.bindInspectorRegionLinks();
    this.setSheetSummary(pathway.nameKo, pathway.stages.map((s) => s.labelKo), pathway.categoryKo);
    this.bindTimeline(parseLatencyMs(pathway.stages[pathway.stages.length - 1].timeMs));
    this.syncHash();

    const eegCanvas = document.getElementById('eeg-canvas') as HTMLCanvasElement | null;
    if (eegCanvas) {
      this.eeg.configure({
        hz: pathway.eegHz,
        amplitude: pathway.eegAmplitude,
        color: pathway.color,
        secondaryColor: pathway.secondaryColor,
      });
      this.eeg.attach(eegCanvas);
    }
  }

  /* =========================================================
     3. EMOTIONS OF LIFE (희노애락) MODE
     ========================================================= */
  private renderEmotionList(): void {
    const groups: { key: EmotionProfile['group']; label: string }[] = [
      { key: 'core', label: '희노애락 · 핵심 감정 (喜怒哀樂)' },
      { key: 'life', label: '인생의 깊은 순간 (Life Moments)' },
    ];

    this.leftList.innerHTML = groups
      .map((g) => {
        const items = EMOTION_PROFILES.filter((e) => e.group === g.key);
        return `
          <div class="group-heading">${g.label}</div>
          ${items
            .map(
              (e) => `
            <button type="button" class="selector-item ${e.id === this.activeEmotionId ? 'active' : ''}" data-id="${e.id}" aria-current="${e.id === this.activeEmotionId}">
              <span class="item-hanja" style="color:${e.color}">${e.hanja}</span>
              <div class="item-meta">
                <div class="item-name">${e.nameKo}</div>
                <div class="item-sub">${e.poeticTitle}</div>
                <div class="item-badge">${e.eegBand}</div>
              </div>
            </button>
          `
            )
            .join('')}
        `;
      })
      .join('');

    this.leftList.querySelectorAll<HTMLButtonElement>('.selector-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.id) this.selectEmotion(btn.dataset.id);
      });
    });
  }

  private selectEmotion(emotionId: string): void {
    const emotion = EMOTION_PROFILES.find((e) => e.id === emotionId);
    if (!emotion) return;
    this.activeEmotionId = emotionId;
    this.liveStageIndex = 0;

    this.leftList.querySelectorAll<HTMLButtonElement>('.selector-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.id === emotionId);
      btn.setAttribute('aria-current', String(btn.dataset.id === emotionId));
    });

    // Map each emotion to its bespoke neurotransmitter particle choreography
    const motionMap: Record<string, 'rise' | 'surge' | 'drift' | 'harmony' | 'flow'> = {
      joy: 'rise',
      anger: 'surge',
      sorrow: 'drift',
      pleasure: 'harmony',
      love: 'rise',
      awe: 'harmony',
    };

    // Soft emotional aura around viewport edge
    this.atmosphere.style.boxShadow = `inset 0 0 150px ${emotion.ambientTint}`;
    this.sound.setMood(emotion.id);

    this.scene.setCircuit({
      tracts: emotion.tracts,
      activeRegions: emotion.activeRegions,
      stageRegions: emotion.stages.map((s) => s.regionId),
      stageTimesMs: emotion.stages.map((s) => parseLatencyMs(s.timeMs)),
      color: emotion.color,
      secondaryColor: emotion.secondaryColor,
      motionMode: motionMap[emotion.id] ?? 'flow',
      cameraPos: emotion.cameraPos,
      cameraTarget: emotion.cameraTarget,
    });

    this.inspectorContent.innerHTML = `
      <div class="insp-kicker-row">
        <span class="insp-kicker" style="color:${emotion.color}">EMOTIONAL CIRCUIT</span>
        <span class="insp-metric">심박 ${emotion.heartRateBpm}</span>
      </div>
      <div class="insp-title-row">
        <span class="insp-hanja-lg" style="color:${emotion.color}">${emotion.hanja}</span>
        <div>
          <div class="insp-title">${emotion.nameKo}</div>
          <div class="insp-latin">${emotion.nameEn}</div>
        </div>
      </div>

      <blockquote class="poetic-quote" style="border-left-color:${emotion.color}">
        ${emotion.poeticQuote}
      </blockquote>

      <p class="insp-desc">${emotion.neuroscience}</p>

      <div class="insp-section">
        <div class="insp-section-title">
          <span>신경전달물질 · 호르몬 스펙트럼</span>
          <span>단계별로 차오름 · 최종치</span>
        </div>
        <div class="nt-list">
          ${emotion.neurotransmitters
            .map(
              (nt) => `
            <div>
              <div class="nt-row-top">
                <span><span class="nt-name">${nt.nameKo}</span><span class="nt-en">${nt.nameEn}</span></span>
                <span class="nt-val">${nt.level}%</span>
              </div>
              <div class="nt-track">
                <div class="nt-fill" data-level="${nt.level}" style="width:${(nt.level * 0.45).toFixed(1)}%; background:${nt.color}"></div>
              </div>
              <div class="nt-role">${nt.role}</div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>

      <div class="insp-section">
        <div class="insp-section-title"><span>다른 감정과 비교</span></div>
        <div class="chip-row compare-picker">
          ${EMOTION_PROFILES.filter((e) => e.id !== emotion.id)
            .map(
              (e) => `
            <button type="button" class="region-chip compare-pick" data-id="${e.id}" aria-pressed="${e.id === this.compareEmotionId}">
              <span class="pin-dot" style="background:${e.color}"></span>${e.hanja} ${e.nameKo.replace(/^.*·\s*/, '')}
            </button>`
            )
            .join('')}
        </div>
        <div class="compare-body"></div>
      </div>

      <div class="insp-section">
        <div class="insp-section-title">
          <span>감정 뇌파 파동 (EEG)</span>
          <span>${emotion.eegBand}</span>
        </div>
        <div class="eeg-box">
          <div class="eeg-meta">
            <span>AFFECTIVE RESONANCE</span>
            <span>${emotion.eegHz} Hz</span>
          </div>
          <canvas id="eeg-canvas"></canvas>
        </div>
      </div>

      <div class="insp-section">
        <div class="insp-section-title">
          <span>뇌 속 감정 처리 단계</span>
        </div>
        ${this.renderTimeline(emotion.stages)}
        <div class="stage-list">
          ${emotion.stages
            .map(
              (s, i) => `
            <button type="button" class="stage-item ${i === 0 ? 'is-live' : ''}" data-region="${s.regionId}"${i === 0 ? ' aria-current="step"' : ''}>
              <span class="stage-head">
                <span class="stage-label">${s.labelKo}</span>
                <span class="stage-time">${s.timeMs}</span>
              </span>
              <span class="stage-detail">${s.detail}</span>
            </button>
          `
            )
            .join('')}
        </div>
      </div>

      <div class="insp-section">
        <div class="insp-section-title"><span>핵심 관여 부위</span></div>
        <div class="chip-row">
          ${emotion.activeRegions
            .map((rid) => {
              const r = REGION_MAP.get(rid);
              if (!r) return '';
              return `
                <button type="button" class="region-chip jump-region" data-id="${r.id}">
                  <span class="pin-dot" style="background:${r.color}"></span>${r.nameKo}
                </button>
              `;
            })
            .join('')}
        </div>
      </div>
    `;

    this.bindInspectorRegionLinks();
    this.setSheetSummary(`${emotion.hanja} ${emotion.nameKo}`, emotion.stages.map((s) => s.labelKo), emotion.poeticTitle);
    this.bindTimeline(parseLatencyMs(emotion.stages[emotion.stages.length - 1].timeMs));
    this.bindCompare(emotion);
    this.syncHash();

    const eegCanvas = document.getElementById('eeg-canvas') as HTMLCanvasElement | null;
    if (eegCanvas) {
      this.eeg.configure({
        hz: emotion.eegHz,
        amplitude: emotion.eegAmplitude,
        color: emotion.color,
        secondaryColor: emotion.secondaryColor,
      });
      this.eeg.attach(eegCanvas);
    }
  }

  /* =========================================================
     EMOTION COMPARISON
     ========================================================= */
  private bindCompare(emotion: EmotionProfile): void {
    if (this.compareEmotionId === emotion.id) this.compareEmotionId = null;
    this.inspectorContent.querySelectorAll<HTMLButtonElement>('.compare-pick').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id!;
        this.compareEmotionId = this.compareEmotionId === id ? null : id;
        this.inspectorContent.querySelectorAll<HTMLButtonElement>('.compare-pick').forEach((b) => {
          b.setAttribute('aria-pressed', String(b.dataset.id === this.compareEmotionId));
        });
        this.renderCompare(emotion);
        this.syncHash();
      });
    });
    this.renderCompare(emotion);
  }

  /** Side-by-side neurochemistry, rhythm and circuit overlap of the current vs. a chosen emotion. */
  private renderCompare(a: EmotionProfile): void {
    const body = this.inspectorContent.querySelector<HTMLElement>('.compare-body');
    if (!body) return;
    const b = this.compareEmotionId ? EMOTION_PROFILES.find((e) => e.id === this.compareEmotionId) : undefined;
    if (!b) {
      body.innerHTML = `<p class="compare-empty">감정을 하나 고르면 신경전달물질·뇌파·관여 부위를 나란히 비교합니다.</p>`;
      return;
    }
    const short = (e: EmotionProfile) => `${e.hanja} ${e.nameKo.replace(/^.*·\s*/, '')}`;
    const names = [...new Set([...a.neurotransmitters, ...b.neurotransmitters].map((n) => n.nameKo))];
    const level = (e: EmotionProfile, name: string) => e.neurotransmitters.find((n) => n.nameKo === name)?.level;
    const bars = names
      .map((name) => {
        const la = level(a, name);
        const lb = level(b, name);
        const cell = (v: number | undefined, color: string) =>
          `<div class="cmp-track"><div class="cmp-fill" style="width:${v ?? 0}%;background:${color}"></div></div>
           <span class="cmp-val">${v === undefined ? '—' : `${v}%`}</span>`;
        return `
          <div class="cmp-row">
            <span class="cmp-name">${name}</span>
            <div class="cmp-pair">
              <div class="cmp-line">${cell(la, a.color)}</div>
              <div class="cmp-line">${cell(lb, b.color)}</div>
            </div>
          </div>`;
      })
      .join('');
    const shared = a.activeRegions.filter((r) => b.activeRegions.includes(r));
    const onlyA = a.activeRegions.filter((r) => !b.activeRegions.includes(r));
    const onlyB = b.activeRegions.filter((r) => !a.activeRegions.includes(r));
    const chips = (ids: string[]) =>
      ids.length
        ? ids
            .map((id) => {
              const r = REGION_MAP.get(id);
              return r ? `<span class="cmp-chip"><span class="pin-dot" style="background:${r.color}"></span>${r.nameKo}</span>` : '';
            })
            .join('')
        : '<span class="cmp-none">없음</span>';

    body.innerHTML = `
      <div class="cmp-legend">
        <span><span class="pin-dot" style="background:${a.color}"></span>${short(a)}</span>
        <span><span class="pin-dot" style="background:${b.color}"></span>${short(b)}</span>
      </div>
      <div class="cmp-bars">${bars}</div>
      <table class="cmp-table">
        <tr><th></th><th>${short(a)}</th><th>${short(b)}</th></tr>
        <tr><td>뇌파</td><td>${a.eegBand}</td><td>${b.eegBand}</td></tr>
        <tr><td>대표 주파수</td><td>${a.eegHz} Hz</td><td>${b.eegHz} Hz</td></tr>
        <tr><td>심박</td><td>${a.heartRateBpm}</td><td>${b.heartRateBpm}</td></tr>
      </table>
      <div class="cmp-regions">
        <div><span class="cmp-label">공통 관여 부위</span>${chips(shared)}</div>
        <div><span class="cmp-label">${short(a)}에만</span>${chips(onlyA)}</div>
        <div><span class="cmp-label">${short(b)}에만</span>${chips(onlyB)}</div>
      </div>`;
  }

  private bindInspectorRegionLinks(): void {
    this.inspectorContent.querySelectorAll<HTMLButtonElement>('.jump-region').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.id) this.handleDirectRegionSelect(btn.dataset.id);
      });
    });

    // Clicking a stage seeks the cascade there, pauses, and frames that region
    this.inspectorContent.querySelectorAll<HTMLElement>('.stage-item').forEach((el, idx) => {
      el.addEventListener('click', () => this.goToStage(idx));
    });
  }
}

// Let the boot loader paint before the (CPU-heavy) procedural brain geometry is generated,
// then fade it out once the scene has rendered a couple of frames.
requestAnimationFrame(() => {
  setTimeout(() => {
    new CerebraApp();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => document.getElementById('boot-loader')?.classList.add('done'))
    );
  }, 0);
});
