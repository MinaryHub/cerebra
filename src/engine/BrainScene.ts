import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import {
  createBrainstemGeometry,
  createCerebellumGeometry,
  createCorticalTerritoryMeshes,
  createHemisphereGeometry,
  createSubcorticalStructures,
  createVisualApparatus,
  createCranialLandmarks,
  CEREBELLUM_FOLIA_CENTER,
  type CorticalPatchEntry,
  type SubcorticalMeshes,
  type VisualApparatus,
} from './BrainGeometry';
import { NeuralPathwaySystem } from './NeuralPathways';
import { Cosmos } from './Cosmos';
import { createCinematicPass } from './CinematicPass';
import { MicroWorld, type MicroContext, type MicroLabel, type MicroPortal } from './MicroWorld';
import type { CascadeState } from './CascadeClock';
import { MAX_HIGHLIGHTS, applyTissueShader, createTissueUniforms } from './TissueShader';
import {
  MriSlicePlane,
  DEFAULT_SLICE_STATE,
  computeSliceNormal,
  computeSliceOffsetLocal,
  type SliceState,
} from './MriSlicePlane';
import { CsfSystem, CSF_PIN_LABELS } from './CsfSystem';
import { VascularSystem, VASCULAR_PIN_LABELS } from './VascularSystem';
import { BRAIN_REGIONS, REGION_MAP, type PathwayTract, type Vec3Tuple } from '../data/neuroscience';

export type ViewStyle = 'translucent' | 'split' | 'connectome' | 'cortex';

/** Public surface the UI layer drives; implemented by BrainScene and the no-WebGL fallback. */
export interface SceneController {
  applyViewStyle(style: ViewStyle): void;
  setCircuit(config: CircuitConfig): void;
  focusRegion(regionId: string): void;
  flyTo(pos: Vec3Tuple, target: Vec3Tuple, immediate?: boolean): void;
  resetCamera(): void;
  snapToGoal(): void;
  setShowLabels(show: boolean): void;
  setAtlasOverview?(on: boolean): void;
  /** Toggle 3D Cerebrovascular System (arteries, Circle of Willis, veins, dural sinuses & blood flow). */
  setVascularFlow?(on: boolean): void;
  /** Spotlight Cerebrovascular circulation (and optionally highlight one of its 6 stages). */
  setVascularSpotlight?(on: boolean, activeStage?: number): void;
  /** Toggle 3D Cerebrospinal Fluid (CSF) ventricular & subarachnoid circulation flow. */
  setCsfFlow?(on: boolean): void;
  /** Spotlight CSF circulation (and optionally highlight one of its 6 physiological stages). */
  setCsfSpotlight?(on: boolean, activeStage?: number): void;
  /** Toggle and configure the interactive 3D MRI cross-section plane. */
  setSliceState?(state: SliceState): void;
  /** Smoothly fly the camera straight onto the active MRI cross-section plane. */
  alignCameraToSlice?(): void;
  setAutoRotate(enabled: boolean): void;
  setPlaying(playing: boolean): void;
  setSpeed(multiplier: number): void;
  /** Tint the cortex by lobe (frontal / parietal / temporal / occipital). */
  setLobeColors(on: boolean): void;
  /** Drop idle motion (breathing float, dust drift, particle swirl) for prefers-reduced-motion. */
  setReducedMotion(reduce: boolean): void;
  /** Zoom scale: 0 = whole brain (10 cm) .. 5 = molecular nanodomain (10 nm), 6 = genomic B-DNA & nucleosome (2 nm). */
  setLevel(level: number, ctx?: MicroContext): void;
  getLevel(): number;
  /** Update colours / neurotransmitter of the micro levels (e.g. after a new selection). */
  setMicroContext(ctx: MicroContext): void;
  /** Synapse level: jump to a transmission stage. */
  seekSynapseStage(index: number): void;
  /** Build and shader-compile the micro levels ahead of time (call when idle). */
  prewarmMicro?(): void;
  /** Jump the cascade to the start of a stage. */
  seekStage(index: number): void;
  /** Jump the cascade to a simulated time (ms since stimulus onset). */
  seekMs(tMs: number): void;
  /** Re-measure the free area between UI panels (after panels show/hide). */
  relayout(): void;
}

/** Unobstructed part of the viewport (pixel edges, relative to the viewport container). */
export interface SafeArea {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface CircuitConfig {
  tracts: PathwayTract[];
  activeRegions: string[];
  stageRegions: string[];
  color: string;
  secondaryColor: string;
  motionMode?: 'flow' | 'rise' | 'surge' | 'drift' | 'harmony';
  cameraPos?: Vec3Tuple;
  cameraTarget?: Vec3Tuple;
  /** Cumulative real conduction latency of each stage (ms); drives stage durations. */
  stageTimesMs?: number[];
}

/** Desktop reference: viewport height / short side of the free area at 1440×900 with both panels. */
const FIT_REFERENCE = 900 / 762;
/** Preset camera offsets in the data are authored ~1.58× closer than the framing we want. */
const PRESET_DISTANCE_SCALE = 1.58;
const LABEL_GAP = 4;

interface LabelPlacement {
  el: HTMLButtonElement;
  regionId: string;
  x: number;
  y: number;
  priority: number;
}

export interface SceneCallbacks {
  onRegionSelect: (regionId: string) => void;
  onRegionHover: (regionId: string | null, x: number, y: number) => void;
  onStageChange: (stageIndex: number) => void;
  /** Called every frame with the cascade clock (simulated ms, live stage). */
  onTimeline?: (state: CascadeState) => void;
  /** Free area between floating panels; the brain is centred and fitted inside it. */
  getSafeArea?: () => SafeArea;
  /** The zoom level changed (after the transition swapped scenes). */
  onLevelChange?: (level: number, prevLevel: number) => void;
  /** Synapse level: the transmission stage changed. */
  onSynapseStage?: (index: number) => void;
  /** The user asked (mouse wheel past the zoom limit or 3D portal click) to move to another level. */
  onRequestLevel?: (level: number) => void;
  /** The user clicked a 3D CSF circulation pin label on the brain. */
  onCsfStageSelect?: (stageIndex: number) => void;
  /** The user clicked a 3D Cerebrovascular pin label on the brain. */
  onVascularStageSelect?: (stageIndex: number) => void;
}

export class BrainScene implements SceneController {
  private readonly container: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly labelsLayer: HTMLElement;
  private readonly callbacks: SceneCallbacks;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;

  private readonly brainRoot = new THREE.Group();
  private readonly leftHemi: THREE.Mesh;
  private readonly rightHemi: THREE.Mesh;
  private readonly leftHemiRim: THREE.Mesh;
  private readonly rightHemiRim: THREE.Mesh;
  private readonly leftCorticalGroup: THREE.Group;
  private readonly rightCorticalGroup: THREE.Group;
  private readonly corticalPatches: CorticalPatchEntry[];
  /** Invisible low-res copies of the hemispheres used for ray-picking the cortical surface. */
  private readonly pickProxies: THREE.Mesh[] = [];
  private readonly cerebellum: THREE.Mesh;
  private readonly brainstem: THREE.Mesh;
  private readonly subcortical: SubcorticalMeshes;
  private readonly subcorticalRegionMeshes: Map<string, THREE.Mesh[]>;
  private readonly pathways: NeuralPathwaySystem;
  private readonly visual: VisualApparatus;
  /** Complete 3D Cerebrovascular System (ICA, Vertebrobasilar, Circle of Willis, ACA/MCA/PCA, Cerebellar, Veins & Dural Sinuses). */
  private readonly vascular: VascularSystem;
  private vascularEnabled = true;
  private vascularSpotlight = false;
  private vascularActiveStage = -1;
  private readonly vascularLabelEls = new Map<string, HTMLButtonElement>();
  /** Paired olfactory bulbs/tracts (CN I) + CN V / VII-VIII brainstem roots. */
  private readonly cranialNerves: { root: THREE.Group; material: THREE.MeshPhysicalMaterial };
  /** Procedural surgical-observatory studio HDR environment map for moist clearcoat realism. */
  private readonly envMap: THREE.Texture | null = null;
  /** Interactive 7T MRI / Visible-Human cross-section engine synced with hardware clipping. */
  private readonly mriSlice = new MriSlicePlane();
  private readonly clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
  private sliceState: SliceState = { ...DEFAULT_SLICE_STATE };
  /** 3D Cerebrospinal Fluid (CSF) ventricular, choroid plexus, subarachnoid & sagittal sinus flow system. */
  private readonly csf = new CsfSystem();
  private csfEnabled = true;
  private csfSpotlight = false;
  private csfActiveStage = -1;
  private readonly csfLabelEls = new Map<string, HTMLButtonElement>();
  private eyeOpacityGoal = 0.92;
  private showAtlasMap = false;
  private lastHemisphereOrderRightFront = true;
  private readonly labelLastTransform = new Map<string, string>();

  private readonly leftMat: THREE.MeshPhysicalMaterial;
  private readonly rightMat: THREE.MeshPhysicalMaterial;
  private readonly rimMat: THREE.ShaderMaterial;
  private readonly cerebellumMat: THREE.MeshPhysicalMaterial;
  private readonly brainstemMat: THREE.MeshPhysicalMaterial;
  /** Shared by cortex, cerebellum and brainstem tissue shaders. */
  private readonly tissue = createTissueUniforms();
  private realismGoal = 0;
  // Multi-scale zoom ("powers of ten")
  private level = 0;
  private micro: MicroWorld | null = null;
  private microCtx: MicroContext | null = null;
  private renderPass!: RenderPass;
  private savedBrainCam: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private transitioning = false;
  /** Level requested while a transition was running; applied when it ends. */
  private pendingLevel: { level: number; ctx?: MicroContext } | null = null;
  private wheelAcc = 0;
  private wheelT = 0;
  private readonly warpEl: HTMLDivElement;
  private microLabelData: MicroLabel[] = [];
  private readonly microLabelEls: HTMLDivElement[] = [];
  private microPortalData: MicroPortal[] = [];
  private readonly microPortalEls: HTMLButtonElement[] = [];
  private brainPortalEl: HTMLButtonElement | null = null;
  private brainPortalLastRegion = '';
  private reducedMotion = false;
  private lobeGoal = 0;

  private readonly coreLight: THREE.PointLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly hemiSkyCool = new THREE.Color(0xdbeafe);
  private readonly hemiSkyWarm = new THREE.Color(0xfff0e4);
  private readonly hemiGroundCool = new THREE.Color(0x0f172a);
  private readonly hemiGroundWarm = new THREE.Color(0x2b1a1c);
  private readonly rimLight: THREE.DirectionalLight;
  /** Key light that follows the camera (upper-left of view) so every side shows its relief. */
  private readonly headLight = new THREE.DirectionalLight(0xfff2e6, 0);
  private readonly ambientStars: THREE.Points;
  private readonly cosmos = new Cosmos();
  private readonly cinematic: ShaderPass;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2(-99, -99);
  private readonly labelElements = new Map<string, HTMLButtonElement>();
  private readonly labelSizes = new Map<string, { w: number; h: number }>();
  private readonly labelShift = new Map<string, number>();
  private stageRegions: string[] = [];
  private liveStageRegion: string | null = null;

  // Panel-aware framing: projection centre follows the free area, distance fits its short side
  private safeArea: SafeArea = { left: 0, right: 0, top: 0, bottom: 0 };
  private fitScale = 1;
  private viewOffsetCur = { x: 0, y: 0 };
  private viewOffsetGoal = { x: 0, y: 0 };

  private viewStyle: ViewStyle = 'translucent';
  private showLabels = true;
  private autoRotate = true;
  private playing = true;
  private speedMultiplier = 1.0;

  private selectedRegionId: string | null = null;
  private hoveredRegionId: string | null = null;
  private activeRegionIds = new Set<string>();
  private lastReportedStage = -1;

  // Smooth camera transition targets
  private camGoalPos: THREE.Vector3 | null = null;
  private camGoalTarget: THREE.Vector3 | null = null;
  private targetCoreColor = new THREE.Color('#38bdf8');
  private rightSplitProgress = 0;

  private readonly timer = new THREE.Timer();
  // Scratch objects reused every frame (no per-frame allocations / GC churn)
  private readonly tmpV1 = new THREE.Vector3();
  private readonly tmpV2 = new THREE.Vector3();
  private readonly tmpV3 = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();
  // Adaptive resolution: drop pixel ratio when the GPU can't keep up
  private pixelRatio = 1;
  private frameAcc = 0;
  private frameCount = 0;
  private framesSeen = 0;
  private rafId = 0;
  private isPointerDown = false;
  private pointerDownPos = { x: 0, y: 0 };
  private canvasRect: DOMRect | null = null;
  private lastHoverPickTime = 0;

  constructor(
    container: HTMLElement,
    canvas: HTMLCanvasElement,
    labelsLayer: HTMLElement,
    callbacks: SceneCallbacks
  ) {
    this.container = container;
    this.canvas = canvas;
    this.labelsLayer = labelsLayer;
    this.callbacks = callbacks;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    // 1. WebGL Renderer with cinematic ACES Filmic tone mapping
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    // Touch devices start at ≤1.5× (bloom + dense cortex at 3× DPR is too heavy for phones)
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.localClippingEnabled = true;

    // 2. Scene & Deep Midnight Observatory Atmosphere + Procedural Studio IBL Environment
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#060a12');
    this.scene.fog = new THREE.FogExp2('#060a12', 0.042);

    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color('#070b14');
      // Overhead warm-white surgical softbox + cool lateral observatory bounce panels
      const makeLightPanel = (w: number, h: number, hex: string, intensity: number) =>
        new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshBasicMaterial({
            color: new THREE.Color(hex).multiplyScalar(intensity),
            side: THREE.DoubleSide,
          })
        );
      const topSoftbox = makeLightPanel(8, 8, '#fff7ed', 2.4);
      topSoftbox.position.set(1.5, 7.5, 2.0);
      topSoftbox.lookAt(0, 0, 0);
      const leftSoftbox = makeLightPanel(6, 5, '#dbeafe', 1.5);
      leftSoftbox.position.set(-7.5, 2.5, 3.0);
      leftSoftbox.lookAt(0, 0, 0);
      const rightRim = makeLightPanel(6, 5, '#fef3c7', 1.35);
      rightRim.position.set(7.5, 2.0, -3.5);
      rightRim.lookAt(0, 0, 0);
      const lowBounce = makeLightPanel(9, 9, '#1e293b', 0.65);
      lowBounce.position.set(0, -6.5, 1.5);
      lowBounce.lookAt(0, 0, 0);
      envScene.add(topSoftbox, leftSoftbox, rightRim, lowBounce);
      const envRT = pmrem.fromScene(envScene, 0.045);
      this.envMap = envRT.texture;
      this.scene.environment = this.envMap;
      pmrem.dispose();
    } catch {
      this.envMap = null;
    }

    // 3. Camera & OrbitControls
    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    this.camera.position.set(6.2, 2.0, 5.6);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.055;
    this.controls.enablePan = false;
    this.controls.minDistance = 3.8;
    this.controls.maxDistance = 13.5;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.48;
    this.controls.target.set(0, -0.12, 0);

    // Cancel camera fly-to when user manually drags
    this.controls.addEventListener('start', () => {
      this.camGoalPos = null;
      this.camGoalTarget = null;
    });

    // 4. Studio + Bioluminescent Lighting
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.72);
    this.scene.add(this.hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 1.65);
    keyLight.position.set(4.5, 5.5, 4.8);
    this.scene.add(keyLight);
    this.scene.add(this.headLight, this.headLight.target);

    this.rimLight = new THREE.DirectionalLight(0x56c2f5, 1.25);
    this.rimLight.position.set(-5.2, 2.6, -4.4);
    this.scene.add(this.rimLight);

    const bottomFill = new THREE.DirectionalLight(0x284366, 0.55);
    bottomFill.position.set(0.5, -4.8, 1.5);
    this.scene.add(bottomFill);

    // Dynamic glowing core inside the limbic center
    this.coreLight = new THREE.PointLight(0x38bdf8, 2.2, 6.5, 1.6);
    this.coreLight.position.set(0, -0.1, 0.1);
    this.brainRoot.add(this.coreLight);

    // 5. Build High-Resolution Anatomical Brain Meshes
    // Balanced tessellation preserves crisp sulcal relief while cutting ~40% redundant triangles & boot time
    const touch = window.matchMedia('(pointer: coarse)').matches;
    const [wSeg, hSeg] = touch ? [176, 132] : [224, 168];
    const leftGeo = createHemisphereGeometry(-1, wSeg, hSeg);
    const rightGeo = createHemisphereGeometry(1, wSeg, hSeg);

    const makeCortexMat = () =>
      new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        color: new THREE.Color('#b8cbe0'),
        emissive: new THREE.Color('#0c1829'),
        emissiveIntensity: 0.42,
        roughness: 0.34,
        metalness: 0.06,
        clearcoat: 0.55,
        clearcoatRoughness: 0.28,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        side: THREE.FrontSide,
      });

    this.leftMat = makeCortexMat();
    this.rightMat = makeCortexMat();

    this.leftHemi = new THREE.Mesh(leftGeo, this.leftMat);
    this.rightHemi = new THREE.Mesh(rightGeo, this.rightMat);
    this.leftHemi.renderOrder = 14;
    this.rightHemi.renderOrder = 15;

    // Intermediate hemisphere meshes for closed 3D cortical volumetric slabs + ultra-light 64x48 proxies for ray-picking
    const [volW, volH] = touch ? [96, 72] : [112, 84];
    const leftLightGeo = createHemisphereGeometry(-1, volW, volH);
    const rightLightGeo = createHemisphereGeometry(1, volW, volH);
    const leftPickGeo = createHemisphereGeometry(-1, 64, 48);
    const rightPickGeo = createHemisphereGeometry(1, 64, 48);
    const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    for (const [hemi, pickGeo] of [
      [this.leftHemi, leftPickGeo],
      [this.rightHemi, rightPickGeo],
    ] as const) {
      const proxy = new THREE.Mesh(pickGeo, proxyMat);
      proxy.userData.surfaceProxy = true;
      hemi.add(proxy); // inherits the split-view offset / rotation
      this.pickProxies.push(proxy);
    }

    // Gyri-conforming 3D anatomical surface patches (high-res, zero z-fighting) + closed 3D volumetric slabs (inner depth & cut walls)
    const corticalData = createCorticalTerritoryMeshes(leftGeo, rightGeo, leftLightGeo, rightLightGeo);
    this.leftCorticalGroup = corticalData.leftGroup;
    this.rightCorticalGroup = corticalData.rightGroup;
    this.corticalPatches = corticalData.patches;

    // Subtle Fresnel glass-rim shell shader overlay (polygonOffset prevents z-fighting)
    this.rimMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color('#7cc8f0') },
        uOpacity: { value: 0.38 },
        uClipPlane: { value: new THREE.Vector4(0, -1, 0, 0) },
        uClipEnabled: { value: 0.0 },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec3 vColor;
        varying float vAbsX;
        varying vec3 vWorldPos;
        void main() {
          vColor = color;
          vAbsX = abs(position.x);
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vec4 mvPos = viewMatrix * worldPos;
          vViewPos = -mvPos.xyz;
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform vec4 uClipPlane;
        uniform float uClipEnabled;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec3 vColor;
        varying float vAbsX;
        varying vec3 vWorldPos;
        void main() {
          if (uClipEnabled > 0.5 && dot(vWorldPos, uClipPlane.xyz) + uClipPlane.w < 0.0) discard;
          vec3 N = vNormal / max(length(vNormal), 1e-5);
          vec3 V = vViewPos / max(length(vViewPos), 1e-5);
          float fresnel = pow(max(1.0 - clamp(dot(N, V), 0.0, 1.0), 1e-4), 2.8);
          float gyri = smoothstep(0.32, 0.88, vColor.r);
          // Prevent bright Fresnel stacking along the flat medial longitudinal fissure wall
          float medialMask = smoothstep(0.08, 0.36, vAbsX);
          float alpha = fresnel * (0.35 + 0.65 * gyri) * medialMask * uOpacity;
          vec3 col = mix(uColor, vec3(0.95, 0.92, 0.85), gyri * 0.35);
          // Thin-film iridescence: a faint rainbow fringe that shifts with viewing angle
          vec3 irid = 0.5 + 0.5 * cos(6.2831 * (fresnel * 1.35 + vec3(0.0, 0.33, 0.67)));
          col = mix(col, irid, 0.22 * smoothstep(0.15, 0.8, fresnel));
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
    });

    this.leftHemiRim = new THREE.Mesh(leftGeo, this.rimMat);
    this.rightHemiRim = new THREE.Mesh(rightGeo, this.rimMat);
    this.leftHemiRim.renderOrder = 16;
    this.rightHemiRim.renderOrder = 17;

    // Cerebellum (distinct renderOrder = 3)
    this.cerebellumMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      color: new THREE.Color('#9db4cd'),
      emissive: new THREE.Color('#0c1726'),
      emissiveIntensity: 0.35,
      roughness: 0.42,
      metalness: 0.05,
      clearcoat: 0.35,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    this.cerebellum = new THREE.Mesh(createCerebellumGeometry(), this.cerebellumMat);
    this.cerebellum.userData.regionId = 'cerebellum';
    this.cerebellum.renderOrder = 3;

    // Brainstem (distinct renderOrder = 2)
    this.brainstemMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      color: new THREE.Color('#a8bed4'),
      emissive: new THREE.Color('#0e1a2b'),
      emissiveIntensity: 0.32,
      roughness: 0.38,
      metalness: 0.05,
      clearcoat: 0.3,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    this.brainstem = new THREE.Mesh(createBrainstemGeometry(), this.brainstemMat);
    this.brainstem.userData.regionId = 'brainstem';
    this.brainstem.renderOrder = 2;

    // Living-tissue shading (active in 외피 해부 view), lobe tint and cortical highlights
    for (const [mat, key] of [
      [this.leftMat, 'cortex-l'],
      [this.rightMat, 'cortex-r'],
    ] as const) {
      applyTissueShader(mat, this.tissue, {
        crownMin: 0.18,
        crownMax: 0.9,
        vessels: true,
        lobes: true,
        highlights: true,
        gyrusColor: '#f0ccc0',
        sulcusColor: '#6d2a28',
        cacheKey: key,
      });
    }
    applyTissueShader(this.cerebellumMat, this.tissue, {
      crownMin: 0.26,
      crownMax: 0.7,
      vessels: true,
      lobes: false,
      highlights: false,
      gyrusColor: '#e4b3a6',
      sulcusColor: '#652827',
      cacheKey: 'cerebellum',
      foliaCenter: CEREBELLUM_FOLIA_CENTER,
    });
    applyTissueShader(this.brainstemMat, this.tissue, {
      crownMin: 0.38,
      crownMax: 0.8,
      vessels: false,
      lobes: false,
      highlights: false,
      gyrusColor: '#e9d2c4',
      sulcusColor: '#8d6459',
      cacheKey: 'brainstem',
      ponsY: [-1.44, -0.86],
    });

    // Subcortical Limbic System with strictly unique deterministic renderOrders (4..11)
    const subData = createSubcorticalStructures();
    this.subcortical = subData.structures;
    this.subcorticalRegionMeshes = subData.regionMeshes;
    this.subcortical.corpusCallosum.renderOrder = 4;
    const subOrder: [string, number][] = [
      ['thalamus', 5],
      ['hypothalamus', 6],
      ['hippocampus', 7],
      ['amygdala', 8],
      ['nac', 9],
      ['acc', 10],
      ['insula', 11],
    ];
    for (const [id, order] of subOrder) {
      const meshes = this.subcorticalRegionMeshes.get(id);
      if (meshes) {
        meshes.forEach((m, idx) => {
          m.renderOrder = order + idx * 0.01;
        });
      }
    }

    // Neural Pathways, Connectome, Bursts & Neurotransmitter Field
    this.pathways = new NeuralPathwaySystem();
    this.pathways.connectomeGroup.traverse((obj) => {
      obj.renderOrder = 1;
    });
    this.pathways.particleSystem.renderOrder = 13;

    // Eyes + optic nerves / chiasm / tracts (the vision pathway now starts at the retina)
    this.visual = createVisualApparatus();
    // Complete 3D Cerebrovascular System (ICA, Vertebrobasilar, Circle of Willis, ACA/MCA/PCA, Cerebellar, Veins & Dural Sinuses)
    this.vascular = new VascularSystem(leftGeo, rightGeo, this.brainstem.geometry);
    this.cranialNerves = createCranialLandmarks();

    this.brainRoot.add(
      this.visual.root,
      this.cranialNerves.root,
      subData.root,
      this.csf.root,
      this.vascular.root,
      this.pathways.root,
      this.cerebellum,
      this.brainstem,
      this.leftHemi,
      this.rightHemi,
      this.leftHemiRim,
      this.rightHemiRim,
      this.leftCorticalGroup,
      this.rightCorticalGroup,
      this.mriSlice.root
    );
    this.scene.add(this.brainRoot);

    // Subtle deep-space background dust (very sparse, quiet observatory depth)
    this.ambientStars = this.createBackgroundDust();
    this.ambientStars.renderOrder = 0;
    this.scene.add(this.ambientStars);
    // Deep-space backdrop: pre-bake 16-octave FBM nebula once into a 1024×512 texture
    this.cosmos.bake(this.renderer);
    this.scene.add(this.cosmos.root);

    // 6. Stable Non-MSAA Post-Processing Bloom (Half-Resolution Bloom cuts fill-rate ~65% with identical glow)
    // NOTE: UnrealBloomPass blends back into readBuffer without clearing; using a multisampled
    // (samples > 0) WebGLRenderTarget triggers severe alternating-frame flashing on ANGLE/Metal/D3D11 drivers.
    const supportsHalfFloatRT =
      this.renderer.capabilities.isWebGL2 &&
      (this.renderer.extensions.has('EXT_color_buffer_float') ||
        this.renderer.extensions.has('EXT_color_buffer_half_float'));
    const renderTarget = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(width * this.pixelRatio)),
      Math.max(1, Math.floor(height * this.pixelRatio)),
      {
        type: supportsHalfFloatRT ? THREE.HalfFloatType : THREE.UnsignedByteType,
        samples: 0,
      }
    );
    this.composer = new EffectComposer(this.renderer, renderTarget);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(width, height);
    this.timer.connect(document); // pauses delta accumulation while the tab is hidden
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    // Half-res bloom target with higher threshold (0.80) eliminates shimmer and reduces GPU fill-rate
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(width / 2)), Math.max(1, Math.floor(height / 2))),
      0.28,
      0.48,
      0.80
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    // Cinematic finish after tone mapping: subtle vignette & color grade (no animated grain)
    this.cinematic = createCinematicPass();
    this.cinematic.uniforms.uResolution.value.set(width * this.pixelRatio, height * this.pixelRatio);
    this.composer.addPass(this.cinematic);

    // 7. Create 3D Projected Label Pins
    this.initLabelElements();
    this.warpEl = document.createElement('div');
    this.warpEl.className = 'scale-warp';
    this.warpEl.setAttribute('aria-hidden', 'true');
    this.container.appendChild(this.warpEl);
    this.canvasRect = this.canvas.getBoundingClientRect();
    this.measureSafeArea();
    this.viewOffsetCur = { ...this.viewOffsetGoal };
    this.applyViewOffset();
    this.bindEvents();
    this.applyViewStyle('translucent');
    this.animate();
  }

  private createBackgroundDust(): THREE.Points {
    const count = 220;
    const pos = new Float32Array(count * 3);
    let seed = 918273;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < count; i++) {
      const r = 7.5 + rand() * 14;
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(2 * rand() - 1);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x94a3b8,
      size: 0.045,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    return new THREE.Points(geo, mat);
  }

  private initLabelElements(): void {
    this.labelsLayer.innerHTML = '';
    for (const region of BRAIN_REGIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pin-label';
      // The layer is aria-hidden (the left list offers the same choices), so keep pins out of the tab order.
      btn.tabIndex = -1;
      btn.dataset.regionId = region.id;
      btn.innerHTML = `<span class="pin-dot" style="background:${region.color}"></span><span class="pin-text">${region.nameKo}</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onRegionSelect(region.id);
      });
      this.labelsLayer.appendChild(btn);
      this.labelElements.set(region.id, btn);
    }

    for (const pin of CSF_PIN_LABELS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pin-label csf-label';
      btn.tabIndex = -1;
      btn.dataset.csfId = pin.id;
      btn.innerHTML = `<span class="csf-drop" aria-hidden="true"></span><span class="pin-text">${pin.text}</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onCsfStageSelect?.(pin.stageIndex);
      });
      this.labelsLayer.appendChild(btn);
      this.csfLabelEls.set(pin.id, btn);
    }

    for (const pin of VASCULAR_PIN_LABELS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `pin-label vascular-label ${pin.isVenous ? 'is-venous' : 'is-artery'}`;
      btn.tabIndex = -1;
      btn.dataset.vascId = pin.id;
      btn.innerHTML = `<span class="vasc-dot ${pin.isVenous ? 'vein' : 'artery'}" aria-hidden="true"></span><span class="pin-text">${pin.text}</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onVascularStageSelect?.(pin.stageIndex);
      });
      this.labelsLayer.appendChild(btn);
      this.vascularLabelEls.set(pin.id, btn);
    }

    const portalBtn = document.createElement('button');
    portalBtn.type = 'button';
    portalBtn.className = 'zoom-portal-pin';
    portalBtn.tabIndex = -1;
    portalBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onRequestLevel?.(1);
    });
    this.labelsLayer.appendChild(portalBtn);
    this.brainPortalEl = portalBtn;
    this.brainPortalLastRegion = '';

    this.measureLabels();
    // Web fonts change label widths once loaded
    void document.fonts?.ready.then(() => this.measureLabels());
  }

  private measureLabels(): void {
    for (const [id, el] of this.labelElements) {
      this.labelSizes.set(id, { w: el.offsetWidth || 90, h: el.offsetHeight || 24 });
    }
    for (const [id, el] of this.csfLabelEls) {
      this.labelSizes.set(id, { w: el.offsetWidth || 120, h: el.offsetHeight || 24 });
    }
    for (const [id, el] of this.vascularLabelEls) {
      this.labelSizes.set(id, { w: el.offsetWidth || 130, h: el.offsetHeight || 24 });
    }
  }

  /* ---------- Panel-aware framing ---------- */

  private measureSafeArea(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const raw = this.callbacks.getSafeArea?.() ?? { left: 0, right: w, top: 0, bottom: h };
    // Guard against degenerate layouts (tiny windows): never let the free area collapse
    const left = Math.max(0, Math.min(raw.left, w * 0.45));
    const right = Math.min(w, Math.max(raw.right, w * 0.55));
    const top = Math.max(0, Math.min(raw.top, h * 0.45));
    const bottom = Math.min(h, Math.max(raw.bottom, h * 0.55));
    this.safeArea = { left, right, top, bottom };
    this.fitScale = h / Math.max(120, Math.min(right - left, bottom - top)) / FIT_REFERENCE;
    this.viewOffsetGoal = { x: w / 2 - (left + right) / 2, y: h / 2 - (top + bottom) / 2 };
    this.controls.maxDistance = Math.max(13.5, 13.5 * this.fitScale);
  }

  private applyViewOffset(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.setViewOffset(w, h, this.viewOffsetCur.x, this.viewOffsetCur.y, w, h);
  }

  /**
   * Re-measure the free area. The camera distance is rescaled by how much the free area changed,
   * so the brain keeps the same apparent size relative to the space it has.
   */
  public relayout(immediate = false): void {
    const prevFit = this.fitScale;
    this.measureSafeArea();
    const ratio = this.fitScale / prevFit;
    if (Math.abs(ratio - 1) > 0.01) {
      const target = this.camGoalTarget ?? this.controls.target;
      const from = this.camGoalPos ?? this.camera.position;
      const next = target.clone().add(from.clone().sub(target).multiplyScalar(ratio));
      if (immediate) {
        this.camera.position.copy(next);
        if (this.camGoalPos) this.camGoalPos.copy(next);
      } else {
        this.camGoalPos = next;
        this.camGoalTarget = target.clone();
      }
    }
    if (immediate) {
      this.viewOffsetCur = { ...this.viewOffsetGoal };
      this.applyViewOffset();
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.addEventListener('pointercancel', this.handlePointerCancel);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: true });
  }

  /**
   * Scrolling further once the camera is at its zoom limit asks to change scale:
   * past the closest distance → next level down (brain → slab → column → neuron/BBB → synapse → 10 nm → 2 nm DNA);
   * past the farthest distance → back up. Three notches (each within 2.5 s of the last) are required.
   */
  private handleWheel = (e: WheelEvent): void => {
    if (this.transitioning) return;
    const dist = this.camera.position.distanceTo(this.controls.target);
    const atMin = dist <= this.controls.minDistance * 1.05;
    const atMax = dist >= this.controls.maxDistance * 0.96;
    const now = performance.now();
    if (now - this.wheelT > 2500) this.wheelAcc = 0; // generous: slow devices deliver notches far apart
    this.wheelT = now;
    if (e.deltaY < 0 && atMin && this.level < 6) this.wheelAcc -= 1;
    else if (e.deltaY > 0 && atMax && this.level > 0) this.wheelAcc += 1;
    else {
      this.wheelAcc = 0;
      return;
    }
    if (Math.abs(this.wheelAcc) >= 3) {
      const next = this.level + (this.wheelAcc < 0 ? 1 : -1);
      this.wheelAcc = 0;
      this.callbacks.onRequestLevel?.(next);
    }
  };

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2)));
    this.cinematic.uniforms.uResolution.value.set(w * this.pixelRatio, h * this.pixelRatio);
    this.canvasRect = this.canvas.getBoundingClientRect();
    this.relayout(true); // also refreshes the view offset + projection matrix
  };

  private getPickableObjects(): THREE.Object3D[] {
    const targets: THREE.Object3D[] = [
      this.cerebellum,
      this.brainstem,
      ...this.visual.eyeMeshes,
    ];
    for (const meshes of this.subcorticalRegionMeshes.values()) {
      targets.push(...meshes);
    }
    if (this.csfEnabled) {
      targets.push(this.csf.ventriclesMesh);
    }
    if (this.vascularEnabled) {
      targets.push(...this.vascular.pickMeshes);
    }
    // Use ultra-light 64x48 hemisphere proxies instead of raycasting 16 high-res cortical patch meshes!
    // Only test currently visible patches when atlas/region overlays are active.
    if (!this.sliceState.enabled) {
      for (const patch of this.corticalPatches) {
        if (patch.mesh.visible) targets.push(patch.mesh);
      }
    }
    targets.push(...this.pickProxies);
    return targets;
  }

  private pickRegion(clientX: number, clientY: number): string | null {
    if (this.level > 0) return null; // micro levels have no anatomical regions to pick
    const rect = this.canvasRect ?? (this.canvasRect = this.canvas.getBoundingClientRect());
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const targets = this.getPickableObjects();
    const hits = this.raycaster.intersectObjects(targets, false);
    for (const hit of hits) {
      const obj = hit.object as THREE.Mesh;
      if (obj.userData.surfaceProxy) {
        return this.nearestCorticalRegion(obj.worldToLocal(hit.point.clone()));
      }
      if (obj.userData.isCorticalPatch && hit.face) {
        const maskAttr = obj.geometry.getAttribute('aMask') as THREE.BufferAttribute | undefined;
        if (maskAttr) {
          const avgMask =
            (maskAttr.getX(hit.face.a) + maskAttr.getX(hit.face.b) + maskAttr.getX(hit.face.c)) / 3;
          if (avgMask < 0.34) continue;
        }
      }
      const rid = obj.userData.regionId as string | undefined;
      if (rid) return rid;
    }
    return null;
  }

  /** Cortical region closest to a point on the hemisphere surface (hemisphere-local space). */
  private nearestCorticalRegion(p: THREE.Vector3): string | null {
    let best: string | null = null;
    let bestScore = Infinity;
    for (const r of BRAIN_REGIONS) {
      if (r.category !== 'cortex') continue;
      const xs = r.mirror ? [r.position[0], -r.position[0]] : [r.position[0]];
      for (const x of xs) {
        if (Math.sign(x) !== Math.sign(p.x) && Math.abs(x) > 0.05) continue; // same hemisphere only
        const d = Math.hypot(p.x - x, p.y - r.position[1], p.z - r.position[2]);
        const score = d / r.radius;
        if (d < r.radius * 1.9 && score < bestScore) {
          bestScore = score;
          best = r.id;
        }
      }
    }
    return best;
  }

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.isPointerDown) return;
    const now = performance.now();
    if (now - this.lastHoverPickTime < 40) {
      // Keep existing tooltip smoothly following cursor without redoing CPU raycast
      if (this.hoveredRegionId) this.callbacks.onRegionHover(this.hoveredRegionId, e.clientX, e.clientY);
      return;
    }
    this.lastHoverPickTime = now;
    const rid = this.pickRegion(e.clientX, e.clientY);
    if (rid !== this.hoveredRegionId) {
      this.hoveredRegionId = rid;
      this.canvas.style.cursor = rid ? 'pointer' : 'grab';
    }
    this.callbacks.onRegionHover(rid, e.clientX, e.clientY);
  };

  private clearHover(): void {
    if (this.hoveredRegionId !== null) {
      this.hoveredRegionId = null;
    }
    this.canvas.style.cursor = 'grab';
    this.callbacks.onRegionHover(null, 0, 0);
  }

  // Pointer left the canvas (e.g. onto a side panel): drop the hover state so the tooltip doesn't linger.
  private handlePointerLeave = (): void => {
    if (!this.isPointerDown) this.clearHover();
  };

  // Touch scroll / system gesture interrupted the pointer: never leave the scene stuck in "dragging".
  private handlePointerCancel = (): void => {
    this.isPointerDown = false;
    this.clearHover();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.callbacks.onRegionHover(null, 0, 0);
    this.isPointerDown = true;
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    this.canvas.style.cursor = 'grabbing';
  };

  private handlePointerUp = (e: PointerEvent): void => {
    this.isPointerDown = false;
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist < 6) {
      const rid = this.pickRegion(e.clientX, e.clientY);
      if (rid) {
        this.callbacks.onRegionSelect(rid);
      }
    }
    this.canvas.style.cursor = this.hoveredRegionId ? 'pointer' : 'grab';
  };

  public applyViewStyle(style: ViewStyle): void {
    this.viewStyle = style;
    const realistic = style === 'cortex';
    this.realismGoal = realistic ? 1 : 0;
    // Eyes are context, not cortex: near-opaque, faded in the fibre-only connectome view
    this.eyeOpacityGoal = style === 'connectome' ? 0.3 : realistic ? 1 : 0.92;
    for (const m of [this.leftMat, this.rightMat, this.cerebellumMat, this.brainstemMat]) {
      // Moist pia mater & arachnoid CSF film: glossy clearcoat specular + warm sheen + studio IBL reflection
      m.roughness = realistic ? 0.48 : 0.34;
      m.clearcoat = realistic ? 0.72 : 0.52;
      m.clearcoatRoughness = realistic ? 0.18 : 0.28;
      m.envMapIntensity = realistic ? 0.92 : 0.55;
      m.sheen = realistic ? 0.45 : 0;
      m.sheenColor.set('#ffd6cc');
      m.sheenRoughness = 0.42;
    }

    const setMatMode = (mat: THREE.MeshPhysicalMaterial, transparent: boolean, opacity: number) => {
      const changed = mat.transparent !== transparent;
      mat.transparent = transparent;
      mat.depthWrite = !transparent;
      mat.opacity = opacity;
      if (changed) mat.needsUpdate = true;
    };

    if (style === 'translucent') {
      setMatMode(this.leftMat, true, 0.27);
      setMatMode(this.rightMat, true, 0.27);
      setMatMode(this.cerebellumMat, true, 0.44);
      setMatMode(this.brainstemMat, true, 0.48);
      this.leftHemiRim.visible = true;
      this.rightHemiRim.visible = true;
      this.rimMat.uniforms.uOpacity.value = 0.46;
      this.pathways.setConnectomeIntensity(1.15);
      this.bloomPass.strength = 0.28;
    } else if (style === 'split') {
      setMatMode(this.leftMat, true, 0.42);
      setMatMode(this.rightMat, true, 0.20);
      setMatMode(this.cerebellumMat, true, 0.62);
      setMatMode(this.brainstemMat, true, 0.66);
      this.leftHemiRim.visible = true;
      this.rightHemiRim.visible = true;
      this.rimMat.uniforms.uOpacity.value = 0.48;
      this.pathways.setConnectomeIntensity(1.1);
      this.bloomPass.strength = 0.30;
    } else if (style === 'connectome') {
      setMatMode(this.leftMat, true, 0.08);
      setMatMode(this.rightMat, true, 0.08);
      setMatMode(this.cerebellumMat, true, 0.16);
      setMatMode(this.brainstemMat, true, 0.22);
      this.leftHemiRim.visible = true;
      this.rightHemiRim.visible = true;
      this.rimMat.uniforms.uOpacity.value = 0.26;
      this.pathways.setConnectomeIntensity(2.2);
      this.bloomPass.strength = 0.36;
    } else if (style === 'cortex') {
      setMatMode(this.leftMat, false, 1.0);
      setMatMode(this.rightMat, false, 1.0);
      setMatMode(this.cerebellumMat, false, 1.0);
      setMatMode(this.brainstemMat, false, 1.0);
      // Hide additive rim shell on opaque cortex to guarantee zero z-fighting
      this.leftHemiRim.visible = false;
      this.rightHemiRim.visible = false;
      this.pathways.setConnectomeIntensity(0.4);
      this.bloomPass.strength = 0.16;
    }
  }

  public setAtlasOverview(on: boolean): void {
    this.showAtlasMap = on;
  }

  public setCsfFlow(on: boolean): void {
    this.csfEnabled = on;
    this.csf.setEnabled(on);
    if (!on) {
      this.csfLabelEls.forEach((el) => el.classList.remove('visible'));
    }
  }

  public setCsfSpotlight(on: boolean, activeStage = -1): void {
    const wasOn = this.csfSpotlight;
    this.csfSpotlight = on;
    this.csfActiveStage = activeStage;
    if (on) {
      if (!this.csfEnabled) this.setCsfFlow(true);
      this.targetCoreColor.set('#22d3ee');
      this.pathways.setConnectomeIntensity(0.28);
      this.csf.setSpotlight(true, activeStage);
    } else {
      this.csf.setSpotlight(this.selectedRegionId === 'ventricles', -1);
      if (wasOn && !this.vascularSpotlight) this.applyViewStyle(this.viewStyle);
    }
  }

  public setVascularFlow(on: boolean): void {
    this.vascularEnabled = on;
    this.vascular.setEnabled(on);
    if (!on) {
      this.vascularLabelEls.forEach((el) => el.classList.remove('visible'));
    }
  }

  public setVascularSpotlight(on: boolean, activeStage = -1): void {
    const wasOn = this.vascularSpotlight;
    this.vascularSpotlight = on;
    this.vascularActiveStage = activeStage;
    if (on) {
      if (!this.vascularEnabled) this.setVascularFlow(true);
      this.targetCoreColor.set(activeStage === 5 ? '#60a5fa' : '#f87171');
      this.pathways.setConnectomeIntensity(0.24);
      this.vascular.setSpotlight(true, activeStage);
    } else {
      this.vascular.setSpotlight(this.selectedRegionId === 'cerebrovascular', -1);
      if (wasOn && !this.csfSpotlight) this.applyViewStyle(this.viewStyle);
    }
  }

  /** Applies or removes the shared hardware clipping plane across every 3D brain mesh. */
  private applySliceClipping(): void {
    const enabled = this.sliceState.enabled;
    const planes = enabled ? [this.clipPlane] : [];
    const sliceRoot = this.mriSlice.root;

    this.brainRoot.traverse((obj) => {
      if (obj === sliceRoot || obj.parent === sliceRoot) return;
      if (obj.userData?.surfaceProxy) return;
      const mat = (obj as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!mat) return;
      const list = Array.isArray(mat) ? mat : [mat];
      for (const m of list) {
        if (m instanceof THREE.ShaderMaterial) continue;
        m.clippingPlanes = planes;
      }
    });

    this.rimMat.uniforms.uClipEnabled.value = enabled ? 1.0 : 0.0;
    this.csf.setClipping(enabled, this.clipPlane);
    this.vascular.setClipping(enabled, this.clipPlane);
  }

  /** Syncs the MRI cross-section cap and hardware clipping plane with brainRoot world matrix. */
  private syncMriSlice(): void {
    this.mriSlice.update(this.sliceState, this.brainRoot.matrixWorld, this.clipPlane, this.renderer);
    if (this.sliceState.enabled) {
      this.rimMat.uniforms.uClipPlane.value.set(
        this.clipPlane.normal.x,
        this.clipPlane.normal.y,
        this.clipPlane.normal.z,
        this.clipPlane.constant
      );
      this.csf.setClipping(true, this.clipPlane);
      this.vascular.setClipping(true, this.clipPlane);
    }
  }

  public setSliceState(state: SliceState): void {
    const wasEnabled = this.sliceState.enabled;
    this.sliceState = { ...state };
    if (state.enabled !== wasEnabled) {
      this.applySliceClipping();
    }
    this.brainRoot.updateMatrixWorld();
    this.syncMriSlice();
  }

  public alignCameraToSlice(): void {
    if (!this.sliceState.enabled) return;
    const viewNormal = computeSliceNormal(this.sliceState, new THREE.Vector3());
    const unsignedNormal = computeSliceNormal({ ...this.sliceState, flipped: false }, new THREE.Vector3());
    const offset = computeSliceOffsetLocal(this.sliceState);

    const tx = unsignedNormal.x * offset * 0.28;
    const ty = -0.10 + unsignedNormal.y * offset * 0.28;
    const tz = unsignedNormal.z * offset * 0.28;

    // Slight horizontal nudge when looking purely along ±Y so OrbitControls never hits polar gimbal lock
    const poleBias = Math.abs(viewNormal.y) > 0.985 ? 0.08 : 0.0;
    const dist = 3.85;
    this.flyTo(
      [tx + viewNormal.x * dist, ty + viewNormal.y * dist, tz + viewNormal.z * dist + poleBias],
      [tx, ty, tz]
    );
  }

  public setCircuit(config: CircuitConfig): void {
    this.selectedRegionId = null;
    this.stageRegions = config.stageRegions;
    this.liveStageRegion = config.stageRegions[0] ?? null;
    this.activeRegionIds = new Set(config.activeRegions);
    this.targetCoreColor = new THREE.Color(config.color);
    this.lastReportedStage = -1;

    this.csf.setSpotlight(this.csfSpotlight, this.csfActiveStage);
    this.vascular.setSpotlight(this.vascularSpotlight, this.vascularActiveStage);
    this.pathways.setActiveCircuit(config);
    if (this.sliceState.enabled) this.applySliceClipping();

    if (config.cameraPos && config.cameraTarget) {
      this.flyTo(config.cameraPos, config.cameraTarget);
    }
  }

  public focusRegion(regionId: string): void {
    const reg = REGION_MAP.get(regionId);
    if (!reg) return;
    this.selectedRegionId = regionId;
    this.stageRegions = [];
    this.liveStageRegion = null;
    this.activeRegionIds = new Set([regionId]);
    this.targetCoreColor = new THREE.Color(reg.color);
    this.pathways.setSelectedRegionOnly(regionId);
    if (regionId === 'ventricles' && !this.csfEnabled) {
      this.setCsfFlow(true);
    }
    if (regionId === 'cerebrovascular' && !this.vascularEnabled) {
      this.setVascularFlow(true);
    }
    this.csf.setSpotlight(this.csfSpotlight || regionId === 'ventricles', this.csfSpotlight ? this.csfActiveStage : -1);
    this.vascular.setSpotlight(
      this.vascularSpotlight || regionId === 'cerebrovascular',
      this.vascularSpotlight ? this.vascularActiveStage : -1
    );
    if (this.sliceState.enabled) this.applySliceClipping();

    this.flyTo(reg.cameraOffset, [
      reg.position[0] * 0.22,
      reg.position[1] * 0.22 - 0.1,
      reg.position[2] * 0.22,
    ]);
  }

  public flyTo(pos: Vec3Tuple, target: Vec3Tuple, immediate = false): void {
    const tgt = new THREE.Vector3(...target);
    const rawPos = new THREE.Vector3(...pos);
    // Pull the camera back so the whole brain fits the free area between the panels (fitScale)
    const offset = rawPos.clone().sub(tgt).multiplyScalar(PRESET_DISTANCE_SCALE * this.fitScale);
    const scaledPos = tgt.clone().add(offset);

    if (this.level > 0) {
      // A new selection while zoomed in: apply it to the brain camera when we zoom back out
      this.savedBrainCam = { pos: scaledPos, target: tgt };
      return;
    }
    if (immediate) {
      this.camera.position.copy(scaledPos);
      this.controls.target.copy(tgt);
      this.camGoalPos = null;
      this.camGoalTarget = null;
    } else {
      this.camGoalPos = scaledPos;
      this.camGoalTarget = tgt;
    }
  }

  public resetCamera(): void {
    this.flyTo([4.1, 1.35, 3.85], [0, -0.14, 0]);
  }

  public snapToGoal(): void {
    if (this.camGoalPos && this.camGoalTarget) {
      this.camera.position.copy(this.camGoalPos);
      this.controls.target.copy(this.camGoalTarget);
      this.camGoalPos = null;
      this.camGoalTarget = null;
      this.controls.update();
    }
    this.rightSplitProgress = this.viewStyle === 'split' && !this.sliceState.enabled ? 1 : 0;
    this.tissue.uRealism.value = this.realismGoal;
    this.vascular.snapToGoal();
    if (this.sliceState.enabled) {
      this.brainRoot.position.y = 0;
      this.brainRoot.updateMatrixWorld();
      this.syncMriSlice();
    }
  }

  public setShowLabels(show: boolean): void {
    this.showLabels = show;
    this.labelsLayer.style.opacity = show ? '1' : '0';
    this.labelsLayer.classList.toggle('labels-off', !show);
  }

  public setAutoRotate(enabled: boolean): void {
    this.autoRotate = enabled;
    this.controls.autoRotate = enabled;
  }

  public setPlaying(playing: boolean): void {
    this.playing = playing;
  }

  public setSpeed(multiplier: number): void {
    this.speedMultiplier = multiplier;
  }

  public seekStage(index: number): void {
    this.pathways.seekStage(index);
  }

  /** Fade eyes per view and make the retina glow when the eye is active / live / selected. */
  private updateEyes(elapsed: number): void {
    const m = this.visual.materials;
    const op = m.sclera.opacity + (this.eyeOpacityGoal - m.sclera.opacity) * 0.08;
    for (const mat of [m.sclera, m.iris, m.nerve]) {
      mat.opacity = op;
      mat.depthWrite = op > 0.85;
    }
    m.cornea.opacity = 0.14 * op;

    const live = this.liveStageRegion === 'eye';
    const lit = live || this.selectedRegionId === 'eye' || this.hoveredRegionId === 'eye';
    const active = this.activeRegionIds.has('eye');
    const pulse = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(elapsed * 1.6);
    const goal = lit ? 0.22 + 0.14 * pulse : active ? 0.08 : 0;
    m.sclera.emissive.copy(this.targetCoreColor);
    m.sclera.emissiveIntensity += (goal - m.sclera.emissiveIntensity) * 0.1;
    m.nerve.emissive.copy(this.targetCoreColor);
    m.nerve.emissiveIntensity += ((live ? 0.32 + 0.18 * pulse : active ? 0.1 : 0) - m.nerve.emissiveIntensity) * 0.1;
  }

  public setReducedMotion(reduce: boolean): void {
    this.reducedMotion = reduce;
    this.pathways.setMotionScale(reduce ? 0.25 : 1);
  }

  public getLevel(): number {
    return this.level;
  }

  /** Build the micro scenes and compile their shaders in idle time so the first zoom is instant. */
  public prewarmMicro(): void {
    if (this.micro) return;
    this.micro = new MicroWorld((i) => this.callbacks.onSynapseStage?.(i));
    if (this.envMap) {
      this.micro.slab.scene.environment = this.envMap;
      this.micro.unit.scene.environment = this.envMap;
      this.micro.nano.scene.environment = this.envMap;
      this.micro.dna.scene.environment = this.envMap;
    }
    if (this.microCtx) this.micro.configure(this.microCtx);
    this.renderer.compile(this.micro.slab.scene, this.camera);
    this.renderer.compile(this.micro.network.scene, this.camera);
    this.renderer.compile(this.micro.unit.scene, this.camera);
    this.renderer.compile(this.micro.synapse.scene, this.camera);
    this.renderer.compile(this.micro.nano.scene, this.camera);
    this.renderer.compile(this.micro.dna.scene, this.camera);
  }

  private sceneForLevel(level: number, micro: MicroWorld): THREE.Scene {
    return level === 1
      ? micro.slab.scene
      : level === 2
        ? micro.network.scene
        : level === 3
          ? micro.unit.scene
          : level === 4
            ? micro.synapse.scene
            : level === 5
              ? micro.nano.scene
              : micro.dna.scene;
  }

  private labelsForLevel(level: number, micro: MicroWorld): MicroLabel[] {
    return level === 1
      ? micro.slab.labels()
      : level === 2
        ? micro.network.labels()
        : level === 3
          ? micro.unit.labels()
          : level === 4
            ? micro.synapse.labels()
            : level === 5
              ? micro.nano.labels()
              : micro.dna.labels();
  }

  public setMicroContext(ctx: MicroContext): void {
    this.microCtx = ctx;
    this.micro?.configure(ctx);
    if (this.level > 0 && this.micro) {
      this.microLabelData = this.labelsForLevel(this.level, this.micro);
      this.ensureMicroLabels(this.microLabelData.length);
      this.microPortalData = this.micro.portals(this.level);
      this.ensureMicroPortals(this.microPortalData.length);
    }
  }

  public seekSynapseStage(index: number): void {
    this.micro?.synapse.seekStage(index);
  }

  /**
   * Change scale with a target-directed "powers of ten" transition: the camera dives straight
   * toward the exact 3D sub-structure being magnified (e.g. focused brain region → front relief
   * column → pyramidal neuron → dendritic spine or cell nucleus → synaptic cleft → B-DNA),
   * a radial portal covers the cut, the scene swaps, and the new level's camera dollies into place.
   */
  public setLevel(level: number, ctx?: MicroContext): void {
    const next = Math.max(0, Math.min(6, Math.round(level)));
    if (ctx) this.microCtx = ctx;
    if (this.transitioning) {
      this.pendingLevel = { level: next, ctx }; // e.g. Escape pressed mid-transition: don't drop it
      return;
    }
    if (next === this.level) return;
    if (next > 0 && !this.micro) {
      this.micro = new MicroWorld((i) => this.callbacks.onSynapseStage?.(i)); // built on first use
      if (this.envMap) {
        this.micro.slab.scene.environment = this.envMap;
        this.micro.unit.scene.environment = this.envMap;
        this.micro.nano.scene.environment = this.envMap;
        this.micro.dna.scene.environment = this.envMap;
      }
    }
    if (this.micro && this.microCtx) this.micro.configure(this.microCtx);

    this.transitioning = true;
    const zoomIn = next > this.level;
    if (this.level === 0) {
      this.savedBrainCam = { pos: (this.camGoalPos ?? this.camera.position).clone(), target: (this.camGoalTarget ?? this.controls.target).clone() };
    }
    // Target-directed dive toward the exact 3D zoom portal spot when zooming deeper
    const target = this.controls.target.clone();
    if (zoomIn) {
      if (this.level === 0) {
        const rid = this.microCtx?.regionId ?? this.selectedRegionId ?? this.liveStageRegion;
        const reg = rid ? REGION_MAP.get(rid) : undefined;
        if (reg) {
          target.set(reg.position[0] * 0.72, reg.position[1] * 0.72, reg.position[2] * 0.72);
        }
      } else if (this.micro) {
        const portals = this.micro.portals(this.level);
        const portal = portals.find((p) => p.targetLevel === next) ?? portals[0];
        if (portal) {
          target.copy(portal.diveTarget);
        }
      }
    }
    const dir = this.camera.position.clone().sub(target);
    this.controls.minDistance = 0.2;
    this.controls.maxDistance = 400;
    this.camGoalPos = target.clone().add(dir.multiplyScalar(zoomIn ? 0.20 : 2.4));
    this.camGoalTarget = target;
    this.warpEl.style.setProperty('--warp', `#${this.targetCoreColor.getHexString()}`);
    this.warpEl.classList.remove('out');
    this.warpEl.classList.add('on', zoomIn ? 'in' : 'out');
    window.setTimeout(() => this.swapLevel(next, zoomIn), this.reducedMotion ? 60 : 380);
  }

  private static readonly LEVEL_VIEW: Record<number, { target: THREE.Vector3; dir: THREE.Vector3; dist: number; min: number; max: number }> = {
    1: { target: new THREE.Vector3(0.0, 0.25, 0.0), dir: new THREE.Vector3(0.76, 0.56, 0.86).normalize(), dist: 11.2, min: 4.2, max: 18.0 },
    2: { target: new THREE.Vector3(0, 0.6, 0), dir: new THREE.Vector3(0.55, 0.22, 1).normalize(), dist: 13, min: 4, max: 22 },
    3: { target: new THREE.Vector3(0.15, 0.15, 0.0), dir: new THREE.Vector3(0.42, 0.18, 0.92).normalize(), dist: 12.2, min: 4.2, max: 20.0 },
    4: { target: new THREE.Vector3(0, 0.2, 0), dir: new THREE.Vector3(0.62, 0.32, 1).normalize(), dist: 8.6, min: 3, max: 14 },
    5: { target: new THREE.Vector3(0.0, 0.05, 0.0), dir: new THREE.Vector3(0.18, 0.15, 0.97).normalize(), dist: 11.5, min: 3.8, max: 18.5 },
    6: { target: new THREE.Vector3(-0.20, 0.08, 0.0), dir: new THREE.Vector3(0.15, 0.14, 0.98).normalize(), dist: 12.2, min: 3.6, max: 18.5 },
  };

  private swapLevel(level: number, zoomIn: boolean): void {
    const prevLevel = this.level;
    this.level = level;
    const fit = Math.max(1, this.fitScale);
    if (level === 0) {
      this.renderPass.scene = this.scene;
      const saved = this.savedBrainCam ?? { pos: new THREE.Vector3(6.2, 2.0, 5.6), target: new THREE.Vector3(0, -0.14, 0) };
      this.controls.minDistance = 3.8;
      this.controls.maxDistance = Math.max(13.5, 13.5 * this.fitScale);
      this.controls.target.copy(saved.target);
      this.camera.position.copy(saved.target).add(saved.pos.clone().sub(saved.target).multiplyScalar(zoomIn ? 0.3 : 2.2));
      this.camGoalPos = saved.pos.clone();
      this.camGoalTarget = saved.target.clone();
      this.bloomPass.strength = this.viewStyle === 'cortex' ? 0.16 : this.viewStyle === 'connectome' ? 0.36 : 0.28;
      this.microLabelEls.forEach((el) => el.classList.remove('visible'));
      this.microPortalEls.forEach((el) => el.classList.remove('visible'));
      this.labelsLayer.classList.remove('micro');
    } else {
      const micro = this.micro!;
      this.renderPass.scene = this.sceneForLevel(level, micro);
      const v = BrainScene.LEVEL_VIEW[level];
      this.controls.minDistance = v.min;
      this.controls.maxDistance = v.max * fit;
      this.controls.target.copy(v.target);
      this.camera.position.copy(v.target).addScaledVector(v.dir, (zoomIn ? v.max * 1.45 : v.min * 0.55) * fit);
      this.camGoalPos = v.target.clone().addScaledVector(v.dir, v.dist * fit);
      this.camGoalTarget = v.target.clone();
      this.bloomPass.strength =
        level === 1 ? 0.24 : level === 2 ? 0.44 : level === 3 ? 0.32 : level === 4 ? 0.40 : level === 5 ? 0.30 : 0.28;
      this.labelElements.forEach((el) => el.classList.remove('visible'));
      this.csfLabelEls.forEach((el) => el.classList.remove('visible'));
      this.vascularLabelEls.forEach((el) => el.classList.remove('visible'));
      this.brainPortalEl?.classList.remove('visible');
      this.labelsLayer.classList.add('micro');
      this.microLabelData = this.labelsForLevel(level, micro);
      this.ensureMicroLabels(this.microLabelData.length);
      this.microPortalData = micro.portals(level);
      this.ensureMicroPortals(this.microPortalData.length);
    }
    this.callbacks.onLevelChange?.(level, prevLevel);
    this.warpEl.classList.remove('on');
    window.setTimeout(() => {
      this.warpEl.classList.remove('in', 'out');
      this.transitioning = false;
      const pending = this.pendingLevel;
      this.pendingLevel = null;
      if (pending && pending.level !== this.level) this.setLevel(pending.level, pending.ctx);
    }, this.reducedMotion ? 60 : 520);
  }

  private ensureMicroLabels(n: number): void {
    while (this.microLabelEls.length < n) {
      const el = document.createElement('div');
      el.className = 'micro-label';
      this.labelsLayer.appendChild(el);
      this.microLabelEls.push(el);
    }
    this.microLabelEls.forEach((el, i) => {
      el.textContent = this.microLabelData[i]?.text ?? '';
      el.classList.toggle('visible', i < n);
    });
  }

  private ensureMicroPortals(n: number): void {
    while (this.microPortalEls.length < n) {
      const idx = this.microPortalEls.length;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'zoom-portal-pin';
      btn.tabIndex = -1;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const portal = this.microPortalData[idx];
        if (portal) this.callbacks.onRequestLevel?.(portal.targetLevel);
      });
      this.labelsLayer.appendChild(btn);
      this.microPortalEls.push(btn);
    }
    this.microPortalEls.forEach((btn, i) => {
      const d = this.microPortalData[i];
      if (d && i < n) {
        btn.innerHTML = `<span class="portal-reticle" aria-hidden="true">⊕</span><span>${d.text}</span>`;
      }
      btn.classList.toggle('visible', i < n);
    });
  }

  private updateMicroLabels(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const { left, right, top, bottom } = this.safeArea;
    const p = this.tmpV1;
    this.microLabelData.forEach((d, i) => {
      const el = this.microLabelEls[i];
      if (!el) return;
      p.copy(d.position).project(this.camera);
      const x = (p.x * 0.5 + 0.5) * w;
      const y = (-p.y * 0.5 + 0.5) * h;
      const inside = p.z < 1 && x > left + 10 && x < (right || w) - 10 && y > top + 10 && y < (bottom || h) - 10;
      el.classList.toggle('visible', this.showLabels && inside);
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -130%)`;
    });
  }

  private updateMicroPortals(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const { left, right, top, bottom } = this.safeArea;
    const p = this.tmpV1;
    for (let i = 0; i < this.microPortalEls.length; i++) {
      const el = this.microPortalEls[i];
      const d = this.microPortalData[i];
      if (!d) {
        el.classList.remove('visible');
        continue;
      }
      p.copy(d.position).project(this.camera);
      const x = (p.x * 0.5 + 0.5) * w;
      const y = (-p.y * 0.5 + 0.5) * h;
      const inside = p.z < 1 && x > left + 14 && x < (right || w) - 14 && y > top + 10 && y < (bottom || h) - 12;
      el.classList.toggle('visible', this.showLabels && inside);
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -115%)`;
    }
  }

  public setLobeColors(on: boolean): void {
    this.lobeGoal = on ? 1 : 0;
  }

  /**
   * Feed gentle underlying cortical tissue highlights that harmonize with the 3D cortical patches.
   */
  private updateCorticalHighlights(elapsed: number): void {
    const modeGain =
      this.viewStyle === 'cortex' ? 0.35 : this.viewStyle === 'connectome' ? 0.15 : this.viewStyle === 'split' ? 0.25 : 0.28;
    const beat = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(elapsed * 1.6);
    const entries: { id: string; weight: number }[] = [];
    for (const r of BRAIN_REGIONS) {
      if (r.category !== 'cortex') continue;
      let weight = 0;
      if (r.id === this.selectedRegionId) weight = 0.85;
      else if (r.id === this.liveStageRegion) weight = 0.65 + 0.20 * beat;
      else if (r.id === this.hoveredRegionId) weight = 0.5;
      else if (this.activeRegionIds.has(r.id)) weight = 0.22;
      if (weight > 0) entries.push({ id: r.id, weight });
    }
    entries.sort((a, b) => b.weight - a.weight);

    let n = 0;
    const tmp = this.tmpColor;
    for (const e of entries) {
      const r = REGION_MAP.get(e.id)!;
      tmp.set(r.color);
      const sides = r.mirror && Math.abs(r.position[0]) > 0.05 ? [1, -1] : [1];
      for (const sgn of sides) {
        if (n >= MAX_HIGHLIGHTS) break;
        this.tissue.uHlPos.value[n].set(r.position[0] * sgn, r.position[1], r.position[2], r.radius * 1.25);
        this.tissue.uHlColor.value[n].set(tmp.r, tmp.g, tmp.b, e.weight * modeGain * 0.75);
        n++;
      }
    }
    this.tissue.uHlCount.value = n;
  }

  public seekMs(tMs: number): void {
    this.pathways.seekMs(tMs);
  }

  /**
   * Deterministically orders Left vs Right hemisphere, rim shells, and cortical patches
   * based on camera X side (with deadzone hysteresis so draw order NEVER flip-flops!).
   */
  private updateDeterministicDrawOrder(): void {
    const camX = this.camera.position.x;
    if (Math.abs(camX) > 0.08) {
      this.lastHemisphereOrderRightFront = camX >= 0;
    }
    const rightInFront = this.lastHemisphereOrderRightFront;

    this.leftHemi.renderOrder = rightInFront ? 14 : 15;
    this.rightHemi.renderOrder = rightInFront ? 15 : 14;
    this.leftHemiRim.renderOrder = rightInFront ? 16 : 17;
    this.rightHemiRim.renderOrder = rightInFront ? 17 : 16;

    for (let i = 0; i < this.corticalPatches.length; i++) {
      const p = this.corticalPatches[i];
      const isFrontSide = (p.side === 1 && rightInFront) || (p.side === -1 && !rightInFront);
      const volBase = (isFrontSide ? 14.15 : 11.40) + i * 0.04;
      p.volumeBackMesh.renderOrder = volBase;
      p.volumeFrontMesh.renderOrder = volBase + 0.02;
      p.mesh.renderOrder = (isFrontSide ? 30 : 20) + i * 0.05;
    }
  }

  private updateSubcorticalEmissive(elapsed: number): void {
    const slowPulse = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(elapsed * 1.5);
    const livePulse = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(elapsed * 2.2);

    // 1. Cortical Regions: Outer Gyri Contour + Watertight 3D Volumetric Solid Slabs
    const atlasOn = this.showAtlasMap;
    const isOpaqueCortex = this.viewStyle === 'cortex';
    const hasFocusedRegion = this.selectedRegionId !== null;
    for (const patch of this.corticalPatches) {
      const id = patch.regionId;
      const isSelected = id === this.selectedRegionId;
      const isHovered = id === this.hoveredRegionId;
      const isActive = this.activeRegionIds.has(id);
      const isLive = id === this.liveStageRegion && this.stageRegions.length > 0;

      // When a specific region is focused in Anatomy mode, keep other atlas volumes subtle so the focused volume pops clearly
      let targetFill = atlasOn ? (hasFocusedRegion ? 0.06 : 0.14) : 0.0;
      let targetBorder = atlasOn ? (hasFocusedRegion ? 0.16 : 0.36) : 0.0;
      let targetGlow = atlasOn ? (hasFocusedRegion ? 0.08 : 0.20) : 0.0;
      let targetVol = atlasOn ? (hasFocusedRegion ? 0.13 : 0.36) : 0.0;
      let targetPulseVal = 0.0;

      if (isActive) {
        targetFill = isLive ? 0.38 : 0.22;
        targetBorder = isLive ? 0.86 : 0.58;
        targetGlow = isLive ? 0.56 : 0.32;
        targetVol = isLive ? 0.74 : 0.48;
        targetPulseVal = isLive ? livePulse * 0.55 : slowPulse * 0.25;
      }
      if (isSelected) {
        targetFill = 0.44;
        targetBorder = 0.94;
        targetGlow = 0.68;
        targetVol = 0.90;
        targetPulseVal = slowPulse * 0.45;
      } else if (isHovered) {
        targetFill = Math.max(targetFill, 0.34);
        targetBorder = Math.max(targetBorder, 0.82);
        targetGlow = Math.max(targetGlow, 0.48);
        targetVol = Math.max(targetVol, 0.68);
      }

      if (isOpaqueCortex) {
        // Opaque tissue covers interior: hide inner 3D volume slab and strengthen outer surface tint
        targetVol = 0.0;
        if (isSelected || isActive || isHovered) {
          targetFill = Math.min(0.72, targetFill * 1.32);
        }
      } else {
        // Keep outer skin lightly tinted so eye sees straight through into 3D cut walls & inner floor
        targetFill *= 0.60;
      }

      const u = patch.material.uniforms;
      u.uFillOpacity.value += (targetFill - u.uFillOpacity.value) * 0.10;
      u.uBorderOpacity.value += (targetBorder - u.uBorderOpacity.value) * 0.10;
      u.uGlow.value += (targetGlow - u.uGlow.value) * 0.10;
      u.uPulse.value += (targetPulseVal - u.uPulse.value) * 0.10;
      patch.mesh.visible =
        !this.sliceState.enabled && (u.uFillOpacity.value > 0.004 || u.uBorderOpacity.value > 0.004 || atlasOn);

      const vb = patch.volumeBackMat.uniforms;
      const vf = patch.volumeFrontMat.uniforms;
      const nextVol = vf.uVolumeOpacity.value + (targetVol - vf.uVolumeOpacity.value) * 0.10;
      vb.uVolumeOpacity.value = nextVol;
      vf.uVolumeOpacity.value = nextVol;
      vb.uGlow.value = u.uGlow.value;
      vf.uGlow.value = u.uGlow.value;
      vb.uPulse.value = u.uPulse.value;
      vf.uPulse.value = u.uPulse.value;

      const volVisible = !this.sliceState.enabled && nextVol > 0.004;
      patch.volumeBackMesh.visible = volVisible;
      patch.volumeFrontMesh.visible = volVisible;
    }

    // 2. Sculpted Deep Subcortical Limbic Organs
    for (const [regionId, meshes] of this.subcorticalRegionMeshes.entries()) {
      const isSelected = regionId === this.selectedRegionId;
      const isHovered = regionId === this.hoveredRegionId;
      const isActive = this.activeRegionIds.has(regionId);
      const isLive = regionId === this.liveStageRegion && this.stageRegions.length > 0;

      for (const m of meshes) {
        const mat = m.material as THREE.MeshPhysicalMaterial;
        let targetIntensity = this.showAtlasMap ? 0.30 : 0.14;
        let targetOpacity = this.viewStyle === 'split' ? 0.46 : this.showAtlasMap ? 0.52 : 0.22;

        if (isActive) {
          targetIntensity = isLive ? 0.76 + 0.20 * livePulse : 0.48 + 0.12 * slowPulse;
          targetOpacity = isLive ? 0.88 : 0.74;
        }
        if (isSelected) {
          targetIntensity = 0.82 + 0.18 * slowPulse;
          targetOpacity = 0.94;
        } else if (isHovered) {
          targetIntensity = Math.max(targetIntensity, 0.68);
          targetOpacity = Math.max(targetOpacity, 0.84);
        }

        if (this.viewStyle === 'cortex' && !isSelected && !isActive) {
          targetOpacity = 0.20;
        }

        mat.emissiveIntensity += (targetIntensity - mat.emissiveIntensity) * 0.09;
        mat.opacity += (targetOpacity - mat.opacity) * 0.09;
      }
    }

    // 3. Cerebellum & Brainstem full-organ anatomical highlight
    const highlightHindbrain = (
      regionId: string,
      mat: THREE.MeshPhysicalMaterial,
      baseEmissiveHex: string,
      activeColorHex: string
    ) => {
      const isSelected = regionId === this.selectedRegionId;
      const isHovered = regionId === this.hoveredRegionId;
      const isActive = this.activeRegionIds.has(regionId);
      const isLive = regionId === this.liveStageRegion && this.stageRegions.length > 0;

      this.tmpColor.set(isSelected || isActive || isHovered ? activeColorHex : baseEmissiveHex);
      mat.emissive.lerp(this.tmpColor, 0.09);

      let targetInt = 0.30;
      if (isSelected) targetInt = 0.72 + 0.14 * slowPulse;
      else if (isLive) targetInt = 0.68 + 0.18 * livePulse;
      else if (isActive) targetInt = 0.48 + 0.10 * slowPulse;
      else if (isHovered) targetInt = 0.58;
      mat.emissiveIntensity += (targetInt - mat.emissiveIntensity) * 0.09;
    };

    highlightHindbrain('cerebellum', this.cerebellumMat, '#0c1726', '#60a5fa');
    highlightHindbrain('brainstem', this.brainstemMat, '#0e1a2b', '#e8c47a');

    // Corpus callosum clarity enhances in split mode
    const ccMat = this.subcortical.corpusCallosum.material as THREE.MeshPhysicalMaterial;
    const ccTargetOp = this.viewStyle === 'split' ? 0.68 : this.viewStyle === 'connectome' ? 0.20 : 0.24;
    ccMat.opacity += (ccTargetOp - ccMat.opacity) * 0.09;
  }

  private labelPriority(regionId: string): number {
    if (regionId === this.selectedRegionId) return 0;
    if (regionId === this.hoveredRegionId) return 1;
    if (regionId === this.liveStageRegion) return 2;
    if (this.activeRegionIds.has(regionId)) return 3;
    return 4;
  }

  /**
   * Projects region labels to screen space and lays them out without overlaps:
   * higher-priority labels (selected > hovered > live stage > active) are placed first;
   * a colliding label is lifted one or two rows with a leader line to its anchor,
   * and hidden only if no free slot exists.
   */
  private updateProjectedLabels(): void {
    if (!this.showLabels || this.level > 0) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    const proj = this.tmpV1;
    const toPoint = this.tmpV2;
    const camDir = this.tmpV3;
    this.camera.getWorldDirection(camDir);

    const { left, right, top, bottom } = this.safeArea;
    const minX = left + 16;
    const maxX = (right || width) - 16;
    const minY = top + 16;
    const maxY = (bottom || height) - 12;

    const candidates: LabelPlacement[] = [];

    for (const region of BRAIN_REGIONS) {
      const el = this.labelElements.get(region.id);
      if (!el) continue;

      const isActive = this.activeRegionIds.has(region.id);
      const isSelected = this.selectedRegionId === region.id;
      const isHovered = this.hoveredRegionId === region.id;

      const shouldShow =
        this.csfSpotlight || this.vascularSpotlight
          ? isHovered
          : isSelected ||
            isHovered ||
            isActive ||
            (this.activeRegionIds.size === 0 &&
              ['pfc', 'v1', 's1', 'hippocampus', 'amygdala', 'cerebellum'].includes(region.id));

      el.classList.toggle('is-selected', isSelected);
      el.classList.toggle('is-active', isActive && !isSelected);
      el.classList.toggle('is-live', region.id === this.liveStageRegion && !isSelected);
      // In the opaque 외피 해부 view deep structures are hidden behind the cortex: mark their pins
      el.classList.toggle(
        'is-occluded',
        this.viewStyle === 'cortex' && !['cortex', 'hindbrain', 'sensory'].includes(region.category)
      );

      if (!shouldShow) {
        if (el.classList.contains('visible')) el.classList.remove('visible');
        continue;
      }

      // Right-hemisphere cortex labels follow the split-open right hemisphere
      const splitShift = region.category === 'cortex' && region.position[0] > 0.05 ? this.rightHemi.position.x : 0;
      proj.set(region.position[0] + splitShift, region.position[1], region.position[2]);
      proj.applyMatrix4(this.brainRoot.matrixWorld);

      toPoint.copy(proj).sub(this.camera.position);
      if (toPoint.dot(camDir) < 0) {
        if (el.classList.contains('visible')) el.classList.remove('visible');
        continue;
      }

      proj.project(this.camera);
      const x = (proj.x * 0.5 + 0.5) * width;
      const y = (-proj.y * 0.5 + 0.5) * height;

      if (x < minX || x > maxX || y < minY || y > maxY) {
        if (el.classList.contains('visible')) el.classList.remove('visible');
        continue;
      }

      candidates.push({ el, regionId: region.id, x, y, priority: this.labelPriority(region.id) });
    }

    // 3D CSF Circulation Station Pins (all 7 in CSF spotlight/ventricles focus, 3 key landmarks in ambient CSF mode)
    const fullCsfPins = this.csfSpotlight || this.selectedRegionId === 'ventricles';
    for (const pin of CSF_PIN_LABELS) {
      const el = this.csfLabelEls.get(pin.id);
      if (!el) continue;
      const skipDupLat = this.selectedRegionId === 'ventricles' && pin.id === 'csf-lat';
      const showPin =
        this.csfEnabled && !this.vascularSpotlight && !skipDupLat && (fullCsfPins || pin.ambientVisible);
      const isStageActive = this.csfSpotlight && this.csfActiveStage === pin.stageIndex;
      el.classList.toggle('is-selected', isStageActive);
      el.classList.toggle('is-live', this.csfSpotlight && this.csfActiveStage < 0);

      if (!showPin) {
        if (el.classList.contains('visible')) el.classList.remove('visible');
        continue;
      }

      proj.set(pin.position[0], pin.position[1], pin.position[2]);
      proj.applyMatrix4(this.brainRoot.matrixWorld);
      toPoint.copy(proj).sub(this.camera.position);
      if (toPoint.dot(camDir) < 0) {
        if (el.classList.contains('visible')) el.classList.remove('visible');
        continue;
      }
      proj.project(this.camera);
      const x = (proj.x * 0.5 + 0.5) * width;
      const y = (-proj.y * 0.5 + 0.5) * height;
      if (x < minX || x > maxX || y < minY || y > maxY) {
        if (el.classList.contains('visible')) el.classList.remove('visible');
        continue;
      }

      const prio = isStageActive ? 0 : fullCsfPins ? 1.5 : 3.6;
      candidates.push({ el, regionId: pin.id, x, y, priority: prio });
    }

    // 3D Cerebrovascular Pins (all 7 in Vascular spotlight/cerebrovascular focus, 3 key landmarks in ambient mode)
    const fullVascPins = this.vascularSpotlight || this.selectedRegionId === 'cerebrovascular';
    for (const pin of VASCULAR_PIN_LABELS) {
      const el = this.vascularLabelEls.get(pin.id);
      if (!el) continue;
      const skipDupWillis = this.selectedRegionId === 'cerebrovascular' && pin.id === 'vasc-willis';
      const showPin =
        this.vascularEnabled && !this.csfSpotlight && !skipDupWillis && (fullVascPins || pin.ambientVisible);
      const isStageActive = this.vascularSpotlight && this.vascularActiveStage === pin.stageIndex;
      el.classList.toggle('is-selected', isStageActive);
      el.classList.toggle('is-live', this.vascularSpotlight && this.vascularActiveStage < 0);

      if (!showPin) {
        if (el.classList.contains('visible')) el.classList.remove('visible');
        continue;
      }

      if (pin.id === 'vasc-mca') {
        proj.set(pin.position[0], pin.position[1], pin.position[2]).applyMatrix4(this.rightHemi.matrix);
      } else {
        proj.set(pin.position[0], pin.position[1], pin.position[2]);
      }
      proj.applyMatrix4(this.brainRoot.matrixWorld);
      toPoint.copy(proj).sub(this.camera.position);
      if (toPoint.dot(camDir) < 0) {
        if (el.classList.contains('visible')) el.classList.remove('visible');
        continue;
      }
      proj.project(this.camera);
      const x = (proj.x * 0.5 + 0.5) * width;
      const y = (-proj.y * 0.5 + 0.5) * height;
      if (x < minX || x > maxX || y < minY || y > maxY) {
        if (el.classList.contains('visible')) el.classList.remove('visible');
        continue;
      }

      const prio = isStageActive ? 0 : fullVascPins ? 1.5 : 3.5;
      candidates.push({ el, regionId: pin.id, x, y, priority: prio });
    }

    candidates.sort((a, b) => a.priority - b.priority);
    const placed: { l: number; t: number; r: number; b: number }[] = [];
    const overlaps = (l: number, t: number, r: number, b: number) =>
      placed.some((p) => l < p.r + LABEL_GAP && r > p.l - LABEL_GAP && t < p.b + LABEL_GAP && b > p.t - LABEL_GAP);

    for (const c of candidates) {
      const size = this.labelSizes.get(c.regionId) ?? { w: 90, h: 24 };
      const row = size.h + LABEL_GAP;
      const l = c.x - size.w / 2;
      const r = c.x + size.w / 2;
      const baseTop = c.y - size.h * 1.35;
      // Try the previous slot first so labels don't flicker between rows while rotating
      const prev = this.labelShift.get(c.regionId) ?? 0;
      const shifts = [...new Set([prev, 0, row, row * 2])];

      let shift: number | null = null;
      for (const sft of shifts) {
        const t = baseTop - sft;
        if (t < top + 4) continue;
        if (!overlaps(l, t, r, t + size.h)) {
          shift = sft;
          break;
        }
      }
      if (shift === null && c.priority <= 1) shift = 0; // never hide the selected / hovered label

      if (shift === null) {
        if (c.el.classList.contains('visible')) c.el.classList.remove('visible');
        this.labelShift.delete(c.regionId);
        continue;
      }

      const t = baseTop - shift;
      placed.push({ l, t, r, b: t + size.h });
      this.labelShift.set(c.regionId, shift);
      const sx = Math.round(l * 2) / 2;
      const sy = Math.round(t * 2) / 2;
      const nextTransform = `translate3d(${sx}px, ${sy}px, 0)`;
      if (this.labelLastTransform.get(c.regionId) !== nextTransform) {
        this.labelLastTransform.set(c.regionId, nextTransform);
        c.el.style.transform = nextTransform;
      }
      c.el.style.setProperty('--leader', `${(shift + size.h * 0.35 - 2).toFixed(1)}px`);
      c.el.classList.toggle('has-leader', shift > 0);
      if (!c.el.classList.contains('visible')) c.el.classList.add('visible');
    }

    // Show clickable 3D zoom-target portal pin right below the focused brain region (or CSF / Vascular pial surface) at Level 0
    if (this.brainPortalEl) {
      const placePortal = (worldLocal: THREE.Vector3, key: string, html: string) => {
        const el = this.brainPortalEl!;
        worldLocal.applyMatrix4(this.brainRoot.matrixWorld);
        toPoint.copy(worldLocal).sub(this.camera.position);
        worldLocal.project(this.camera);
        const px = (worldLocal.x * 0.5 + 0.5) * width;
        const basePy = (-worldLocal.y * 0.5 + 0.5) * height + 16;
        if (toPoint.dot(camDir) <= 0 || px < minX || px > maxX || basePy < minY || basePy > maxY) {
          el.classList.remove('visible');
          return;
        }
        if (this.brainPortalLastRegion !== key) {
          this.brainPortalLastRegion = key;
          el.innerHTML = html;
        }
        const pw = el.offsetWidth || 215;
        const ph = el.offsetHeight || 26;
        const pl = px - pw / 2;
        const pr = px + pw / 2;
        let chosenY: number | null = null;
        for (const dy of [0, ph + LABEL_GAP + 2, (ph + LABEL_GAP + 2) * 2]) {
          const candY = basePy + dy;
          if (candY + ph > maxY) continue;
          if (!overlaps(pl, candY, pr, candY + ph)) {
            chosenY = candY;
            break;
          }
        }
        if (chosenY === null) {
          el.classList.remove('visible');
          return;
        }
        el.style.transform = `translate3d(${px.toFixed(1)}px, ${chosenY.toFixed(1)}px, 0) translate(-50%, 0)`;
        el.classList.add('visible');
      };

      if (this.showLabels && !this.sliceState.enabled && this.csfSpotlight) {
        placePortal(
          proj.set(0.0, 1.24, 0.42),
          '__csf__',
          `<span class="portal-reticle" aria-hidden="true">⊕</span><span>지주막하 CSF · 3중 뇌막 단면 확대 (1 cm)</span>`
        );
      } else if (this.showLabels && !this.sliceState.enabled && this.vascularSpotlight) {
        placePortal(
          proj.set(0.55, 0.95, 0.35).applyMatrix4(this.rightHemi.matrix),
          '__vasc__',
          `<span class="portal-reticle" aria-hidden="true">⊕</span><span>연막 동맥 · 관통 세동맥 단면 확대 (1 cm)</span>`
        );
      } else {
        const focusId = this.selectedRegionId ?? this.liveStageRegion;
        const focusReg = focusId ? REGION_MAP.get(focusId) : undefined;
        if (this.showLabels && !this.sliceState.enabled && focusReg && focusId !== 'eye') {
          const splitShift = focusReg.category === 'cortex' && focusReg.position[0] > 0.05 ? this.rightHemi.position.x : 0;
          placePortal(
            proj.set(focusReg.position[0] + splitShift, focusReg.position[1], focusReg.position[2]),
            focusReg.id,
            `<span class="portal-reticle" aria-hidden="true">⊕</span><span>${focusReg.nameKo} 이랑 단면 확대 (1 cm)</span>`
          );
        } else {
          this.brainPortalEl.classList.remove('visible');
        }
      }
    }
  }

  private animate = (time?: number): void => {
    this.rafId = requestAnimationFrame(this.animate);
    this.timer.update(time);
    const rawDt = this.timer.getDelta();
    const dt = Math.min(rawDt, 0.05);
    const elapsed = this.timer.getElapsed();
    this.adaptResolution(rawDt);

    // Subtle living breath float (stabilized at y = 0 during MRI slicing for diagnostic alignment)
    if (this.sliceState.enabled) {
      this.brainRoot.position.y += (0 - this.brainRoot.position.y) * 0.16;
    } else {
      this.brainRoot.position.y = this.reducedMotion ? 0 : Math.sin(elapsed * 0.75) * 0.032;
    }
    if (!this.reducedMotion) this.ambientStars.rotation.y = elapsed * 0.01;
    const ambientTime = this.reducedMotion ? 0 : elapsed;
    this.cosmos.update(ambientTime, this.targetCoreColor, this.pixelRatio);
    this.cinematic.uniforms.uTime.value = ambientTime;

    // Smooth hemisphere split-cutaway interpolation (closed to midline during MRI cross-section!)
    const splitGoal = this.viewStyle === 'split' && !this.sliceState.enabled ? 1 : 0;
    this.rightSplitProgress += (splitGoal - this.rightSplitProgress) * 0.085;
    const splitOffset = this.rightSplitProgress * 1.48;
    const splitRot = this.rightSplitProgress * 0.16;
    this.rightHemi.position.x = splitOffset;
    this.rightHemiRim.position.x = splitOffset;
    this.rightCorticalGroup.position.x = splitOffset;
    this.pathways.setSplitOffset(splitOffset);
    this.csf.setSplitOffset(splitOffset, splitRot);
    this.vascular.setSplitOffset(splitOffset, splitRot);
    this.rightHemi.rotation.y = splitRot;
    this.rightHemiRim.rotation.y = splitRot;
    this.rightCorticalGroup.rotation.y = splitRot;

    // Smooth core light & rim tint interpolation toward active mood color
    this.coreLight.color.lerp(this.targetCoreColor, 0.06);
    this.rimMat.uniforms.uColor.value.lerp(this.targetCoreColor, 0.045);
    this.rimLight.color.lerp(this.targetCoreColor, 0.04);
    this.coreLight.intensity = 1.95 + 0.12 * Math.sin(elapsed * 1.2);

    // Smooth camera fly-to
    if (this.camGoalPos && this.camGoalTarget) {
      this.camera.position.lerp(this.camGoalPos, 0.095);
      this.controls.target.lerp(this.camGoalTarget, 0.105);
      if (
        this.camera.position.distanceTo(this.camGoalPos) < 0.03 &&
        this.controls.target.distanceTo(this.camGoalTarget) < 0.02
      ) {
        this.camGoalPos = null;
        this.camGoalTarget = null;
      }
    }

    // Ease the projection centre toward the middle of the free area (e.g. after hiding panels)
    const dx = this.viewOffsetGoal.x - this.viewOffsetCur.x;
    const dy = this.viewOffsetGoal.y - this.viewOffsetCur.y;
    if (Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25) {
      this.viewOffsetCur.x += dx * 0.12;
      this.viewOffsetCur.y += dy * 0.12;
      this.applyViewOffset();
    }

    this.controls.autoRotate = this.autoRotate && !this.camGoalPos;
    this.controls.update();

    // Micro levels render their own scene; the brain simulation is paused meanwhile
    if (this.level > 0 && this.micro) {
      const sdt = this.playing ? dt * this.speedMultiplier : 0;
      const motion = this.reducedMotion ? 0.2 : 1;
      if (this.level === 1) this.micro.slab.update(sdt, motion, this.pixelRatio);
      else if (this.level === 2) this.micro.network.update(sdt, motion, this.pixelRatio);
      else if (this.level === 3) this.micro.unit.update(sdt, motion, this.pixelRatio);
      else if (this.level === 4) this.micro.synapse.update(sdt, this.pixelRatio);
      else if (this.level === 5) this.micro.nano.update(sdt, motion, this.pixelRatio);
      else this.micro.dna.update(sdt, motion, this.pixelRatio);
      this.updateMicroLabels();
      this.updateMicroPortals();
      this.composer.render();
      return;
    }

    // Update deterministic draw order BEFORE rendering to guarantee zero transparent sort-flipping
    this.updateDeterministicDrawOrder();

    // Update neural pulses & subcortical glows
    const cascade = this.pathways.update(
      dt,
      elapsed,
      this.speedMultiplier,
      this.playing,
      this.selectedRegionId,
      this.hoveredRegionId
    );
    if (cascade.stageIndex !== this.lastReportedStage) {
      this.lastReportedStage = cascade.stageIndex;
      this.liveStageRegion = this.stageRegions[cascade.stageIndex] ?? null;
      this.callbacks.onStageChange(cascade.stageIndex);
    }
    this.callbacks.onTimeline?.(cascade);

    // Update 3D Cerebrospinal Fluid (CSF) & Complete Cerebrovascular pulsatile hemodynamics
    this.csf.update(dt, elapsed, this.speedMultiplier, this.playing, this.pixelRatio, this.reducedMotion);
    this.vascular.update(dt, this.speedMultiplier, this.playing, this.pixelRatio, this.reducedMotion);

    this.updateSubcorticalEmissive(elapsed);
    this.updateCorticalHighlights(elapsed);
    this.updateEyes(elapsed);
    this.tissue.uRealism.value += (this.realismGoal - this.tissue.uRealism.value) * 0.08;
    this.tissue.uLobeMix.value += (this.lobeGoal - this.tissue.uLobeMix.value) * 0.08;
    // Warm operating-room fill for the tissue view, cool observatory light otherwise
    const rl = this.tissue.uRealism.value;
    this.hemiLight.color.copy(this.hemiSkyCool).lerp(this.hemiSkyWarm, rl);
    this.hemiLight.groundColor.copy(this.hemiGroundCool).lerp(this.hemiGroundWarm, rl);
    this.hemiLight.intensity = 0.72 + 0.28 * rl;
    const cnOp = this.viewStyle === 'connectome' ? 0.16 : 0.34 + 0.66 * rl;
    this.cranialNerves.material.opacity = cnOp;
    this.cranialNerves.material.depthWrite = rl > 0.85;
    this.rimLight.intensity = 1.25 - 0.82 * rl; // mood-tinted rim would otherwise cast blue/red onto tissue
    // Camera-relative key light: the fixed key comes from +x, leaving the left lateral surface
    // flat-lit. Raking light from the viewer's upper-left brings out gyri from any angle.
    const camRight = this.tmpV1.setFromMatrixColumn(this.camera.matrixWorld, 0);
    const camUp = this.tmpV2.setFromMatrixColumn(this.camera.matrixWorld, 1);
    this.headLight.position
      .copy(this.camera.position)
      .addScaledVector(camRight, -3.2)
      .addScaledVector(camUp, 3.6);
    this.headLight.target.position.copy(this.controls.target);
    this.headLight.intensity = 0.25 + 1.25 * rl;
    this.brainRoot.updateMatrixWorld();
    if (this.sliceState.enabled) this.syncMriSlice();
    this.updateProjectedLabels();

    this.composer.render();
  };

  /**
   * Every ~45 frames (after a brief 45-frame warm-up), if the average frame rate drops below
   * ~36 fps, step the pixel ratio down by 0.25 (never below 1). Only ever lowers so it can't oscillate.
   */
  private adaptResolution(rawDt: number): void {
    this.framesSeen++;
    if (this.framesSeen < 45 || rawDt <= 0 || rawDt > 0.5) return; // skip warm-up / tab switches
    this.frameAcc += rawDt;
    this.frameCount++;
    if (this.frameCount < 45) return;
    const avg = this.frameAcc / this.frameCount;
    this.frameAcc = 0;
    this.frameCount = 0;
    if (avg > 1 / 36 && this.pixelRatio > 1) {
      this.pixelRatio = Math.max(1, this.pixelRatio - 0.25);
      this.renderer.setPixelRatio(this.pixelRatio);
      this.composer.setPixelRatio(this.pixelRatio);
      this.handleResize();
    }
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointerleave', this.handlePointerLeave);
    this.canvas.removeEventListener('pointercancel', this.handlePointerCancel);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    this.controls.dispose();
    this.timer.dispose();
    this.cosmos.dispose();
    this.mriSlice.dispose();
    this.csf.dispose();
    this.vascular.dispose();
    this.envMap?.dispose();
    this.renderer.dispose();
  }
}
