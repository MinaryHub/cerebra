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
import type { MicroContext, NtKind } from './engine/MicroWorld';
import {
  DEFAULT_SLICE_STATE,
  formatSliceMm,
  type MriContrast,
  type SlicePreset,
  type SliceState,
} from './engine/MriSlicePlane';
import { CSF_STAGES } from './engine/CsfSystem';
import { VASCULAR_STAGES } from './engine/VascularSystem';

interface NtInfo {
  ko: string;
  en: string;
  color: string;
  ionColor: string;
  kind: NtKind;
  receptor: string;
  signal: string;
  effect: string;
}

/** Neurotransmitters shown at the synapse level (matched by Korean name in the data). */
const NT_INFO: [string, NtInfo][] = [
  ['글루탐산', { ko: '글루탐산', en: 'Glutamate', color: '#7dd3fc', ionColor: '#60a5fa', kind: 'excitatory', receptor: 'AMPA · NMDA 수용체', signal: 'Na⁺ · Ca²⁺ 유입', effect: '다음 뉴런을 흥분시킵니다' }],
  ['GABA', { ko: 'GABA', en: 'GABA', color: '#c4b5fd', ionColor: '#34d399', kind: 'inhibitory', receptor: 'GABA-A 수용체', signal: 'Cl⁻ 유입', effect: '다음 뉴런의 발화를 억제합니다' }],
  ['도파민', { ko: '도파민', en: 'Dopamine', color: '#fbbf24', ionColor: '#f472b6', kind: 'metabotropic', receptor: 'D1 · D2 수용체 (G단백질 연결)', signal: 'cAMP 2차 전령', effect: '보상과 동기의 신호를 조절합니다' }],
  ['세로토닌', { ko: '세로토닌', en: 'Serotonin', color: '#38bdf8', ionColor: '#a78bfa', kind: 'metabotropic', receptor: '5-HT 수용체 (대부분 G단백질 연결)', signal: '2차 전령 신호', effect: '기분과 정서적 안정을 조절합니다' }],
  ['노르에피네프린', { ko: '노르에피네프린', en: 'Norepinephrine', color: '#f87171', ionColor: '#fb923c', kind: 'metabotropic', receptor: 'α · β 아드레날린 수용체', signal: '2차 전령 신호', effect: '각성과 경계 상태를 끌어올립니다' }],
  ['아세틸콜린', { ko: '아세틸콜린', en: 'Acetylcholine', color: '#34d399', ionColor: '#60a5fa', kind: 'excitatory', receptor: '니코틴성 · 무스카린성 수용체', signal: 'Na⁺ 유입', effect: '주의와 기억 부호화를 돕습니다' }],
  ['엔도르핀', { ko: '엔도르핀', en: 'Endorphin', color: '#4ade80', ionColor: '#facc15', kind: 'metabotropic', receptor: 'μ-오피오이드 수용체', signal: '2차 전령 신호', effect: '통증을 누그러뜨리고 안도감을 줍니다' }],
  ['옥시토신', { ko: '옥시토신', en: 'Oxytocin', color: '#f9a8d4', ionColor: '#fde68a', kind: 'metabotropic', receptor: '옥시토신 수용체', signal: '2차 전령 신호', effect: '유대와 신뢰를 형성합니다' }],
];
const GLUTAMATE = NT_INFO[0][1];
const ntFromName = (name: string): NtInfo | undefined => NT_INFO.find(([k]) => name.includes(k))?.[1];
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
  private level = 0;
  private readonly microContent = document.getElementById('micro-content')!;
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

    // Pre-build the neuron/synapse levels once the brain is up, so zooming in is instant
    const idle = (cb: () => void) => {
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(cb, { timeout: 6000 });
      else setTimeout(cb, 2500); // Safari < 18 has no requestIdleCallback
    };
    window.setTimeout(() => idle(() => this.scene.prewarmMicro?.()), 1500);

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
          onLevelChange: (level, prevLevel) => this.handleLevelChange(level, prevLevel),
          onSynapseStage: (i) => this.handleSynapseStage(i),
          onRequestLevel: (level) => this.requestLevel(level),
          onCsfStageSelect: (stageIdx) => this.openCsfInspector(stageIdx),
          onVascularStageSelect: (stageIdx) => this.openVascularInspector(stageIdx),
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
    const sliceDrawer = document.getElementById('slice-drawer');
    if (this.sliceState.enabled && sliceDrawer && sliceDrawer.offsetHeight > 0) {
      area.bottom = Math.min(area.bottom, sliceDrawer.offsetTop - 8);
    }
    const tourBar = document.getElementById('tour-bar')!;
    if (this.tourIndex >= 0 && tourBar.offsetHeight > 0) {
      area.top = Math.max(area.top, tourBar.offsetTop + tourBar.offsetHeight + 8);
    }
    const contextHud = document.getElementById('scale-context-hud');
    if (this.level > 0 && contextHud && contextHud.offsetHeight > 0) {
      area.top = Math.max(area.top, contextHud.offsetTop + contextHud.offsetHeight + 8);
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
    // Magnification turret sits at the right edge of the free area
    const ladder = document.getElementById('scale-ladder');
    if (ladder && ladder.offsetWidth > 0 && !window.matchMedia('(max-width: 860px)').matches) {
      area.right = Math.min(area.right, ladder.offsetLeft - 12);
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

    // Restore interactive MRI cross-section state from deep link if present
    const sliceOn = params.get('slice') === '1';
    const sp = params.get('sp') as SlicePreset | null;
    const sm = params.get('sm') as MriContrast | null;
    const sd = Number(params.get('sd'));
    const saz = Number(params.get('saz'));
    const sel = Number(params.get('sel'));
    this.sliceState = {
      ...DEFAULT_SLICE_STATE,
      enabled: sliceOn,
      preset: sp && ['axial', 'sagittal', 'coronal', 'oblique'].includes(sp) ? sp : DEFAULT_SLICE_STATE.preset,
      contrast: sm && ['t1', 't2', 'cryo'].includes(sm) ? sm : DEFAULT_SLICE_STATE.contrast,
      position: Number.isFinite(sd) && params.has('sd') ? Math.max(-0.92, Math.min(0.92, sd)) : DEFAULT_SLICE_STATE.position,
      azimuth: Number.isFinite(saz) && params.has('saz') ? ((saz % 360) + 360) % 360 : DEFAULT_SLICE_STATE.azimuth,
      elevation: Number.isFinite(sel) && params.has('sel') ? Math.max(-85, Math.min(85, sel)) : DEFAULT_SLICE_STATE.elevation,
      flipped: params.get('sflip') === '1',
    };
    this.applySliceUI(false);
    if (sliceOn) {
      if (this.autoRotate) {
        this.autoRotate = false;
        const rotateBtn = document.getElementById('btn-autorotate');
        rotateBtn?.classList.remove('active');
        rotateBtn?.setAttribute('aria-pressed', 'false');
        this.scene.setAutoRotate(false);
      }
      if (params.get('salign') === '1') {
        this.scene.alignCameraToSlice?.();
      } else {
        this.flyToSliceOverview();
      }
    }

    const csfParam = params.get('csf');
    if (csfParam === '0') {
      this.setCsfFlow(false, false);
    } else if (csfParam === 'focus') {
      const st = Number(params.get('csfStage') ?? -1);
      this.openCsfInspector(Number.isFinite(st) ? st : -1);
    }

    const vascParam = params.get('vasc');
    if (vascParam === '0') {
      this.setVascularFlow(false, false);
    } else if (vascParam === 'focus') {
      const st = Number(params.get('vascStage') ?? -1);
      this.openVascularInspector(Number.isFinite(st) ? st : -1);
    }

    const zoom = Number(params.get('zoom') ?? 0);
    if (zoom > 0) this.requestLevel(Math.min(6, zoom));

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
    if (!this.vascularFlow) {
      params.set('vasc', '0');
    } else if (this.vascularFocus) {
      params.set('vasc', 'focus');
      if (this.vascularStage >= 0) params.set('vascStage', String(this.vascularStage));
    }
    if (!this.csfFlow) {
      params.set('csf', '0');
    } else if (this.csfFocus) {
      params.set('csf', 'focus');
      if (this.csfStage >= 0) params.set('csfStage', String(this.csfStage));
    }
    if (this.mode === 'emotions' && this.compareEmotionId) params.set('cmp', this.compareEmotionId);
    if (this.sliceState.enabled) {
      params.set('slice', '1');
      if (this.sliceState.preset !== 'axial') params.set('sp', this.sliceState.preset);
      params.set('sd', this.sliceState.position.toFixed(2));
      if (this.sliceState.contrast !== 't1') params.set('sm', this.sliceState.contrast);
      if (this.sliceState.flipped) params.set('sflip', '1');
      if (this.sliceState.preset === 'oblique') {
        params.set('saz', String(Math.round(this.sliceState.azimuth)));
        params.set('sel', String(Math.round(this.sliceState.elevation)));
      }
    }
    if (this.level > 0) params.set('zoom', String(this.level));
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

  private atlasMap = false;
  private vascularFlow = true;
  private vascularFocus = false;
  private vascularStage = -1;
  private csfFlow = true;
  private csfFocus = false;
  private csfStage = -1;
  private sliceState: SliceState = { ...DEFAULT_SLICE_STATE };

  private setVascularFlow(on: boolean, syncUrl = true): void {
    this.vascularFlow = on;
    const btn = document.getElementById('btn-vascular');
    if (btn) {
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    this.scene.setVascularFlow?.(on);
    if (!on && this.vascularFocus) {
      this.vascularFocus = false;
      this.vascularStage = -1;
      this.scene.setVascularSpotlight?.(false);
      if (this.mode === 'anatomy') this.selectRegion(this.activeRegionId);
      else if (this.mode === 'pathways') this.selectPathway(this.activePathwayId);
      else this.selectEmotion(this.activeEmotionId);
      return;
    }
    if (syncUrl) this.syncHash();
  }

  private openVascularInspector(stageIndex = -1): void {
    this.stopTour();
    if (this.csfFocus) {
      this.csfFocus = false;
      this.csfStage = -1;
      this.scene.setCsfSpotlight?.(false);
    }
    if (!this.vascularFlow) this.setVascularFlow(true, false);
    this.vascularFocus = true;
    this.vascularStage = stageIndex >= 0 && stageIndex < VASCULAR_STAGES.length ? stageIndex : -1;

    this.leftList.querySelectorAll<HTMLButtonElement>('.selector-item').forEach((btn) => {
      const isVascCard = btn.dataset.vasc === '1';
      btn.classList.toggle('active', isVascCard);
      btn.setAttribute('aria-current', String(isVascCard));
    });

    this.eeg.detach();
    this.bindTimeline(0);
    this.scene.setVascularSpotlight?.(true, this.vascularStage);

    if (this.vascularStage >= 0) {
      const st = VASCULAR_STAGES[this.vascularStage];
      this.scene.flyTo(st.cameraPos, st.cameraTarget);
    } else if (!this.sliceState.enabled) {
      this.scene.flyTo([3.75, 0.55, 2.85], [0.0, -0.16, -0.08]);
    }

    this.inspectorContent.innerHTML = `
      <div class="insp-kicker-row">
        <span class="insp-kicker" style="color:#f87171">CEREBROVASCULAR CIRCULATION</span>
        <span class="insp-metric">분당 ~750 mL 관류</span>
      </div>
      <div class="insp-title">뇌혈관계 · 윌리스 동맥륜 · 경막 정맥동</div>
      <div class="insp-latin">Internal Carotid, Vertebrobasilar, Circle of Willis, Cerebral Veins &amp; Dural Sinuses</div>
      <p class="insp-desc">뇌는 체중의 2%에 불과하지만 심박출량의 <strong>15%(분당 ~750 mL)</strong>와 전신 산소의 <strong>20%</strong>를 소비합니다. 앞쪽 <strong>내경동맥(ICA)</strong>과 뒤쪽 <strong>척추·기저동맥(VA–BA)</strong>이 뇌 바닥 <strong>윌리스 동맥륜</strong>에서 만나 3대 대뇌동맥(ACA·MCA·PCA)과 3대 소뇌동맥(SCA·AICA·PICA)으로 뻗어 나가며, 대사를 마친 정맥혈은 표재·심부 대뇌정맥(트롤라르·라베·갈렌)과 <strong>경막 정맥동 → 내경정맥</strong>으로 배출됩니다.</p>

      <div class="vasc-legend-row">
        <span class="vasc-legend-pill"><span class="vasc-dot artery"></span>산소화 동맥계 (수축기 맥파 박동류)</span>
        <span class="vasc-legend-pill"><span class="vasc-dot vein"></span>대뇌정맥 · 경막 정맥동 (연속 정맥 배출류)</span>
      </div>

      <div class="micro-card">
        <div><span>뇌혈류량 (CBF)</span><strong>~750 mL/분 (심박출량 15% · 하루 ~1,000 L)</strong></div>
        <div><span>대사 소비 비중</span><strong>체중 2%로 전신 산소 20% · 포도당 25% 소비</strong></div>
        <div><span>혈관 총연장 · 장벽</span><strong>동·정맥·모세혈관 ~640 km · 혈액뇌장벽(BBB)</strong></div>
      </div>

      <div class="insp-section">
        <div class="csf-overview-bar">
          <div class="insp-section-title" style="margin-bottom:0"><span>6단계 뇌혈류 경로 (클릭하여 혈관 포커스)</span></div>
          <button type="button" class="vasc-reset-stage ${this.vascularStage < 0 ? 'is-active' : ''}" id="btn-vasc-all-stages">전체 혈관</button>
        </div>
        <div class="stage-list">
          ${VASCULAR_STAGES.map(
            (s) => `
            <button type="button" class="stage-item vasc-stage-item ${this.vascularStage === s.index ? 'is-live' : ''}" data-vasc-stage="${s.index}"${this.vascularStage === s.index ? ' aria-current="step"' : ''}>
              <span class="stage-head">
                <span class="stage-label">${s.titleKo}</span>
                <span class="stage-time" style="color:${s.index === 5 ? '#93c5fd' : '#fda4af'}">${s.badge}</span>
              </span>
              <span class="stage-detail">${s.detailKo}</span>
            </button>`
          ).join('')}
        </div>
      </div>

      <div class="insp-section">
        <div class="insp-section-title"><span>임상 신경혈관 · 신경혈관 결합 (BOLD)</span></div>
        <div class="fact-note">중대뇌동맥(MCA) 근위부에서 직각으로 분지하는 <strong>렌즈핵선조체 관통동맥</strong>은 기저핵·내포에 혈액을 공급하며 고혈압성 뇌출혈·열공성 뇌경색의 대표 호발 부위입니다. 반면 시냅스가 발화하면 성상교세포·혈관주위세포가 세동맥을 즉시 확장시켜 국소 산소혈을 과공급하는데, 이것이 <strong>기능적 자기공명영상(fMRI BOLD)</strong>이 뇌 활동을 포착하는 원리입니다.</div>
        <button type="button" class="vasc-action-btn" id="btn-vasc-coronal-mri">관상면(Coronal T1) MRI + 윌리스륜 · 기저핵 관통동맥 단면 보기</button>
        <button type="button" class="vasc-action-btn" id="btn-vasc-zoom-bbb">100 µm 혈액뇌장벽(BBB) · 적혈구 모세혈관으로 확대 →</button>
        <button type="button" class="vasc-action-btn" id="btn-vasc-zoom-slab">1 cm 연막 동맥 · 관통 세동맥 단면으로 확대 →</button>
      </div>
    `;

    this.setSheetSummary('뇌혈관계 · 윌리스 동맥륜', VASCULAR_STAGES.map((s) => s.titleKo), '동맥 · 정맥 · 경막 정맥동');
    this.syncHash();

    this.inspectorContent.querySelector<HTMLButtonElement>('#btn-vasc-all-stages')?.addEventListener('click', () => {
      this.openVascularInspector(-1);
    });
    this.inspectorContent.querySelectorAll<HTMLButtonElement>('.vasc-stage-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.vascStage);
        this.openVascularInspector(this.vascularStage === idx ? -1 : idx);
      });
    });
    this.inspectorContent.querySelector<HTMLButtonElement>('#btn-vasc-coronal-mri')?.addEventListener('click', () => {
      this.sliceState.enabled = true;
      this.sliceState.preset = 'coronal';
      this.sliceState.position = 0.14;
      this.sliceState.contrast = 't1';
      this.sliceState.flipped = false;
      if (this.autoRotate) {
        this.autoRotate = false;
        const rotateBtn = document.getElementById('btn-autorotate');
        rotateBtn?.classList.remove('active');
        rotateBtn?.setAttribute('aria-pressed', 'false');
        this.scene.setAutoRotate(false);
      }
      this.applySliceUI(true);
      this.flyToSliceOverview();
    });
    this.inspectorContent.querySelector<HTMLButtonElement>('#btn-vasc-zoom-bbb')?.addEventListener('click', () => {
      this.requestLevel(3);
    });
    this.inspectorContent.querySelector<HTMLButtonElement>('#btn-vasc-zoom-slab')?.addEventListener('click', () => {
      this.requestLevel(1);
    });
  }

  private setCsfFlow(on: boolean, syncUrl = true): void {
    this.csfFlow = on;
    const btn = document.getElementById('btn-csf');
    if (btn) {
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    this.scene.setCsfFlow?.(on);
    if (!on && this.csfFocus) {
      this.csfFocus = false;
      this.csfStage = -1;
      this.scene.setCsfSpotlight?.(false);
      // Restore the current mode's regular inspector
      if (this.mode === 'anatomy') this.selectRegion(this.activeRegionId);
      else if (this.mode === 'pathways') this.selectPathway(this.activePathwayId);
      else this.selectEmotion(this.activeEmotionId);
      return;
    }
    if (syncUrl) this.syncHash();
  }

  private openCsfInspector(stageIndex = -1): void {
    this.stopTour();
    if (this.vascularFocus) {
      this.vascularFocus = false;
      this.vascularStage = -1;
      this.scene.setVascularSpotlight?.(false);
    }
    if (!this.csfFlow) this.setCsfFlow(true, false);
    this.csfFocus = true;
    this.csfStage = stageIndex >= 0 && stageIndex < CSF_STAGES.length ? stageIndex : -1;

    this.leftList.querySelectorAll<HTMLButtonElement>('.selector-item').forEach((btn) => {
      const isCsfCard = btn.dataset.csf === '1';
      btn.classList.toggle('active', isCsfCard);
      btn.setAttribute('aria-current', String(isCsfCard));
    });

    this.eeg.detach();
    this.bindTimeline(0);
    this.scene.setCsfSpotlight?.(true, this.csfStage);

    if (this.csfStage >= 0) {
      const st = CSF_STAGES[this.csfStage];
      this.scene.flyTo(st.cameraPos, st.cameraTarget);
    } else if (!this.sliceState.enabled) {
      this.scene.flyTo([3.85, 0.82, 2.85], [0.0, -0.14, -0.10]);
    }

    this.inspectorContent.innerHTML = `
      <div class="insp-kicker-row">
        <span class="insp-kicker" style="color:#22d3ee">CSF &amp; GLYMPHATIC CIRCULATION</span>
        <span class="insp-metric">일 ~500 mL 생성</span>
      </div>
      <div class="insp-title">뇌척수액(CSF) 순환 · 글림프 정화계</div>
      <div class="insp-latin">Ventricular System, Subarachnoid Pulsatile Flow &amp; Glymphatic Clearance</div>
      <p class="insp-desc">투명한 <strong>뇌척수액(Cerebrospinal Fluid)</strong>은 측뇌실·제3·제4뇌실의 <strong>맥락얼기</strong>에서 분비되어 4대 뇌실을 거친 뒤 지주막하강으로 나와 뇌와 척수를 감싸 흐르고, 정수리의 <strong>지주막 과립 → 상시상정맥동</strong>을 통해 정맥혈로 재흡수됩니다. 심장 박동(~1.1 Hz)과 호흡에 연동된 박동류를 이루며 충격 완충과 대사 노폐물 세척을 담당합니다.</p>

      <div class="micro-card">
        <div><span>일일 생성 · 보유량</span><strong>~500 mL/일 · 상시 ~150 mL (일 3.5회 교체)</strong></div>
        <div><span>부력 충격 보호</span><strong>실제 무게 ~1,400 g → 실효 하중 ~50 g</strong></div>
        <div><span>박동 추진 동력</span><strong>심장 수축기 뇌동맥 맥파 + 호흡 정맥압</strong></div>
      </div>

      <div class="insp-section">
        <div class="csf-overview-bar">
          <div class="insp-section-title" style="margin-bottom:0"><span>6단계 순환 경로 (클릭하여 구간 포커스)</span></div>
          <button type="button" class="csf-reset-stage ${this.csfStage < 0 ? 'is-active' : ''}" id="btn-csf-all-stages">전체 순환</button>
        </div>
        <div class="stage-list">
          ${CSF_STAGES.map(
            (s) => `
            <button type="button" class="stage-item csf-stage-item ${this.csfStage === s.index ? 'is-live' : ''}" data-csf-stage="${s.index}"${this.csfStage === s.index ? ' aria-current="step"' : ''}>
              <span class="stage-head">
                <span class="stage-label">${s.titleKo}</span>
                <span class="stage-time" style="color:#67e8f9">${s.badge}</span>
              </span>
              <span class="stage-detail">${s.detailKo}</span>
            </button>`
          ).join('')}
        </div>
      </div>

      <div class="insp-section">
        <div class="insp-section-title"><span>수면과 글림프 시스템 (Glymphatic · AQP4)</span></div>
        <div class="fact-note">깊은 비렘(NREM) 서파수면에 들어가면 뇌 세포 사이 간질 공간이 약 <strong>60% 확장</strong>됩니다. 이때 지주막하강의 뇌척수액이 관통동맥 주변 <strong>혈관주위공간(Virchow–Robin space)</strong>을 따라 뇌 조직 깊숙이 밀려 들어가 성상교세포 발끝의 <strong>아쿠아포린-4(AQP4)</strong> 수분 통로를 통해 깨어 있는 동안 쌓인 <strong>베타아밀로이드(Aβ)·타우 단백질</strong> 노폐물을 씻어냅니다.</div>
        <button type="button" class="csf-action-btn" id="btn-csf-sagittal-mri">정중 시상면(Sagittal T2) MRI 단면과 함께 보기</button>
        <button type="button" class="csf-action-btn" id="btn-csf-zoom-slab">1 cm 뇌막 · 지주막하 CSF 공간으로 확대 →</button>
      </div>
    `;

    this.setSheetSummary('뇌척수액(CSF) 순환', CSF_STAGES.map((s) => s.titleKo), '뇌실 · 지주막하 · 글림프계');
    this.syncHash();

    this.inspectorContent.querySelector<HTMLButtonElement>('#btn-csf-all-stages')?.addEventListener('click', () => {
      this.openCsfInspector(-1);
    });
    this.inspectorContent.querySelectorAll<HTMLButtonElement>('.csf-stage-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.csfStage);
        this.openCsfInspector(this.csfStage === idx ? -1 : idx);
      });
    });
    this.inspectorContent.querySelector<HTMLButtonElement>('#btn-csf-sagittal-mri')?.addEventListener('click', () => {
      this.sliceState.enabled = true;
      this.sliceState.preset = 'sagittal';
      this.sliceState.position = 0.0;
      this.sliceState.contrast = 't2';
      this.sliceState.flipped = false;
      if (this.autoRotate) {
        this.autoRotate = false;
        const rotateBtn = document.getElementById('btn-autorotate');
        rotateBtn?.classList.remove('active');
        rotateBtn?.setAttribute('aria-pressed', 'false');
        this.scene.setAutoRotate(false);
      }
      this.applySliceUI(true);
      this.flyToSliceOverview();
    });
    this.inspectorContent.querySelector<HTMLButtonElement>('#btn-csf-zoom-slab')?.addEventListener('click', () => {
      this.requestLevel(1);
    });
  }

  private setLobes(on: boolean): void {
    this.lobes = on;
    const btn = document.getElementById('btn-lobes')!;
    btn.setAttribute('aria-pressed', String(on));
    btn.classList.toggle('active', on);
    this.scene.setLobeColors(on);
  }

  private setAtlasMap(on: boolean): void {
    this.atlasMap = on;
    const btn = document.getElementById('btn-atlas');
    if (btn) {
      btn.setAttribute('aria-pressed', String(on));
      btn.classList.toggle('active', on);
    }
    this.scene.setAtlasOverview?.(on);
  }

  /** Smooth 3/4 vantage that reveals both the 3D outer hemisphere and the crisp MRI cut plane. */
  private flyToSliceOverview(): void {
    const f = this.sliceState.flipped ? -1 : 1;
    if (this.sliceState.preset === 'axial') {
      this.scene.flyTo([0.9, 3.6 * f, 1.85], [0, -0.14, 0]);
    } else if (this.sliceState.preset === 'sagittal') {
      this.scene.flyTo([3.9 * f, 0.45, 0.85], [0, -0.14, 0]);
    } else if (this.sliceState.preset === 'coronal') {
      this.scene.flyTo([0.75, 0.45, 3.9 * f], [0, -0.14, 0]);
    } else {
      this.scene.alignCameraToSlice?.();
    }
  }

  private applySliceUI(syncUrl = true): void {
    const s = this.sliceState;
    const btn = document.getElementById('btn-slice');
    if (btn) {
      btn.classList.toggle('active', s.enabled);
      btn.setAttribute('aria-pressed', String(s.enabled));
    }

    const drawer = document.getElementById('slice-drawer');
    if (drawer) drawer.classList.toggle('hidden', !s.enabled);
    document.body.classList.toggle('slice-active', s.enabled);

    document.querySelectorAll<HTMLButtonElement>('#slice-drawer [data-preset]').forEach((el) => {
      const active = el.dataset.preset === s.preset;
      el.classList.toggle('active', active);
      el.setAttribute('aria-pressed', String(active));
    });

    document.querySelectorAll<HTMLButtonElement>('#slice-drawer [data-contrast]').forEach((el) => {
      const active = el.dataset.contrast === s.contrast;
      el.classList.toggle('active', active);
      el.setAttribute('aria-pressed', String(active));
    });

    const flipBtn = document.getElementById('btn-slice-flip');
    if (flipBtn) {
      flipBtn.classList.toggle('active', s.flipped);
      flipBtn.setAttribute('aria-pressed', String(s.flipped));
    }

    const obliqueRow = document.getElementById('slice-oblique-row');
    if (obliqueRow) obliqueRow.classList.toggle('hidden', s.preset !== 'oblique');

    const posSlider = document.getElementById('slice-pos-slider') as HTMLInputElement | null;
    if (posSlider) posSlider.value = s.position.toFixed(2);
    const mmEl = document.getElementById('slice-pos-mm');
    if (mmEl) mmEl.textContent = formatSliceMm(s);

    const azSlider = document.getElementById('slice-az-slider') as HTMLInputElement | null;
    if (azSlider) azSlider.value = String(Math.round(s.azimuth));
    const azVal = document.getElementById('slice-az-val');
    if (azVal) azVal.textContent = `${Math.round(s.azimuth)}°`;

    const elSlider = document.getElementById('slice-el-slider') as HTMLInputElement | null;
    if (elSlider) elSlider.value = String(Math.round(s.elevation));
    const elVal = document.getElementById('slice-el-val');
    if (elVal) {
      const deg = Math.round(s.elevation);
      elVal.textContent = `${deg > 0 ? '+' : ''}${deg}°`;
    }

    this.scene.setSliceState?.(s);
    this.scene.relayout();
    if (syncUrl) this.syncHash();
  }

  private setSliceEnabled(on: boolean): void {
    this.sliceState.enabled = on;
    if (on) {
      // Pause auto-rotation for steady radiological reading (user can toggle 회전 back on anytime)
      if (this.autoRotate) {
        this.autoRotate = false;
        const rotateBtn = document.getElementById('btn-autorotate');
        rotateBtn?.classList.remove('active');
        rotateBtn?.setAttribute('aria-pressed', 'false');
        this.scene.setAutoRotate(false);
      }
      this.applySliceUI(true);
      this.flyToSliceOverview();
    } else {
      this.applySliceUI(true);
    }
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
      } else if (e.key === 'Escape' && this.level > 0) {
        this.requestLevel(this.level - 1);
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
      } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && this.level === 4) {
        e.preventDefault();
        this.stepSynapseStage(e.key === 'ArrowRight' ? 1 : -1);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        this.requestLevel(this.level + 1);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        this.requestLevel(this.level - 1);
      } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && this.stageCount > 0) {
        e.preventDefault();
        this.stepStage(e.key === 'ArrowRight' ? 1 : -1);
      } else {
        // Single-key shortcuts (also shown in each control's tooltip / aria-keyshortcuts)
        const views: Record<string, ViewStyle> = { '1': 'translucent', '2': 'split', '3': 'connectome', '4': 'cortex' };
        const buttons: Record<string, string> = {
          l: 'btn-labels',
          a: 'btn-autorotate',
          r: 'btn-reset-cam',
          o: 'btn-lobes',
          v: 'btn-vascular',
          c: 'btn-csf',
          x: 'btn-slice',
          m: 'btn-sound',
          t: 'btn-tour',
        };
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

    // Cortical territory shape outlines toggle
    document.getElementById('btn-atlas')?.addEventListener('click', () => {
      this.setAtlasMap(!this.atlasMap);
    });

    // 3D Cerebrovascular System toggle
    document.getElementById('btn-vascular')?.addEventListener('click', () => {
      const next = !this.vascularFlow;
      this.setVascularFlow(next);
      if (next) {
        this.openVascularInspector(-1);
        this.showToast('뇌혈관계(동맥·윌리스륜·정맥·정맥동) 및 혈류 표시');
      } else {
        this.showToast('뇌혈관계 표시 숨김');
      }
    });

    // 3D Cerebrospinal Fluid (CSF) circulation toggle
    document.getElementById('btn-csf')?.addEventListener('click', () => {
      const next = !this.csfFlow;
      this.setCsfFlow(next);
      if (next) {
        this.openCsfInspector(-1);
        this.showToast('뇌척수액(CSF) 순환 흐름 표시');
      } else {
        this.showToast('뇌척수액(CSF) 흐름 숨김');
      }
    });

    // 7T MRI Cross-Section controls
    document.getElementById('btn-slice')?.addEventListener('click', () => {
      this.setSliceEnabled(!this.sliceState.enabled);
    });

    document.querySelectorAll<HTMLButtonElement>('#slice-drawer [data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.preset as SlicePreset | undefined;
        if (!preset) return;
        this.sliceState.preset = preset;
        // Pick an iconic default anatomical depth for each preset plane
        if (preset === 'axial') this.sliceState.position = 0.08;
        else if (preset === 'sagittal') this.sliceState.position = 0.0;
        else if (preset === 'coronal') this.sliceState.position = 0.04;
        else this.sliceState.position = 0.0;
        this.applySliceUI(true);
        this.flyToSliceOverview();
      });
    });

    document.querySelectorAll<HTMLButtonElement>('#slice-drawer [data-contrast]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const contrast = btn.dataset.contrast as MriContrast | undefined;
        if (!contrast) return;
        this.sliceState.contrast = contrast;
        this.applySliceUI(true);
      });
    });

    const slicePosSlider = document.getElementById('slice-pos-slider') as HTMLInputElement | null;
    slicePosSlider?.addEventListener('input', () => {
      this.sliceState.position = parseFloat(slicePosSlider.value);
      this.applySliceUI(true);
    });

    const sliceAzSlider = document.getElementById('slice-az-slider') as HTMLInputElement | null;
    sliceAzSlider?.addEventListener('input', () => {
      this.sliceState.azimuth = parseFloat(sliceAzSlider.value);
      this.applySliceUI(true);
    });

    const sliceElSlider = document.getElementById('slice-el-slider') as HTMLInputElement | null;
    sliceElSlider?.addEventListener('input', () => {
      this.sliceState.elevation = parseFloat(sliceElSlider.value);
      this.applySliceUI(true);
    });

    document.getElementById('btn-slice-align')?.addEventListener('click', () => {
      this.scene.alignCameraToSlice?.();
    });

    document.getElementById('btn-slice-flip')?.addEventListener('click', () => {
      this.sliceState.flipped = !this.sliceState.flipped;
      this.applySliceUI(true);
      this.flyToSliceOverview();
    });

    // Magnification turret
    document.querySelectorAll<HTMLButtonElement>('.ladder-step').forEach((btn) => {
      btn.addEventListener('click', () => this.requestLevel(Number(btn.dataset.level)));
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
      this.setAtlasMap(true);
      this.renderAnatomyList();
      this.selectRegion(this.activeRegionId);
    } else if (mode === 'pathways') {
      this.leftKicker.textContent = 'NEURAL PATHWAYS';
      this.leftTitle.textContent = '감각 · 기억 · 판단 회로';
      this.atmosphere.style.boxShadow = 'none';
      this.setAtlasMap(false);
      this.renderPathwayList();
      this.selectPathway(this.activePathwayId);
    } else {
      this.leftKicker.textContent = 'AFFECTIVE NEUROSCIENCE';
      this.leftTitle.textContent = '인생의 희노애락 · 감정 회로';
      this.setAtlasMap(false);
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
    if (this.csfFocus || this.vascularFocus) return;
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

  /* =========================================================
     MULTI-SCALE ZOOM: brain (10 cm) → gyrus slab (1 cm) → column (1 mm) → synapse (1 µm)
     ========================================================= */
  /** Region + neurotransmitter the micro levels should show for the current selection. */
  private microContext(): { ctx: MicroContext; nt: NtInfo; regionName: string; regionId?: string } {
    let regionId: string | undefined;
    let nt: NtInfo = GLUTAMATE;
    let primary = '#38bdf8';
    let secondary = '#e8c47a';
    if (this.mode === 'anatomy') {
      const r = REGION_MAP.get(this.activeRegionId);
      regionId = r?.id;
      nt = r?.neurotransmitters.map(ntFromName).find(Boolean) ?? GLUTAMATE;
      primary = r?.color ?? primary;
    } else if (this.mode === 'pathways') {
      const p = NEURAL_PATHWAYS.find((x) => x.id === this.activePathwayId)!;
      regionId = p.stages[this.liveStageIndex]?.regionId;
      primary = p.color;
      secondary = p.secondaryColor;
    } else {
      const e = EMOTION_PROFILES.find((x) => x.id === this.activeEmotionId)!;
      regionId = e.stages[this.liveStageIndex]?.regionId;
      primary = e.color;
      secondary = e.secondaryColor;
      // The emotion's most elevated synaptic neurotransmitter (hormones like cortisol skipped)
      const ranked = [...e.neurotransmitters].sort((a, b) => b.level - a.level);
      nt = ranked.map((n) => ntFromName(n.nameKo)).find(Boolean) ?? GLUTAMATE;
    }
    const regionName = (regionId && REGION_MAP.get(regionId)?.nameKo) || '대뇌 피질';
    return {
      ctx: {
        regionId,
        regionName,
        primary,
        secondary,
        ntName: nt.ko,
        ntColor: nt.color,
        ionColor: nt.ionColor,
        ntKind: nt.kind,
      },
      nt,
      regionName,
      regionId,
    };
  }

  /** Whether the region shown at the network level is neocortex (the column model fits it). */
  private microIsCortical(): boolean {
    const name = this.microContext().regionName;
    const r = [...REGION_MAP.values()].find((x) => x.nameKo === name);
    return !r || r.category === 'cortex';
  }

  private transitionCardTimer = 0;

  private scaleMeta(): {
    short: string;
    scale: string;
    mag: string;
    title: string;
    originHtml: string;
    desc: string;
  }[] {
    const { regionName, nt } = this.microContext();
    return [
      {
        short: '뇌 전체 10cm',
        scale: '10 cm',
        mag: '×1',
        title: `${regionName} · 전체 뇌 아틀라스`,
        originHtml: `전체 뇌 관찰 중 — 선택한 부위의 <strong>⊕ 마커</strong>를 클릭하면 해당 이랑 단면으로 바로 확대됩니다.`,
        desc: '대뇌 반구·변연계·소뇌와 신경 경로 전체를 조망하는 기준 배율로 복귀했습니다.',
      },
      {
        short: '이랑 1cm',
        scale: '1 cm',
        mag: '×100',
        title: `${regionName} 이랑 · 3중 뇌막 · 6층 피질 절편`,
        originHtml: `확대 위치: <strong>${regionName}</strong> 표면 이랑(Gyrus)과 3중 뇌막을 절개한 1 cm 조직 단면`,
        desc: `${regionName} 표면을 감싸는 경막·지주막·연막 아래 6층 회백질과 백질 U-섬유 내부로 들어왔습니다.`,
      },
      {
        short: '기둥 1mm',
        scale: '1 mm',
        mag: '×1,000',
        title: `${regionName} 6층 피질 미세회로 기둥`,
        originHtml: `확대 위치: <strong>${regionName}</strong> 이랑 절단면 속 <strong>수직 피질 기둥(L1–L6) 1개</strong>와 모세혈관망`,
        desc: '1 cm 이랑 단면의 앞쪽 부조 피질 기둥 하나를 확대해 6개 세포층 신경망과 혈류(BOLD)를 관찰합니다.',
      },
      {
        short: '뉴런 100µm',
        scale: '100 µm',
        mag: '×10,000',
        title: `${regionName} 단일 피라미드 뉴런 · 교세포 · BBB`,
        originHtml: `확대 위치: <strong>${regionName}</strong> 피질 기둥 제5층의 <strong>단일 뉴런(세포핵·가시)</strong>과 혈액뇌장벽`,
        desc: '피질 기둥 속 뉴런 1개와 3종 교세포·모세혈관 단위입니다. 수상돌기 가시(→1 µm) 또는 세포핵(→2 nm DNA)을 확대할 수 있습니다.',
      },
      {
        short: '시냅스 1µm',
        scale: '1 µm',
        mag: '×100,000',
        title: `${regionName} 삼자 화학 시냅스 (${nt.ko})`,
        originHtml: `확대 위치: <strong>${regionName}</strong> 뉴런 <strong>수상돌기 가시(Spine) 끝의 시냅스 접합부 1개</strong>`,
        desc: `단일 뉴런 수상돌기 가시 끝에서 축삭 말단과 만나는 1 µm ${nt.ko} 화학 시냅스 전달 현장입니다.`,
      },
      {
        short: '분자 10nm',
        scale: '10 nm',
        mag: '×10,000,000',
        title: `${nt.ko} 시냅스 분자 나노기계 (20 nm 틈)`,
        originHtml: `확대 위치: <strong>${regionName}</strong> 시냅스 <strong>방출 활성대–시냅스후 치밀질 사이 20 nm 간극</strong>`,
        desc: '시냅스 소포 융합(SNARE)과 수용체 이온 통로 개방, 장기기억 효소 CaMKII가 작동하는 분자 나노 현장입니다.',
      },
      {
        short: 'DNA 2nm',
        scale: '2 nm',
        mag: '×50,000,000',
        title: `${regionName} 뉴런 세포핵 B-DNA 이중나선 · 뉴클레오좀`,
        originHtml: `확대 위치: <strong>${regionName}</strong> 뉴런 <strong>세포핵 내부 염색질(히스톤 뉴클레오좀 &amp; B-DNA 이중나선)</strong>`,
        desc: '시냅스 기억 신호(CaMKII → p-CREB)가 도달한 뉴런 세포핵 속 2 nm B-DNA 이중나선과 기억 유전자(BDNF·Arc) 전사 현장입니다.',
      },
    ];
  }

  private renderScaleContextHud(level: number): void {
    const hud = document.getElementById('scale-context-hud');
    const crumbEl = document.getElementById('scale-breadcrumb');
    const originEl = document.getElementById('scale-origin-note');
    if (!hud || !crumbEl || !originEl) return;

    if (level === 0) {
      hud.classList.add('hidden');
      return;
    }

    const metas = this.scaleMeta();
    crumbEl.innerHTML = metas
      .map(
        (m, idx) =>
          `${idx > 0 ? '<span class="crumb-sep" aria-hidden="true">›</span>' : ''}<button type="button" class="crumb-btn ${idx === level ? 'is-active' : ''}" data-level="${idx}" ${idx === level ? 'aria-current="step"' : ''}>${m.short}</button>`
      )
      .join('');
    crumbEl.querySelectorAll<HTMLButtonElement>('.crumb-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.requestLevel(Number(btn.dataset.level)));
    });
    originEl.innerHTML = metas[level]?.originHtml ?? '';
    hud.classList.remove('hidden');
  }

  private showScaleTransitionCard(level: number, prevLevel: number): void {
    const card = document.getElementById('scale-transition-card');
    const routeEl = document.getElementById('st-route');
    const titleEl = document.getElementById('st-title');
    const descEl = document.getElementById('st-desc');
    if (!card || !routeEl || !titleEl || !descEl || level === prevLevel) return;

    const metas = this.scaleMeta();
    const prev = metas[prevLevel] ?? metas[0];
    const cur = metas[level] ?? metas[0];
    const zoomIn = level > prevLevel;

    let route: string;
    if (prevLevel === 3 && level === 6) {
      route = '100 µm 뉴런 세포핵 내부 ──직접 확대──▶ 2 nm 유전체 B-DNA (×50,000,000)';
    } else if (prevLevel === 5 && level === 6) {
      route = '10 nm 시냅스 기억 신호(CaMKII) ──세포핵 추적──▶ 2 nm B-DNA (×50,000,000)';
    } else if (zoomIn) {
      route = `${prev.short} ──확대──▶ ${cur.scale} (${cur.mag})`;
    } else {
      route = `${prev.short} ──축소 복귀──▶ ${cur.scale} (${cur.mag})`;
    }

    routeEl.textContent = route;
    titleEl.textContent = cur.title;
    descEl.textContent = cur.desc;

    card.classList.add('is-visible');
    window.clearTimeout(this.transitionCardTimer);
    this.transitionCardTimer = window.setTimeout(() => {
      card.classList.remove('is-visible');
    }, 2800);
  }

  private requestLevel(level: number): void {
    const next = Math.max(0, Math.min(6, level));
    if (next === this.level || document.body.classList.contains('no-webgl')) return;
    this.stopTour();
    this.scene.setLevel(next, this.microContext().ctx);
  }

  private handleLevelChange(level: number, prevLevel = this.level): void {
    this.level = level;
    document.body.classList.toggle('micro', level > 0);
    document.querySelectorAll<HTMLButtonElement>('.ladder-step').forEach((b) => {
      b.setAttribute('aria-pressed', String(Number(b.dataset.level) === level));
    });
    this.inspectorContent.classList.toggle('hidden', level > 0);
    this.microContent.classList.toggle('hidden', level === 0);
    if (level > 0) this.renderMicroPanel();
    else this.updateSheetLive();
    this.renderScaleContextHud(level);
    this.showScaleTransitionCard(level, prevLevel);
    this.scene.relayout();
    this.syncHash();
  }

  /** Selection changed while zoomed in: recolour the micro world and refresh its panel. */
  private refreshMicro(): void {
    if (this.level === 0) return;
    this.scene.setMicroContext(this.microContext().ctx);
    this.renderMicroPanel();
    this.renderScaleContextHud(this.level);
  }

  private renderMicroPanel(): void {
    const { ctx, nt, regionName, regionId } = this.microContext();
    const back = `<button type="button" class="micro-nav" data-level="0">← 뇌 전체로</button>`;
    if (this.level === 1) {
      const regionNote =
        regionId === 'v1'
          ? '일차 시각 피질(V1)의 제4층(Layer IV)에는 시상 외측슬상핵에서 들어온 유수 섬유가 가로로 빽빽하게 모여 맨눈으로도 보이는 하얀 띠인 <strong>겐나리 선(Line of Gennari)</strong>을 형성합니다.'
          : regionId === 'm1'
            ? '일차 운동 피질(M1)은 제4층이 얇은 무과립 피질이며, 제5층(Layer V)에 척수까지 축삭을 뻗는 <strong>거대 Betz 피라미드 세포</strong>가 뚜렷하게 발달해 있습니다.'
            : regionId === 'hippocampus'
              ? '해마는 6층 신피질과 달리 분자층·피라미드층·다형층의 <strong>3층 고피질(Allocortex)</strong> 구조를 이루어 기억 통합 회로를 형성합니다.'
              : '인간 대뇌 신피질은 두께 약 2–4 mm의 6개 세포층(Layer I–VI)으로 이루어져 있으며, 그 아래 피질하 백질에서는 이웃 이랑을 잇는 곡선형 U-섬유 다발이 주행합니다.';

      this.sheetTitle.textContent = `${regionName} 이랑 단면`;
      this.sheetLive.textContent = '이랑 · 뇌막 · 6층 · 약 1 cm';
      this.microContent.innerHTML = `
        <div class="insp-kicker-row">
          <span class="insp-kicker">GYRUS &amp; MENINGES · ×100</span>
          <span class="insp-metric">약 1 cm</span>
        </div>
        <div class="insp-title">${regionName} 이랑 · 뇌막 절편</div>
        <div class="insp-latin">Meninges, Pial Vasculature &amp; 6-Layer Cortical Cutaway</div>
        <p class="insp-desc">대뇌 표면의 <strong>경막(Dura)–지주막(Arachnoid)–연막(Pia)</strong> 3중 뇌막과 뇌척수액(CSF)이 채워진 지주막하 공간을 계단식으로 벗겨 내고, 이랑(Gyrus)과 고랑(Sulcus)을 가로지르는 6층 피질 단면을 입체로 열었습니다. 연막 표면 동맥에서 갈라진 관통 세동맥은 피질 제4층 모세혈관망으로 혈류를 공급합니다.</p>
        <div class="insp-section">
          <div class="insp-section-title"><span>해부 구조 가이드</span></div>
          <ul class="micro-legend">
            <li><span class="pin-dot" style="background:#e6dccf"></span>경막 · 지주막 섬유주 — 뇌를 감싸는 3중 보호막과 지주막하 완충 공간</li>
            <li><span class="pin-dot" style="background:#22d3ee"></span>지주막하 CSF 박동류 · 글림프 유입 — 섬유주 사이 순환 및 혈관주위공간 세척</li>
            <li><span class="pin-dot" style="background:#d93842"></span>연막 동맥 · 관통 세동맥 — 혈관주위공간을 따라 피질로 혈류 공급</li>
            <li><span class="pin-dot" style="background:#d4988a"></span>대뇌 피질 6층 (Layer I–VI) — 세포 밀도와 크기가 층별로 분화</li>
            <li><span class="pin-dot" style="background:#f3e6da"></span>피질하 백질 (U-섬유) — 이웃 이랑을 연결하는 유수 축삭 다발</li>
            <li><span class="pin-dot" style="background:${ctx.primary}"></span>절단면 부조 피질 기둥 — 아래 1 mm 신경망으로 바로 이어지는 영역</li>
          </ul>
        </div>
        <div class="insp-section">
          <div class="insp-section-title"><span>선택 영역 조직학 특징</span></div>
          <div class="fact-note">${regionNote}</div>
        </div>
        <div class="micro-actions">
          ${back}
          <button type="button" class="micro-nav primary" data-level="2">피질 기둥으로 확대 →</button>
        </div>`;
    } else if (this.level === 2) {
      const colNote =
        regionId === 'v1'
          ? '현재 V1 모드로 <strong>제4층 겐나리 선(황금빛 유수 띠)</strong>이 강조되어 있습니다. 시상 입력이 L4에 도착해 L2/3·L5로 수직 전파됩니다.'
          : regionId === 'm1'
            ? '현재 M1 모드로 <strong>제5층 거대 Betz 피라미드 세포</strong>의 세포체가 확대되어 표시됩니다.'
            : regionId === 'hippocampus'
              ? '해마 CA 피라미드 층의 밀집된 흥분성 회로와 억제성 조절 균형을 보여줍니다.'
              : '시상에서 올라온 구심 축삭이 제4층으로 입력을 전달하고, L2/3 연합 뉴런과 L5 출력 피라미드 뉴런이 수직 기둥 회로를 이룹니다.';

      this.sheetTitle.textContent = `${regionName}의 피질 기둥`;
      this.sheetLive.textContent = '피질 기둥 · 약 1 mm';
      this.microContent.innerHTML = `
        <div class="insp-kicker-row">
          <span class="insp-kicker">CORTICAL COLUMN · ×1,000</span>
          <span class="insp-metric">약 1 mm</span>
        </div>
        <div class="insp-title">${regionName}의 6층 피질 기둥</div>
        <div class="insp-latin">${this.microIsCortical() ? '6-Layer Cortical Microcircuit & Capillary Bed' : 'Neural Microcircuit & Microvasculature'}</div>
        <p class="insp-desc">${this.microIsCortical() ? '1 cm 이랑 절편 속 6층 피질 기둥 하나를 10배 더 확대했습니다.' : `${regionName}의 신경 조직과 미세혈관을 모식적으로 확대했습니다.`} ${colNote} 뉴런 활동이 높아질수록 주변 <strong>피질 모세혈관망</strong>의 산소화 혈류(BOLD)가 함께 빨라지는 신경혈관 결합이 일어납니다.</p>
        <div class="insp-section">
          <div class="insp-section-title"><span>화면 읽는 법</span></div>
          <ul class="micro-legend">
            <li><span class="pin-dot" style="background:${ctx.primary}"></span>피라미드 뉴런 (L2/3 · L5 · L6) — 흥분성 (글루탐산)</li>
            <li><span class="pin-dot" style="background:#b49cff"></span>사이 뉴런 — 억제성 (GABA) 균형 조절</li>
            <li><span class="pin-dot" style="background:#f59e0b"></span>시상-피질 입력 축삭 (L4) — 백질에서 제4층으로 상승</li>
            <li><span class="pin-dot" style="background:#ef4444"></span>피질 모세혈관망 — 발화 활동에 연동되는 산소화 혈류(BOLD)</li>
            <li><span class="pin-dot" style="background:${ctx.secondary}"></span>축삭 끝의 점 · 랑비에 결절 — 도약 전도와 시냅스 전달</li>
          </ul>
        </div>
        <div class="insp-section">
          <div class="insp-section-title"><span>숫자로 보는 뇌</span></div>
          <div class="chip-row">
            <span class="region-chip">뉴런 약 860억 개</span>
            <span class="region-chip">시냅스 약 100조 개</span>
            <span class="region-chip">피질 1 mm³당 뉴런 ~5만 개</span>
            <span class="region-chip">모세혈관 총연장 ~640 km</span>
          </div>
        </div>
        <div class="micro-actions">
          <button type="button" class="micro-nav" data-level="1">← 이랑 단면으로</button>
          <button type="button" class="micro-nav primary" data-level="3">단일 뉴런으로 확대 →</button>
        </div>`;
    } else if (this.level === 3) {
      const unitNote =
        regionId === 'm1'
          ? '일차 운동 피질(M1)의 <strong>거대 Betz 피라미드 세포</strong>는 지름이 최대 100 µm에 이르는 뇌 최대 규모의 세포체와 두꺼운 피질척수로 수초 축삭을 지녀 초속 최대 100 m로 운동 명령을 전달합니다.'
          : regionId === 'v1'
            ? '일차 시각 피질(V1) 뉴런은 수상돌기 가시마다 시각 특징(방향·대비)을 선별하는 정교한 흥분성 시냅스 입력을 통합합니다.'
            : regionId === 'hippocampus'
              ? '해마 CA 피라미드 뉴런은 첨단·기저 수상돌기 가시에서 장기강화(LTP)를 일으켜 새로운 일화 기억을 각인합니다.'
              : '수상돌기 가시에서 모인 시냅스 전위가 축삭기시부(AIS) 임계값을 넘으면 활동전위가 점화되어 랑비에 결절을 따라 도약전도되고, 성상교세포 Ca²⁺ 신호가 혈액뇌장벽 모세혈관의 적혈구 산소 공급을 가속합니다.';

      this.sheetTitle.textContent = `${regionName} 단일 뉴런 · BBB`;
      this.sheetLive.textContent = '단일 뉴런 · 교세포 · BBB · 약 100 µm';
      this.microContent.innerHTML = `
        <div class="insp-kicker-row">
          <span class="insp-kicker">NEURO-GLIAL-VASCULAR UNIT · ×10,000</span>
          <span class="insp-metric">약 100 µm</span>
        </div>
        <div class="insp-title">${regionName} 단일 뉴런 · 교세포 · 혈액뇌장벽</div>
        <div class="insp-latin">Single Neuron, 3 CNS Glial Lineages, Nodes of Ranvier &amp; BBB Capillary</div>
        <p class="insp-desc">피질 기둥 속 뉴런 하나와 그 뉴런을 살리고 지탱하는 <strong>신경-교세포-혈관 단위(Neurovascular Unit)</strong>를 10배 확대했습니다. 반투명 세포체 내부의 <strong>핵·인·니슬소체(조면소포체)·골지체·미토콘드리아</strong>부터 <strong>축삭기시부(AIS) 발화</strong>, <strong>희소돌기아교세포의 수초 형성과 랑비에 결절 도약전도</strong>, <strong>성상교세포 혈관종족·주위세포·내피 치밀이음부가 이루는 혈액뇌장벽(BBB)</strong>까지 실시간으로 맞물려 작동합니다.</p>
        <div class="insp-section">
          <div class="insp-section-title"><span>세포 · 미세구조 가이드</span></div>
          <ul class="micro-legend">
            <li><span class="pin-dot" style="background:${ctx.primary}"></span>피라미드 뉴런 · 소기관 — 핵·인·니슬소체·골지체 및 수상돌기 가시</li>
            <li><span class="pin-dot" style="background:#fbbf24"></span>축삭기시부(AIS) · 랑비에 결절 — 고밀도 Na⁺ 채널 발화 및 도약전도</li>
            <li><span class="pin-dot" style="background:#c4b5fd"></span>희소돌기아교세포 — 여러 축삭 마디를 동시에 감싸 다층 수초 형성</li>
            <li><span class="pin-dot" style="background:#2dd4bf"></span>성상교세포 · 혈관종족 — 삼자 시냅스와 모세혈관을 잇는 Ca²⁺ 파동</li>
            <li><span class="pin-dot" style="background:#dc2626"></span>혈액뇌장벽(BBB) · 적혈구 — 치밀이음부 내피·주위세포와 양오목 적혈구</li>
            <li><span class="pin-dot" style="background:#f472b6"></span>미세아교세포 — 돌기를 뻗어 시냅스 미세환경을 상시 면역 감시</li>
          </ul>
        </div>
        <div class="insp-section">
          <div class="insp-section-title"><span>생리학 포인트</span></div>
          <div class="fact-note">${unitNote}</div>
        </div>
        <div class="micro-actions">
          <button type="button" class="micro-nav" data-level="2">← 피질 기둥으로</button>
          <button type="button" class="micro-nav primary" data-level="4">가시 시냅스(1 µm) →</button>
          <button type="button" class="micro-nav" data-level="6">세포핵 DNA(2 nm) →</button>
        </div>`;
    } else if (this.level === 4) {
      const k = nt.kind;
      const stages: [string, string, string][] = [
        ['활동전위 도착', '0 ms', '축삭을 따라 달려온 전기 신호가 시냅스 전 말단의 막을 탈분극시킵니다.'],
        ['Ca²⁺ 채널 개방', '~0.1 ms', '전압 개폐성 칼슘 채널이 열리고 Ca²⁺가 말단 안으로 밀려 들어옵니다. 이것이 방출의 방아쇠입니다.'],
        ['소포 융합 · 방출', '~0.2 ms', `SNARE 단백질이 시냅스 소포를 세포막에 융합시키고, 소포 하나에 담긴 수천 개의 ${nt.ko} 분자가 시냅스 틈으로 쏟아집니다.`],
        ['확산 · 수용체 결합', '~0.5 ms', `${nt.ko} 분자가 약 20 nm의 틈을 확산해 건너 시냅스 후 막의 ${nt.receptor}에 결합합니다.`],
        k === 'excitatory'
          ? ['이온 유입 · 흥분성 전위', '~1–2 ms', `수용체 통로가 열려 ${nt.signal}이 일어나고, 막이 탈분극되며 흥분성 시냅스 후 전위(EPSP)가 생깁니다. 이런 신호가 충분히 모이면 다음 뉴런이 발화합니다.`]
          : k === 'inhibitory'
            ? ['이온 유입 · 억제성 전위', '~1–2 ms', '수용체 통로로 Cl⁻이 들어와 막이 과분극되고, 억제성 시냅스 후 전위(IPSP)가 다음 뉴런의 발화를 막습니다.']
            : ['G단백질 · 2차 전령', '수십–수백 ms', `수용체가 G단백질을 활성화해 ${nt.signal}가 퍼지고, 이온 통로와 유전자 발현을 천천히, 오래 조절합니다. ${nt.effect}.`],
        ['재흡수 · 분해 · 재활용', '수 ms', `남은 신경전달물질은 수송체로 재흡수되거나 효소로 분해되어 신호가 끝나고, 소포는 다시 채워져 다음 신호를 기다립니다.${nt.ko === '세로토닌' ? ' (SSRI 계열 항우울제가 막는 것이 바로 이 재흡수입니다.)' : ''}`],
      ];
      this.sheetTitle.textContent = `${nt.ko} 시냅스`;
      this.sheetLive.textContent = '시냅스 · 약 1 µm';
      this.microContent.innerHTML = `
        <div class="insp-kicker-row">
          <span class="insp-kicker" style="color:${nt.color}">SYNAPSE · ×100,000</span>
          <span class="insp-metric">틈 약 20 nm</span>
        </div>
        <div class="insp-title">${nt.ko} 시냅스</div>
        <div class="insp-latin">${nt.en} Synapse · ${regionName}</div>
        <div class="micro-card">
          <div><span>수용체</span><strong>${nt.receptor}</strong></div>
          <div><span>시냅스 후 신호</span><strong>${nt.signal}</strong></div>
          <div><span>작용</span><strong>${nt.effect}</strong></div>
        </div>
        <div class="insp-section">
          <div class="insp-section-title"><span>신호 전달 6단계 (실시간 동기화)</span></div>
          <div class="stage-list">
            ${stages
              .map(
                ([label, time, detail], i) => `
              <button type="button" class="stage-item syn-stage" data-i="${i}">
                <span class="stage-head"><span class="stage-label">${i + 1}. ${label}</span><span class="stage-time">${time}</span></span>
                <span class="stage-detail">${detail}</span>
              </button>`
              )
              .join('')}
          </div>
        </div>
        <div class="insp-section">
          <div class="insp-section-title"><span>뇌과학 인사이트</span></div>
          <div class="fact-note">시냅스 틈의 폭은 약 20 nm로, 머리카락 굵기의 4,000분의 1입니다. 신호가 이 틈을 건너는 데 걸리는 시간(시냅스 지연)은 약 0.5 ms입니다.</div>
        </div>
        <div class="micro-actions">
          <button type="button" class="micro-nav" data-level="3">← 단일 뉴런으로</button>
          <button type="button" class="micro-nav primary" data-level="5">분자 복합체로 확대 →</button>
        </div>`;
      this.microContent.querySelectorAll<HTMLButtonElement>('.syn-stage').forEach((b) => {
        b.addEventListener('click', () => {
          this.scene.seekSynapseStage(Number(b.dataset.i));
          this.setPlaying(false);
          this.handleSynapseStage(Number(b.dataset.i));
        });
      });
    } else if (this.level === 5) {
      const receptorDetail =
        nt.kind === 'inhibitory'
          ? `억제성 <strong>GABA_A 5량체 수용체</strong>가 게피린(Gephyrin) 격자 위에 고정되어 Cl⁻ 이온을 빠르게 통과시키며 막을 과분극시킵니다.`
          : nt.kind === 'metabotropic'
            ? `신경조절물질(${nt.ko})이 <strong>7-막관통 GPCR</strong>에 결합하면 세포질 쪽 <strong>Gα 서브유닛</strong>이 분리·활주하여 2차 전령 신호탄(${nt.signal})을 증폭합니다.`
            : `<strong>AMPA 수용체</strong>로 유입된 Na⁺가 시냅스 후 인지질 이중층을 탈분극시키면, <strong>NMDA 수용체</strong> 통로를 막고 있던 초록빛 <strong>Mg²⁺ 마개</strong>가 정전기적 반발로 튕겨 나가며 Ca²⁺가 쏟아져 들어옵니다(헤브 학습의 분자 동시성 검출기).`;

      this.sheetTitle.textContent = `${nt.ko} 시냅스 분자 나노`;
      this.sheetLive.textContent = '분자 복합체 · 약 10 nm (×10,000,000)';
      this.microContent.innerHTML = `
        <div class="insp-kicker-row">
          <span class="insp-kicker" style="color:${nt.color}">MOLECULAR NANODOMAIN · ×10,000,000</span>
          <span class="insp-metric">약 10 nm</span>
        </div>
        <div class="insp-title">${nt.ko} 시냅스 초미세 분자 기계</div>
        <div class="insp-latin">Active-Zone SNARE Nanomachinery, Lipid Bilayer &amp; PSD-95 / CaMKII Lattice</div>
        <p class="insp-desc">10 cm 대뇌 표면에서 <strong>1,000만 배</strong> 확대한 초저온 전자단층촬영(Cryo-ET) 수준의 분자 세계입니다. 개별 <strong>인지질 이중층 분자(친수성 머리·소수성 지방산 꼬리)</strong>로 이루어진 막 위에서 단백질 나노기계들이 원자적 정밀도로 맞물려 기억과 감각의 물리적 실체를 만들어 냅니다.</p>
        <div class="insp-section">
          <div class="insp-section-title"><span>핵심 단백질 나노기계</span></div>
          <ul class="micro-legend">
            <li><span class="pin-dot" style="background:#7dd3fc"></span>인지질 이중층 · 40 nm 소포 — V-ATPase 회전 양성자 펌프와 소포 수송체</li>
            <li><span class="pin-dot" style="background:#f43f5e"></span>SNARE 4중 나선 · 시냅토태그민 — Ca²⁺ 결합 즉시 지퍼처럼 꼬이며 융합공 개방</li>
            <li><span class="pin-dot" style="background:#f59e0b"></span>Ca_v2.1 채널 · RIM 테더 — 소포에서 ~15 nm 거리에 고정된 칼슘 나노도메인</li>
            <li><span class="pin-dot" style="background:#cbd5e1"></span>뉴렉신–뉴롤리긴 교량 — 20 nm 시냅스 틈의 방출점과 수용체를 정밀 정렬</li>
            <li><span class="pin-dot" style="background:#34d399"></span>수용체 개폐 · Mg²⁺ 블록 — 리간드 조개껍질(LBD) 닫힘과 채널 공극 확장</li>
            <li><span class="pin-dot" style="background:#fbbf24"></span>PSD-95 · Shank · CaMKII 12량체 — Ca²⁺ 유입 시 꽃잎처럼 펼쳐지며 기억(LTP) 각인</li>
          </ul>
        </div>
        <div class="insp-section">
          <div class="insp-section-title"><span>분자 동역학 메커니즘</span></div>
          <div class="fact-note">${receptorDetail}</div>
        </div>
        <div class="micro-actions">
          <button type="button" class="micro-nav" data-level="4">← 시냅스(1 µm)로</button>
          <button type="button" class="micro-nav primary" data-level="6">세포핵 DNA로 확대 →</button>
        </div>`;
    } else {
      this.sheetTitle.textContent = `${regionName} 뉴런 B-DNA 이중나선`;
      this.sheetLive.textContent = '유전체 B-DNA · 약 2 nm (×50,000,000)';
      this.microContent.innerHTML = `
        <div class="insp-kicker-row">
          <span class="insp-kicker" style="color:#a78bfa">GENOMIC B-DNA &amp; CHROMATIN · ×50,000,000</span>
          <span class="insp-metric">지름 2.0 nm</span>
        </div>
        <div class="insp-title">${regionName} 뉴런 유전체 · B-DNA 이중나선</div>
        <div class="insp-latin">Watson–Crick B-DNA Double Helix, Nucleosome &amp; Epigenetic Transcription</div>
        <p class="insp-desc">10 cm 대뇌에서 <strong>5,000만 배</strong> 확대한 뉴런 세포핵 내부의 생명 설계도입니다. 인간 뉴런 1개의 핵(지름 약 6 µm) 안에는 총길이 약 <strong>2 m(약 30억 염기쌍)</strong>의 DNA가 히스톤 단백질에 감겨 있으며, 시냅스의 CaMKII·MAPK 신호가 핵으로 도달하면 장기기억 유전자(<strong>BDNF · Arc · c-Fos</strong>)가 전사됩니다.</p>

        <div class="micro-card">
          <div><span>나선 지름 · 방향</span><strong>2.0 nm · 오른손 이중나선 (B-DNA)</strong></div>
          <div><span>1회전 주기 · 각도</span><strong>3.4 nm (10.5 염기쌍 · 쌍당 34.3°)</strong></div>
          <div><span>염기쌍 간격 · 홈</span><strong>0.34 nm · 주홈 2.2 nm / 부홈 1.2 nm</strong></div>
        </div>

        <div class="insp-section">
          <div class="insp-section-title"><span>DNA 5대 핵심 구조 성분 상세 해설</span></div>
          <div class="dna-comp-list">
            <div class="dna-comp-item">
              <div class="dna-comp-head">
                <span class="dna-comp-name"><span class="pin-dot" style="background:#f59e0b"></span>① 인산기 (PO₄³⁻) · 포스포다이에스터 결합</span>
                <span class="dna-comp-tag">음전하 외곽 골격</span>
              </div>
              <div class="dna-comp-body">나선 바깥쪽에 위치한 인산기는 생체 pH에서 강한 <strong>음전하(−)</strong>를 띠어 물 분자와 친화하고, 양전하(+)를 띤 히스톤 단백질과 정전기적으로 감깁니다. 한 당의 <strong>3' 탄소</strong>와 다음 당의 <strong>5' 탄소</strong>를 <strong>3'–5' 포스포다이에스터 공유결합</strong>으로 연결해 사슬의 뼈대를 이룹니다.</div>
            </div>

            <div class="dna-comp-item">
              <div class="dna-comp-head">
                <span class="dna-comp-name"><span class="pin-dot" style="background:#e2e8f0"></span>② 5탄당 2'-디옥시리보스 &amp; 역평행(5'↔3')</span>
                <span class="dna-comp-tag">오각형 당 고리</span>
              </div>
              <div class="dna-comp-body">오각형 푸라노스 당 고리로, RNA의 리보스와 달리 <strong>2' 탄소에 산소 원자(-OH 대신 -H)</strong>가 없습니다. 이 산소 결여 덕분에 자연 가수분해에 극도로 강해 평생 분열하지 않는 뇌 뉴런의 유전 정보를 수십 년간 안정적으로 지킵니다. 두 가닥은 <strong>5'→3'</strong>(하늘색)과 <strong>3'←5'</strong>(청록색) 반대 방향(<strong>역평행</strong>)으로 달립니다.</div>
            </div>

            <div class="dna-comp-item">
              <div class="dna-comp-head">
                <span class="dna-comp-name"><span class="pin-dot" style="background:#34d399"></span>③ 4종 질소 염기: 퓨린(2고리) vs 피리미딘(1고리)</span>
                <span class="dna-comp-tag">A · T · G · C</span>
              </div>
              <div class="dna-comp-body">당의 1' 탄소에 글리코시드 결합으로 붙는 유전 암호 문자입니다.<br/>• <strong>퓨린(Purine, 6각+5각 이중고리)</strong>: <strong style="color:#34d399">아데닌(A)</strong> · <strong style="color:#60a5fa">구아닌(G)</strong><br/>• <strong>피리미딘(Pyrimidine, 단일 6각고리)</strong>: <strong style="color:#fb7185">티민(T, 5-메틸기 돌기 보유)</strong> · <strong style="color:#fbbf24">시토신(C)</strong><br/>항상 큰 퓨린 1개와 작은 피리미딘 1개가 짝을 이루어(샤가프 법칙) 나선 지름 <strong>2.0 nm</strong>가 한결같이 유지됩니다.</div>
            </div>

            <div class="dna-comp-item">
              <div class="dna-comp-head">
                <span class="dna-comp-name"><span class="pin-dot" style="background:#ffffff"></span>④ 상보적 수소결합 (2중 vs 3중) &amp; 염기 스태킹</span>
                <span class="dna-comp-tag">A=T (2) · G≡C (3)</span>
              </div>
              <div class="dna-comp-body"><strong>A=T 쌍은 2중 수소결합</strong>으로 연결되어 전사 개시 시 나선이 비교적 쉽게 벌어지고, <strong>G≡C 쌍은 3중 수소결합</strong>으로 더 단단히 맞물립니다. 여기에 위아래 염기 평면끼리 겹쳐지는 <strong>소수성 π-스태킹(Base Stacking)</strong> 인력이 더해져 이중나선을 견고하게 안정화합니다.</div>
            </div>

            <div class="dna-comp-item">
              <div class="dna-comp-head">
                <span class="dna-comp-name"><span class="pin-dot" style="background:#c084fc"></span>⑤ 주홈 · 부홈 &amp; 히스톤 뉴클레오좀 전사</span>
                <span class="dna-comp-tag">138° 비대칭 홈</span>
              </div>
              <div class="dna-comp-body">두 당-인산 골격이 180° 정반대가 아닌 약 <strong>138° 비대칭 각도</strong>로 붙어 있어 넓은 <strong>주홈(Major Groove, 2.2 nm)</strong>과 좁은 <strong>부홈(Minor Groove, 1.2 nm)</strong>이 생깁니다. 기억 전사인자 <strong>p-CREB</strong>는 나선을 풀지 않고도 넓은 주홈 속으로 α-나선을 끼워 넣어 염기서열(<code>TGACGTCA</code>)을 읽으며, <strong>히스톤 8량체(H2A·H2B·H3·H4 ×2)</strong> 꼬리가 <strong>아세틸화</strong>되어 열리면 시냅스 강화용 <strong>mRNA</strong>가 합성됩니다.</div>
            </div>
          </div>
        </div>

        <div class="micro-actions">
          <button type="button" class="micro-nav" data-level="3">← 세포핵(단일 뉴런)</button>
          <button type="button" class="micro-nav" data-level="5">← 분자 나노(10 nm)</button>
        </div>`;
    }
    this.microContent.querySelectorAll<HTMLButtonElement>('.micro-nav').forEach((b) => {
      b.addEventListener('click', () => this.requestLevel(Number(b.dataset.level)));
    });
  }

  private synapseStage = 0;

  private handleSynapseStage(i: number): void {
    this.synapseStage = i;
    this.microContent.querySelectorAll<HTMLElement>('.syn-stage').forEach((el, idx) => {
      el.classList.toggle('is-live', idx === i);
      if (idx === i) el.setAttribute('aria-current', 'step');
      else el.removeAttribute('aria-current');
    });
    if (this.level === 4) {
      const label = this.microContent.querySelectorAll<HTMLElement>('.syn-stage .stage-label')[i]?.textContent ?? '';
      this.sheetLive.textContent = `${i + 1}/6 · ${label.replace(/^\d+\.\s*/, '')}`;
    }
  }

  private stepSynapseStage(delta: number): void {
    const i = (this.synapseStage + delta + 6) % 6;
    this.scene.seekSynapseStage(i);
    this.setPlaying(false);
    this.handleSynapseStage(i);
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
    if (this.level > 0) return; // micro levels manage the sheet summary themselves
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
    this.csfFocus = false;
    this.csfStage = -1;
    this.scene.setCsfSpotlight?.(false);
    this.vascularFocus = false;
    this.vascularStage = -1;
    this.scene.setVascularSpotlight?.(false);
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
        ${
          regionId === 'ventricles'
            ? `<button type="button" class="csf-action-btn" id="btn-open-csf-guide">뇌척수액(CSF) 6단계 순환 · 글림프계 상세 탐색 →</button>`
            : regionId === 'cerebrovascular'
              ? `<button type="button" class="vasc-action-btn" id="btn-open-vasc-guide">뇌혈관계(동맥·윌리스륜·정맥·정맥동) 6단계 순환 상세 탐색 →</button>`
              : ''
        }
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
    this.refreshMicro();

    this.inspectorContent.querySelector<HTMLButtonElement>('#btn-open-csf-guide')?.addEventListener('click', () => {
      this.openCsfInspector(-1);
    });
    this.inspectorContent.querySelector<HTMLButtonElement>('#btn-open-vasc-guide')?.addEventListener('click', () => {
      this.openVascularInspector(-1);
    });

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

    const circulationHtml = `
      <div class="group-heading">뇌혈관 · 뇌척수액 순환 (Vascular &amp; CSF)</div>
      <button type="button" class="selector-item ${this.vascularFocus ? 'active' : ''}" data-vasc="1" aria-current="${this.vascularFocus}">
        <span class="item-swatch" style="background:linear-gradient(180deg,#ef4444 0%,#ef4444 50%,#3b82f6 50%,#3b82f6 100%)"></span>
        <div class="item-meta">
          <div class="item-name">뇌혈관계 · 윌리스 동맥륜 · 정맥동</div>
          <div class="item-sub">내경/척추동맥 → 윌리스륜·대뇌동맥 → 정맥·정맥동 배출</div>
          <div class="item-badge">분당 ~750 mL 관류 · 동·정맥 6단계 박동 혈류</div>
        </div>
      </button>
      <button type="button" class="selector-item ${this.csfFocus ? 'active' : ''}" data-csf="1" aria-current="${this.csfFocus}">
        <span class="item-swatch" style="background:#22d3ee"></span>
        <div class="item-meta">
          <div class="item-name">뇌척수액(CSF) · 글림프 순환</div>
          <div class="item-sub">맥락얼기 생성 → 4대 뇌실 → 지주막하강 → 정맥동 흡수</div>
          <div class="item-badge">일 ~500 mL 생성 · 6단계 박동 순환</div>
        </div>
      </button>
    `;

    this.leftList.innerHTML =
      groups
        .map((g) => {
          const items = NEURAL_PATHWAYS.filter((p) => p.category === g.key);
          return `
          <div class="group-heading">${g.label}</div>
          ${items
            .map(
              (p) => `
            <button type="button" class="selector-item ${!this.csfFocus && !this.vascularFocus && p.id === this.activePathwayId ? 'active' : ''}" data-id="${p.id}" aria-current="${!this.csfFocus && !this.vascularFocus && p.id === this.activePathwayId}">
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
        .join('') + circulationHtml;

    this.leftList.querySelectorAll<HTMLButtonElement>('.selector-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.vasc === '1') this.openVascularInspector(-1);
        else if (btn.dataset.csf === '1') this.openCsfInspector(-1);
        else if (btn.dataset.id) this.selectPathway(btn.dataset.id);
      });
    });
  }

  private selectPathway(pathwayId: string): void {
    const pathway = NEURAL_PATHWAYS.find((p) => p.id === pathwayId);
    if (!pathway) return;
    this.csfFocus = false;
    this.csfStage = -1;
    this.scene.setCsfSpotlight?.(false);
    this.vascularFocus = false;
    this.vascularStage = -1;
    this.scene.setVascularSpotlight?.(false);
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
    this.refreshMicro();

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
    this.csfFocus = false;
    this.csfStage = -1;
    this.scene.setCsfSpotlight?.(false);
    this.vascularFocus = false;
    this.vascularStage = -1;
    this.scene.setVascularSpotlight?.(false);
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
    this.refreshMicro();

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
