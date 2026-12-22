import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3Tuple } from '../data/neuroscience';

export interface CsfStageInfo {
  index: number;
  titleKo: string;
  subtitleEn: string;
  badge: string;
  detailKo: string;
  labelPos: Vec3Tuple;
  cameraPos: Vec3Tuple;
  cameraTarget: Vec3Tuple;
}

/**
 * 6 Canonical Physiological Stages of Human Cerebrospinal Fluid (CSF) Circulation:
 * Choroid Plexus Secretion → Foramen of Monro & 3rd Ventricle → Cerebral Aqueduct of Sylvius →
 * 4th Ventricle & Magendie/Luschka Exit → Cisterns, Spinal Loop & Cortical Subarachnoid Space →
 * Arachnoid Granulations & Superior Sagittal Sinus Venous Reabsorption.
 */
export const CSF_STAGES: CsfStageInfo[] = [
  {
    index: 0,
    titleKo: '① 측뇌실 · 맥락얼기 (CSF 생성)',
    subtitleEn: 'Lateral Ventricles & Choroid Plexus Secretion',
    badge: '~500 mL/일 분비',
    detailKo:
      '좌·우 대뇌반구 심부의 C자형 측뇌실(전각·중심부·삼각부·후각·측두각) 내부 맥락얼기(Choroid Plexus) 모세혈관과 상의세포(Ependyma)가 혈장을 능동 여과·분비하여 하루 약 500 mL의 투명한 뇌척수액을 생성합니다.',
    labelPos: [-0.24, 0.30, 0.16],
    cameraPos: [3.25, 1.25, 2.85],
    cameraTarget: [0.0, 0.12, -0.08],
  },
  {
    index: 1,
    titleKo: '② 몬로공 · 제3뇌실 (간뇌 정중강)',
    subtitleEn: 'Foramina of Monro → Third Ventricle',
    badge: '좌·우 뇌실 합류',
    detailKo:
      '좌·우 측뇌실에서 생성된 뇌척수액이 실간공(몬로공, Foramen of Monro)을 통과해 좌·우 시상(Thalamus) 사이의 좁은 정중 틈새인 제3뇌실로 합류하며 시상간유착(Massa Intermedia) 둘레를 감싸 흐릅니다.',
    labelPos: [0.0, 0.08, 0.14],
    cameraPos: [2.95, 0.72, 2.65],
    cameraTarget: [0.0, 0.02, 0.02],
  },
  {
    index: 2,
    titleKo: '③ 중뇌수도 (실비우스 수도 박동류)',
    subtitleEn: 'Cerebral Aqueduct of Sylvius',
    badge: '지름 ~1.5 mm 가속 구간',
    detailKo:
      '중뇌 등쪽을 관통하는 지름 약 1.5–2 mm의 좁은 통로(실비우스 수도)를 지나며 유속이 가장 빨라집니다. 심장 수축기마다 뇌동맥이 팽창할 때 아래로 강하게 밀려 내려가고 이완기에 일부 되돌아오는 심박 연동 박동류(Pulsatile Flow)가 뚜렷하게 관찰됩니다.',
    labelPos: [0.0, -0.54, -0.45],
    cameraPos: [2.85, -0.25, 1.65],
    cameraTarget: [0.0, -0.52, -0.42],
  },
  {
    index: 3,
    titleKo: '④ 제4뇌실 · 마장디공 · 루슈카공',
    subtitleEn: 'Fourth Ventricle & Median / Lateral Apertures',
    badge: '뇌실 → 지주막하강 출구',
    detailKo:
      '교뇌·연수 등쪽과 소뇌 사이의 마름모꼴 제4뇌실에 도달한 뒤, 중앙의 마장디공(Foramen of Magendie)과 좌·우 외측의 루슈카공(Foramina of Luschka) 3개의 출구를 통해 뇌 내부(뇌실계)에서 뇌 표면(지주막하강)으로 빠져나갑니다.',
    labelPos: [0.0, -1.14, -0.70],
    cameraPos: [2.95, -0.95, -1.85],
    cameraTarget: [0.0, -1.12, -0.68],
  },
  {
    index: 4,
    titleKo: '⑤ 뇌수조 · 척수 · 대뇌 지주막하강 & 글림프계',
    subtitleEn: 'Cisterns, Subarachnoid Space & Glymphatic Influx',
    badge: '부력 완충 · 노폐물 세척',
    detailKo:
      '대수조(Cisterna Magna)와 척수 지주막하강, 뇌저수조(교뇌·각간·시교차수조)를 거쳐 대뇌 반구 전체의 지주막하강을 감싸며 상승합니다. 약 1,400 g의 뇌를 부력으로 띄워 실효 하중을 ~50 g으로 줄이고, 일부는 관통동맥 혈관주위공간(글림프계)으로 스며들어 대사 노폐물을 씻어냅니다.',
    labelPos: [1.18, 0.28, 0.56],
    cameraPos: [3.95, 0.45, 2.55],
    cameraTarget: [0.0, -0.22, -0.08],
  },
  {
    index: 5,
    titleKo: '⑥ 지주막 과립 · 상시상정맥동 (재흡수)',
    subtitleEn: 'Arachnoid Granulations → Superior Sagittal Sinus',
    badge: '일방 압력밸브 정맥 배출',
    detailKo:
      '대뇌 정수리 중앙을 따라 달리는 경막 정맥동인 상시상정맥동(Superior Sagittal Sinus) 속으로 돌출된 지주막 과립(Arachnoid Granulations)이 일방 압력 밸브 역할을 하여, 순환을 마친 뇌척수액을 정맥혈로 재흡수·배출하며 두개내압(ICP) 평형을 유지합니다.',
    labelPos: [0.0, 1.44, 0.12],
    cameraPos: [2.85, 2.35, 2.25],
    cameraTarget: [0.0, 0.92, -0.05],
  },
];

export interface CsfPinLabel {
  id: string;
  stageIndex: number;
  text: string;
  position: Vec3Tuple;
  ambientVisible: boolean;
}

export const CSF_PIN_LABELS: CsfPinLabel[] = [
  { id: 'csf-lat', stageIndex: 0, text: '측뇌실 · 맥락얼기 (CSF 생성)', position: [0.22, 0.28, 0.16], ambientVisible: true },
  { id: 'csf-third', stageIndex: 1, text: '몬로공 · 제3뇌실', position: [0.0, 0.06, 0.14], ambientVisible: false },
  { id: 'csf-aq', stageIndex: 2, text: '중뇌수도 (실비우스 수도)', position: [0.0, -0.54, -0.45], ambientVisible: false },
  { id: 'csf-fourth', stageIndex: 3, text: '제4뇌실 · 마장디/루슈카공', position: [0.0, -1.14, -0.70], ambientVisible: true },
  { id: 'csf-cistern', stageIndex: 4, text: '대수조 · 척수 지주막하 순환', position: [0.0, -1.68, -0.76], ambientVisible: false },
  { id: 'csf-subarach', stageIndex: 4, text: '대뇌 지주막하강 CSF 흐름', position: [1.22, 0.34, 0.48], ambientVisible: false },
  { id: 'csf-sinus', stageIndex: 5, text: '지주막 과립 · 상시상정맥동 (흡수)', position: [0.0, 1.44, 0.10], ambientVisible: true },
];

function mergeClean(geos: THREE.BufferGeometry[], keepAttr?: string[]): THREE.BufferGeometry {
  if (geos.length === 0) return new THREE.BufferGeometry();
  const allowed = new Set(['position', 'normal', ...(keepAttr ?? [])]);
  const norm = geos.map((g) => {
    const out = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(out.attributes)) {
      if (!allowed.has(k)) out.deleteAttribute(k);
    }
    g.dispose();
    return out;
  });
  const merged = mergeGeometries(norm, false);
  for (const g of norm) g.dispose();
  return merged ?? new THREE.BufferGeometry();
}

/**
 * Evaluates a point sitting `clearance` units outside the analytical cerebral hemisphere envelope
 * (matching BrainGeometry.createHemisphereGeometry) so external subarachnoid CSF streamlines
 * drape smoothly over the true frontal, temporal, parietal, and occipital convexities.
 */
function evalSubarachnoidEnvelope(side: -1 | 1, ux: number, uy: number, uz: number, clearance = 0.052): THREE.Vector3 {
  const len = Math.hypot(ux, uy, uz) || 1;
  const nx = (Math.abs(ux) / len) * side;
  const ny = uy / len;
  const nz = uz / len;
  const lat = Math.max(0, nx * side);

  let x = side * (0.045 + Math.pow(lat, 0.88) * 1.44);
  let y = ny * 1.34;
  let z = nz * 2.12;

  if (nz > 0.2) {
    const fT = (nz - 0.2) / 0.8;
    x *= 1.0 - 0.22 * fT * fT;
    if (ny < 0) y += 0.28 * fT * Math.abs(ny);
  }
  if (nz < -0.2) {
    const oT = (-nz - 0.2) / 0.8;
    x *= 1.0 - 0.26 * oT * oT;
    if (ny < 0.05) {
      const tent = Math.max(0, 0.05 - ny);
      y += 0.62 * oT * tent;
    }
  }
  const parietalDome = Math.exp(-(((nz + 0.22) * (nz + 0.22)) / 0.42 + ((ny - 0.72) * (ny - 0.72)) / 0.28));
  y += parietalDome * 0.08;

  // Outward radial offset into the subarachnoid CSF space
  const out = new THREE.Vector3(nx * 1.15, ny * 1.0, nz * 0.75);
  const outLen = out.length() || 1;
  return new THREE.Vector3(
    x + (out.x / outLen) * clearance,
    y + (out.y / outLen) * clearance,
    z + (out.z / outLen) * clearance
  );
}

/** Builds a smoothly tapered TubeGeometry along `pts` with optional `aFlowU` and `aStage` attributes. */
function buildTaperedTube(
  pts: THREE.Vector3[],
  radii: (u: number) => number,
  tubularSegs = 44,
  radialSegs = 12,
  stageTag?: number
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, tubularSegs, 1.0, radialSegs, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const ring = radialSegs + 1;
  const center = new THREE.Vector3();
  const flowU = stageTag !== undefined ? new Float32Array(pos.count) : null;
  const stageArr = stageTag !== undefined ? new Float32Array(pos.count) : null;

  for (let i = 0; i <= tubularSegs; i++) {
    const u = i / tubularSegs;
    curve.getPointAt(u, center);
    const r = radii(u);
    for (let j = 0; j < ring; j++) {
      const idx = i * ring + j;
      pos.setXYZ(
        idx,
        center.x + (pos.getX(idx) - center.x) * r,
        center.y + (pos.getY(idx) - center.y) * r,
        center.z + (pos.getZ(idx) - center.z) * r
      );
      if (flowU && stageArr) {
        flowU[idx] = u;
        stageArr[idx] = stageTag!;
      }
    }
  }
  if (flowU && stageArr) {
    geo.setAttribute('aFlowU', new THREE.BufferAttribute(flowU, 1));
    geo.setAttribute('aStage', new THREE.BufferAttribute(stageArr, 1));
  }
  geo.computeVertexNormals();
  return geo;
}

interface FlowPath {
  curve: THREE.CatmullRomCurve3;
  stage: number;
  speed: number;
  pulsatility: number;
  spread: number;
  venousFade: boolean;
}

interface ParticleGroup {
  points: THREE.Points;
  mat: THREE.ShaderMaterial;
  paths: FlowPath[];
  pos: Float32Array;
  alpha: Float32Array;
  color: Float32Array;
  stageAttr: Float32Array;
  seeds: Float32Array; // [pathIdx, u0, radialOffsetX, radialOffsetY]
}

export class CsfSystem {
  public readonly root = new THREE.Group();
  public readonly ventriclesMesh: THREE.Mesh;

  private readonly rightSubarachnoidGroup = new THREE.Group();
  private readonly ventricleMat: THREE.ShaderMaterial;
  private readonly choroidMat: THREE.ShaderMaterial;
  private readonly sinusMat: THREE.ShaderMaterial;
  private readonly granMat: THREE.ShaderMaterial;
  private readonly ribbonMats: THREE.ShaderMaterial[] = [];
  private readonly particleGroups: ParticleGroup[] = [];

  private enabled = true;
  private opacityCur = 1.0;
  private opacityGoal = 1.0;
  private spotlightGoal = 0.0;
  private spotlightCur = 0.0;
  private activeStage = -1;

  private readonly tmpPt = new THREE.Vector3();
  private readonly tmpTan = new THREE.Vector3();

  constructor() {
    this.root.name = 'CsfCirculationSystem';

    /* =====================================================================
       1. 3D VENTRICULAR SYSTEM CHAMBERS (Lateral, Monro, 3rd, Aqueduct, 4th)
       ===================================================================== */
    const ventGeos: THREE.BufferGeometry[] = [];

    for (const side of [-1, 1] as const) {
      // Main C-arch: Frontal Horn → Central Body → Atrium/Trigone → Temporal (Inferior) Horn
      ventGeos.push(
        buildTaperedTube(
          [
            new THREE.Vector3(side * 0.20, 0.12, 0.62),  // Frontal horn anterior tip
            new THREE.Vector3(side * 0.11, 0.21, 0.24),  // Anterior body above Monro
            new THREE.Vector3(side * 0.17, 0.23, -0.14), // Central body beneath Corpus Callosum
            new THREE.Vector3(side * 0.27, 0.16, -0.50), // Atrium / Trigone
            new THREE.Vector3(side * 0.43, -0.13, -0.53), // Descent into Temporal lobe
            new THREE.Vector3(side * 0.52, -0.36, -0.22), // Temporal horn body beside Hippocampus
            new THREE.Vector3(side * 0.50, -0.43, 0.06),  // Temporal horn anterior tip
          ],
          (u) => {
            if (u < 0.12) return 0.032 + (u / 0.12) * 0.044; // plump frontal horn tip
            if (u < 0.48) return 0.072; // body
            if (u < 0.62) return 0.082; // trigone expansion
            return THREE.MathUtils.lerp(0.064, 0.026, (u - 0.62) / 0.38); // tapering temporal horn
          },
          56,
          16
        )
      );

      // Posterior Occipital Horn spur projecting into occipital lobe
      ventGeos.push(
        buildTaperedTube(
          [
            new THREE.Vector3(side * 0.26, 0.16, -0.48),
            new THREE.Vector3(side * 0.30, 0.11, -0.70),
            new THREE.Vector3(side * 0.33, 0.07, -0.90),
          ],
          (u) => THREE.MathUtils.lerp(0.064, 0.018, u),
          18,
          12
        )
      );

      // Interventricular Foramen of Monro connecting Lateral Ventricle to 3rd Ventricle
      ventGeos.push(
        buildTaperedTube(
          [
            new THREE.Vector3(side * 0.11, 0.20, 0.20),
            new THREE.Vector3(side * 0.05, 0.13, 0.15),
            new THREE.Vector3(0.0, 0.08, 0.11),
          ],
          () => 0.027,
          12,
          10
        )
      );
    }

    // 3rd Ventricle: narrow midline cavity splitting over & under Interthalamic Adhesion (0, 0.02, -0.10)
    const thirdUpper = buildTaperedTube(
      [
        new THREE.Vector3(0, -0.02, 0.16),
        new THREE.Vector3(0, 0.10, 0.04),
        new THREE.Vector3(0, 0.11, -0.11),
        new THREE.Vector3(0, -0.08, -0.24),
      ],
      (u) => 0.044 + 0.014 * Math.sin(u * Math.PI),
      24,
      12
    );
    thirdUpper.scale(0.62, 1.0, 1.0);
    ventGeos.push(thirdUpper);

    const thirdLower = buildTaperedTube(
      [
        new THREE.Vector3(0, -0.20, 0.15), // Optic / infundibular recess
        new THREE.Vector3(0, -0.10, 0.02),
        new THREE.Vector3(0, -0.09, -0.12),
        new THREE.Vector3(0, -0.12, -0.24),
      ],
      (u) => THREE.MathUtils.lerp(0.028, 0.046, Math.sin(u * Math.PI)),
      22,
      12
    );
    thirdLower.scale(0.62, 1.0, 1.0);
    ventGeos.push(thirdLower);

    // Cerebral Aqueduct of Sylvius descending through dorsal midbrain
    ventGeos.push(
      buildTaperedTube(
        [
          new THREE.Vector3(0, -0.12, -0.24),
          new THREE.Vector3(0, -0.34, -0.36),
          new THREE.Vector3(0, -0.60, -0.49),
          new THREE.Vector3(0, -0.88, -0.61),
        ],
        (u) => 0.023 + 0.005 * Math.cos(u * Math.PI),
        24,
        12
      )
    );

    // 4th Ventricle: rhomboid diamond/tent cavity between dorsal pons/medulla & cerebellum
    const fourthGeo = new THREE.OctahedronGeometry(1, 2);
    const fPos = fourthGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < fPos.count; i++) {
      const fx = fPos.getX(i);
      const fy = fPos.getY(i);
      const fz = fPos.getZ(i);
      // Tent-like dorsal fastigium peak (-Z) & flatter pontine floor (+Z)
      const zShape = fz < 0 ? fz * 0.13 : fz * 0.065;
      fPos.setXYZ(i, fx * 0.145, -1.13 + fy * 0.21, -0.67 + zShape - fy * 0.05);
    }
    fourthGeo.computeVertexNormals();
    ventGeos.push(fourthGeo);

    // Lateral Recesses of 4th Ventricle (Foramina of Luschka) + Inferior Median Exit (Foramen of Magendie)
    for (const side of [-1, 1] as const) {
      ventGeos.push(
        buildTaperedTube(
          [
            new THREE.Vector3(side * 0.09, -1.15, -0.67),
            new THREE.Vector3(side * 0.21, -1.19, -0.63),
            new THREE.Vector3(side * 0.27, -1.20, -0.54),
          ],
          (u) => THREE.MathUtils.lerp(0.032, 0.020, u),
          12,
          10
        )
      );
    }
    ventGeos.push(
      buildTaperedTube(
        [
          new THREE.Vector3(0, -1.28, -0.70),
          new THREE.Vector3(0, -1.42, -0.78),
        ],
        (u) => THREE.MathUtils.lerp(0.030, 0.022, u),
        10,
        10
      )
    );

    this.ventricleMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 1.0 },
        uSpotlight: { value: 0.0 },
        uClipPlane: { value: new THREE.Vector4(0, -1, 0, 0) },
        uClipEnabled: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec3 vWorldPos;
        varying vec3 vLocalPos;
        void main() {
          vLocalPos = position;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vec4 mvPos = viewMatrix * worldPos;
          vViewPos = -mvPos.xyz;
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform float uSpotlight;
        uniform vec4 uClipPlane;
        uniform float uClipEnabled;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec3 vWorldPos;
        varying vec3 vLocalPos;
        void main() {
          if (uClipEnabled > 0.5 && dot(vWorldPos, uClipPlane.xyz) + uClipPlane.w < -0.055) discard;
          vec3 N = vNormal / max(length(vNormal), 1e-5);
          vec3 V = vViewPos / max(length(vViewPos), 1e-5);
          float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
          float fresnel = pow(max(1.0 - ndotv, 1e-4), 1.85);
          float pulse = 0.5 + 0.5 * sin(uTime * 7.0 - vLocalPos.y * 2.4);
          vec3 coreCol = vec3(0.05, 0.56, 0.76);
          vec3 rimCol = vec3(0.55, 0.96, 1.0);
          vec3 col = mix(coreCol, rimCol, clamp(fresnel * 0.85 + pulse * 0.12, 0.0, 1.0));
          float baseAlpha = mix(0.22, 0.38, uSpotlight);
          float alpha = uOpacity * (baseAlpha * 0.45 + fresnel * (baseAlpha * 1.45));
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(col * (0.85 + 0.30 * uSpotlight), clamp(alpha, 0.0, 0.84));
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    this.ventriclesMesh = new THREE.Mesh(mergeClean(ventGeos), this.ventricleMat);
    this.ventriclesMesh.name = 'VentricularSystem';
    this.ventriclesMesh.userData.regionId = 'ventricles';
    this.ventriclesMesh.renderOrder = 11.15;
    this.root.add(this.ventriclesMesh);

    /* =====================================================================
       2. CHOROID PLEXUS (Vascular CSF Secretion Frills inside Ventricles)
       ===================================================================== */
    const choroidGeos: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1] as const) {
      choroidGeos.push(
        buildTaperedTube(
          [
            new THREE.Vector3(side * 0.47, -0.35, -0.20),
            new THREE.Vector3(side * 0.40, -0.12, -0.48),
            new THREE.Vector3(side * 0.24, 0.14, -0.46),
            new THREE.Vector3(side * 0.15, 0.20, -0.14),
            new THREE.Vector3(side * 0.09, 0.18, 0.18),
          ],
          (u) => 0.016 * (1.0 + 0.32 * Math.sin(u * 44.0)),
          48,
          8
        )
      );
    }
    // 3rd & 4th ventricle roof choroid tufts
    choroidGeos.push(
      buildTaperedTube(
        [
          new THREE.Vector3(0, 0.11, 0.10),
          new THREE.Vector3(0, 0.12, -0.06),
          new THREE.Vector3(0, 0.09, -0.20),
        ],
        (u) => 0.013 * (1.0 + 0.3 * Math.sin(u * 26.0)),
        18,
        7
      ),
      buildTaperedTube(
        [
          new THREE.Vector3(-0.14, -1.21, -0.71),
          new THREE.Vector3(0.0, -1.22, -0.73),
          new THREE.Vector3(0.14, -1.21, -0.71),
        ],
        (u) => 0.014 * (1.0 + 0.3 * Math.sin(u * 22.0)),
        16,
        7
      )
    );

    this.choroidMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 1.0 },
        uSpotlight: { value: 0.0 },
        uClipPlane: { value: new THREE.Vector4(0, -1, 0, 0) },
        uClipEnabled: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform float uSpotlight;
        uniform vec4 uClipPlane;
        uniform float uClipEnabled;
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          if (uClipEnabled > 0.5 && dot(vWorldPos, uClipPlane.xyz) + uClipPlane.w < -0.055) discard;
          vec3 N = vNormal / max(length(vNormal), 1e-5);
          float lit = 0.55 + 0.45 * max(dot(N, normalize(vec3(0.4, 0.8, 0.5))), 0.0);
          float systole = pow(max(0.5 + 0.5 * sin(uTime * 7.03), 1e-4), 2.0);
          vec3 col = mix(vec3(0.94, 0.32, 0.48), vec3(1.0, 0.76, 0.82), systole * 0.55) * lit;
          float alpha = uOpacity * mix(0.62, 0.90, uSpotlight);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
    });
    const choroidMesh = new THREE.Mesh(mergeClean(choroidGeos), this.choroidMat);
    choroidMesh.renderOrder = 11.25;
    this.root.add(choroidMesh);

    /* =====================================================================
       3. SUPERIOR SAGITTAL SINUS & ARACHNOID GRANULATIONS (Venous Drainage)
       ===================================================================== */
    const sinusPts: THREE.Vector3[] = [];
    const sinusAngles = [0.16, 0.45, 0.78, 1.15, 1.55, 1.95, 2.35, 2.72, 3.04];
    for (const ang of sinusAngles) {
      const ny = Math.sin(ang);
      const nz = Math.cos(ang);
      const p = evalSubarachnoidEnvelope(1, 0.0, ny, nz, 0.068);
      p.x = 0;
      sinusPts.push(p);
    }

    const sinusGeo = buildTaperedTube(
      sinusPts,
      (u) => THREE.MathUtils.lerp(0.024, 0.056, u),
      56,
      12
    );

    this.sinusMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 1.0 },
        uSpotlight: { value: 0.0 },
        uClipPlane: { value: new THREE.Vector4(0, -1, 0, 0) },
        uClipEnabled: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec3 vWorldPos;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vec4 mvPos = viewMatrix * worldPos;
          vViewPos = -mvPos.xyz;
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        uniform float uSpotlight;
        uniform vec4 uClipPlane;
        uniform float uClipEnabled;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec3 vWorldPos;
        void main() {
          if (uClipEnabled > 0.5 && dot(vWorldPos, uClipPlane.xyz) + uClipPlane.w < -0.055) discard;
          vec3 N = vNormal / max(length(vNormal), 1e-5);
          vec3 V = vViewPos / max(length(vViewPos), 1e-5);
          float fresnel = pow(max(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 1e-4), 1.6);
          vec3 col = mix(vec3(0.16, 0.34, 0.76), vec3(0.48, 0.78, 1.0), fresnel);
          float alpha = uOpacity * mix(0.24, 0.48, uSpotlight) * (0.45 + 0.85 * fresnel);
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.78));
        }
      `,
      transparent: true,
      depthWrite: false,
    });
    const sinusMesh = new THREE.Mesh(sinusGeo, this.sinusMat);
    sinusMesh.renderOrder = 18.2;
    this.root.add(sinusMesh);

    // Arachnoid Granulations (Pacchionian villi) protruding into Superior Sagittal Sinus
    const sinusCurve = new THREE.CatmullRomCurve3(sinusPts);
    const granGeos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 14; i++) {
      const u = 0.16 + (i / 13) * 0.62;
      const c = sinusCurve.getPointAt(u);
      const side = i % 2 === 0 ? -1 : 1;
      for (let b = 0; b < 3; b++) {
        const bud = new THREE.IcosahedronGeometry(0.024 - b * 0.004, 1);
        bud.translate(
          c.x + side * (0.036 + b * 0.012),
          c.y - 0.016 + (b % 2) * 0.014,
          c.z + (b - 1) * 0.018
        );
        granGeos.push(bud);
      }
    }
    this.granMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 1.0 },
        uSpotlight: { value: 0.0 },
        uClipPlane: { value: new THREE.Vector4(0, -1, 0, 0) },
        uClipEnabled: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        varying float vPhase;
        void main() {
          vPhase = position.z * 3.2;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform float uSpotlight;
        uniform vec4 uClipPlane;
        uniform float uClipEnabled;
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        varying float vPhase;
        void main() {
          if (uClipEnabled > 0.5 && dot(vWorldPos, uClipPlane.xyz) + uClipPlane.w < -0.055) discard;
          vec3 N = vNormal / max(length(vNormal), 1e-5);
          float lit = 0.5 + 0.5 * max(dot(N, normalize(vec3(0.3, 0.9, 0.4))), 0.0);
          float absorb = 0.5 + 0.5 * sin(uTime * 3.4 - vPhase);
          vec3 col = mix(vec3(0.45, 0.88, 0.98), vec3(0.92, 0.99, 1.0), absorb * 0.6) * lit;
          float alpha = uOpacity * mix(0.48, 0.86, uSpotlight);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
    });
    const granMesh = new THREE.Mesh(mergeClean(granGeos), this.granMat);
    granMesh.renderOrder = 18.4;
    this.root.add(granMesh);

    /* =====================================================================
       4. ANATOMICAL CSF FLOW STREAMLINES & PULSATILE FLUID DROPLETS
       ===================================================================== */
    const internalPaths: FlowPath[] = [];
    const leftExtPaths: FlowPath[] = [];
    const rightExtPaths: FlowPath[] = [];

    const addPath = (
      bucket: FlowPath[],
      pts: THREE.Vector3[],
      stage: number,
      speed: number,
      pulsatility = 0.016,
      spread = 0.016,
      venousFade = false
    ) => {
      bucket.push({
        curve: new THREE.CatmullRomCurve3(pts),
        stage,
        speed,
        pulsatility,
        spread,
        venousFade,
      });
    };

    // Stage 0 & 1: Lateral Ventricles (Temporal & Frontal horns) → Foramen of Monro → 3rd Ventricle
    for (const side of [-1, 1] as const) {
      addPath(
        internalPaths,
        [
          new THREE.Vector3(side * 0.49, -0.41, 0.02),
          new THREE.Vector3(side * 0.50, -0.34, -0.24),
          new THREE.Vector3(side * 0.41, -0.12, -0.51),
          new THREE.Vector3(side * 0.26, 0.16, -0.48),
          new THREE.Vector3(side * 0.16, 0.22, -0.14),
          new THREE.Vector3(side * 0.10, 0.20, 0.20),
          new THREE.Vector3(0.0, 0.09, 0.11),
        ],
        0,
        0.13,
        0.014,
        0.020
      );

      addPath(
        internalPaths,
        [
          new THREE.Vector3(side * 0.19, 0.13, 0.58),
          new THREE.Vector3(side * 0.13, 0.19, 0.36),
          new THREE.Vector3(side * 0.10, 0.20, 0.20),
          new THREE.Vector3(0.0, 0.08, 0.11),
        ],
        0,
        0.16,
        0.015,
        0.018
      );
    }

    // Stage 1: Upper & lower 3rd Ventricle routes wrapping around Interthalamic Adhesion
    addPath(
      internalPaths,
      [
        new THREE.Vector3(0.0, 0.08, 0.11),
        new THREE.Vector3(0.0, 0.11, -0.02),
        new THREE.Vector3(0.0, 0.10, -0.14),
        new THREE.Vector3(0.0, -0.11, -0.24),
      ],
      1,
      0.19,
      0.018,
      0.012
    );
    addPath(
      internalPaths,
      [
        new THREE.Vector3(0.0, 0.07, 0.11),
        new THREE.Vector3(0.0, -0.10, 0.04),
        new THREE.Vector3(0.0, -0.10, -0.12),
        new THREE.Vector3(0.0, -0.12, -0.24),
      ],
      1,
      0.18,
      0.018,
      0.012
    );

    // Stage 2: Cerebral Aqueduct of Sylvius (high-velocity systolic jet!)
    addPath(
      internalPaths,
      [
        new THREE.Vector3(0.0, -0.12, -0.24),
        new THREE.Vector3(0.0, -0.36, -0.37),
        new THREE.Vector3(0.0, -0.62, -0.50),
        new THREE.Vector3(0.0, -0.90, -0.62),
      ],
      2,
      0.30,
      0.028,
      0.008
    );

    // Stage 3: 4th Ventricle → Median Aperture (Magendie → Cisterna Magna) & Lateral Apertures (Luschka)
    addPath(
      internalPaths,
      [
        new THREE.Vector3(0.0, -0.90, -0.62),
        new THREE.Vector3(0.0, -1.14, -0.68),
        new THREE.Vector3(0.0, -1.36, -0.75),
        new THREE.Vector3(0.0, -1.54, -0.84),
      ],
      3,
      0.21,
      0.022,
      0.020
    );
    for (const side of [-1, 1] as const) {
      addPath(
        internalPaths,
        [
          new THREE.Vector3(0.0, -0.92, -0.62),
          new THREE.Vector3(side * 0.10, -1.14, -0.67),
          new THREE.Vector3(side * 0.25, -1.20, -0.58),
          new THREE.Vector3(side * 0.28, -1.18, -0.26),
          new THREE.Vector3(side * 0.18, -1.06, 0.04),
        ],
        3,
        0.18,
        0.020,
        0.016
      );
    }

    // Stage 4a: Spinal Subarachnoid Descent & Ventral Ascent Loop + Basal Cisterns
    addPath(
      internalPaths,
      [
        new THREE.Vector3(0.0, -1.54, -0.84),  // Cisterna Magna
        new THREE.Vector3(0.0, -1.86, -0.78),  // Posterior foramen magnum
        new THREE.Vector3(0.0, -2.10, -0.64),  // Upper cervical spinal subarachnoid space
        new THREE.Vector3(0.0, -2.08, -0.34),  // Ventral spinal canal turn
        new THREE.Vector3(0.0, -1.68, -0.22),  // Premedullary cistern
        new THREE.Vector3(0.0, -1.14, 0.06),   // Pontine cistern
        new THREE.Vector3(0.0, -0.62, 0.14),   // Interpeduncular cistern
        new THREE.Vector3(0.0, -0.36, 0.56),   // Chiasmatic cistern
      ],
      4,
      0.13,
      0.022,
      0.022
    );

    // Stage 4b: Paired Cortical Subarachnoid Convexity Streams rising to Arachnoid Granulations
    for (const side of [-1, 1] as const) {
      const targetBucket = side === -1 ? leftExtPaths : rightExtPaths;

      // Route 1: Chiasmatic Cistern → Anterior Frontal Convexity → Frontal Arachnoid Granulations
      addPath(
        targetBucket,
        [
          new THREE.Vector3(side * 0.16, -0.36, 0.58),
          evalSubarachnoidEnvelope(side, 0.34, -0.24, 0.91, 0.048),
          evalSubarachnoidEnvelope(side, 0.44, 0.16, 0.88, 0.052),
          evalSubarachnoidEnvelope(side, 0.36, 0.62, 0.70, 0.054),
          evalSubarachnoidEnvelope(side, 0.16, 0.88, 0.44, 0.058),
          new THREE.Vector3(side * 0.04, 1.33, 0.82),
        ],
        4,
        0.11,
        0.014,
        0.024
      );

      // Route 2: Basal/Sylvian Cistern → Lateral Frontoparietal Convexity → Central Arachnoid Granulations
      addPath(
        targetBucket,
        [
          new THREE.Vector3(side * 0.22, -0.58, 0.22),
          evalSubarachnoidEnvelope(side, 0.74, -0.34, 0.58, 0.048),
          evalSubarachnoidEnvelope(side, 0.94, -0.02, 0.34, 0.054),
          evalSubarachnoidEnvelope(side, 0.86, 0.46, 0.20, 0.056),
          evalSubarachnoidEnvelope(side, 0.52, 0.84, 0.08, 0.058),
          new THREE.Vector3(side * 0.04, 1.41, 0.06),
        ],
        4,
        0.105,
        0.014,
        0.026
      );

      // Route 3: Cisterna Magna & Ambient Cistern → Parieto-Occipital Convexity → Posterior Granulations
      addPath(
        targetBucket,
        [
          new THREE.Vector3(side * 0.14, -1.46, -0.84),
          new THREE.Vector3(side * 0.56, -1.24, -1.52), // Cerebellar subarachnoid sweep
          evalSubarachnoidEnvelope(side, 0.64, -0.10, -0.76, 0.052),
          evalSubarachnoidEnvelope(side, 0.76, 0.42, -0.48, 0.056),
          evalSubarachnoidEnvelope(side, 0.44, 0.84, -0.34, 0.058),
          new THREE.Vector3(side * 0.04, 1.29, -0.68),
        ],
        4,
        0.10,
        0.014,
        0.026
      );
    }

    // Stage 5: Superior Sagittal Sinus Reabsorbed Venous Outflow (Frontal → Crown → Confluence of Sinuses)
    addPath(internalPaths, sinusPts, 5, 0.15, 0.010, 0.016, true);

    // Build directional animated streamline ribbons (3 merged meshes total)
    const intRibbonMesh = this.buildStreamRibbonMesh(internalPaths, 0.0105, 12.4);
    const leftRibbonMesh = this.buildStreamRibbonMesh(leftExtPaths, 0.0115, 18.5);
    const rightRibbonMesh = this.buildStreamRibbonMesh(rightExtPaths, 0.0115, 18.5);

    this.root.add(intRibbonMesh, leftRibbonMesh);
    this.rightSubarachnoidGroup.add(rightRibbonMesh);

    // Build pulsatile bioluminescent fluid droplet particle sets (3 Points draw calls total)
    const intParticles = this.buildParticleGroup(internalPaths, 54, 12.6);
    const leftParticles = this.buildParticleGroup(leftExtPaths, 58, 18.7);
    const rightParticles = this.buildParticleGroup(rightExtPaths, 58, 18.7);

    this.root.add(intParticles.points, leftParticles.points);
    this.rightSubarachnoidGroup.add(rightParticles.points);
    this.root.add(this.rightSubarachnoidGroup);
  }

  private makeRibbonMaterial(): THREE.ShaderMaterial {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 1.0 },
        uSpotlight: { value: 0.0 },
        uActiveStage: { value: -1.0 },
        uClipPlane: { value: new THREE.Vector4(0, -1, 0, 0) },
        uClipEnabled: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        attribute float aFlowU;
        attribute float aStage;
        varying float vFlowU;
        varying float vStage;
        varying vec3 vWorldPos;
        void main() {
          vFlowU = aFlowU;
          vStage = aStage;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform float uSpotlight;
        uniform float uActiveStage;
        uniform vec4 uClipPlane;
        uniform float uClipEnabled;
        varying float vFlowU;
        varying float vStage;
        varying vec3 vWorldPos;
        void main() {
          if (uClipEnabled > 0.5 && dot(vWorldPos, uClipPlane.xyz) + uClipPlane.w < -0.055) discard;
          float bolus = pow(max(0.5 + 0.5 * sin(vFlowU * 18.85 - uTime * 3.8), 1e-4), 3.0);
          float stageMatch = uActiveStage < -0.5 ? 1.0 : (abs(vStage - uActiveStage) < 0.4 ? 1.45 : 0.32);
          vec3 aqua = mix(vec3(0.08, 0.72, 0.90), vec3(0.72, 0.98, 1.0), bolus);
          vec3 venous = mix(vec3(0.24, 0.52, 0.96), vec3(0.62, 0.85, 1.0), bolus);
          vec3 col = vStage > 4.5 ? mix(aqua, venous, clamp(vFlowU * 1.2, 0.0, 1.0)) : aqua;
          float endFade = smoothstep(0.0, 0.08, vFlowU) * smoothstep(1.0, 0.92, vFlowU);
          float baseAlpha = mix(0.16, 0.36, uSpotlight);
          float alpha = uOpacity * endFade * stageMatch * (baseAlpha + bolus * mix(0.24, 0.46, uSpotlight));
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(col * alpha, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ribbonMats.push(mat);
    return mat;
  }

  private buildStreamRibbonMesh(paths: FlowPath[], radius: number, renderOrder: number): THREE.Mesh {
    const geos = paths.map((p) => {
      const pts = p.curve.getPoints(36);
      return buildTaperedTube(pts, () => radius, 36, 7, p.stage);
    });
    const mesh = new THREE.Mesh(mergeClean(geos, ['aFlowU', 'aStage']), this.makeRibbonMaterial());
    mesh.renderOrder = renderOrder;
    return mesh;
  }

  private buildParticleGroup(paths: FlowPath[], perPath: number, renderOrder: number): ParticleGroup {
    const total = paths.length * perPath;
    const pos = new Float32Array(total * 3);
    const alpha = new Float32Array(total);
    const color = new Float32Array(total * 3);
    const stageAttr = new Float32Array(total);
    const seeds = new Float32Array(total * 4);

    let s = 48271 + renderOrder * 977;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };

    const cFresh = new THREE.Color('#67e8f9');
    const cDeep = new THREE.Color('#22d3ee');
    const cTmp = new THREE.Color();

    let idx = 0;
    for (let pIdx = 0; pIdx < paths.length; pIdx++) {
      const fp = paths[pIdx];
      for (let k = 0; k < perPath; k++) {
        const u0 = (k + rand() * 0.85) / perPath;
        const ang = rand() * Math.PI * 2;
        const rad = rand() * fp.spread;
        seeds[idx * 4] = pIdx;
        seeds[idx * 4 + 1] = u0;
        seeds[idx * 4 + 2] = Math.cos(ang) * rad;
        seeds[idx * 4 + 3] = Math.sin(ang) * rad;
        stageAttr[idx] = fp.stage;

        cTmp.copy(cDeep).lerp(cFresh, 0.35 + 0.65 * rand());
        color[idx * 3] = cTmp.r;
        color[idx * 3 + 1] = cTmp.g;
        color[idx * 3 + 2] = cTmp.b;
        alpha[idx] = 0.7;
        idx++;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
    geo.setAttribute('aStage', new THREE.BufferAttribute(stageAttr, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uPixelRatio: { value: 1 },
        uOpacity: { value: 1.0 },
        uSpotlight: { value: 0.0 },
        uActiveStage: { value: -1.0 },
        uClipPlane: { value: new THREE.Vector4(0, -1, 0, 0) },
        uClipEnabled: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        attribute vec3 aColor;
        attribute float aStage;
        uniform float uPixelRatio;
        uniform float uOpacity;
        uniform float uSpotlight;
        uniform float uActiveStage;
        varying float vAlpha;
        varying vec3 vColor;
        varying vec3 vWorldPos;
        void main() {
          float stageGain = uActiveStage < -0.5 ? 1.0 : (abs(aStage - uActiveStage) < 0.4 ? 1.45 : 0.25);
          vAlpha = aAlpha * uOpacity * stageGain * mix(0.76, 1.15, uSpotlight);
          vColor = aColor;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vec4 mv = viewMatrix * worldPos;
          float baseSize = mix(17.5, 22.5, uSpotlight);
          gl_PointSize = clamp(baseSize * uPixelRatio * (5.5 / max(-mv.z, 0.6)), 2.0, 32.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec4 uClipPlane;
        uniform float uClipEnabled;
        varying float vAlpha;
        varying vec3 vColor;
        varying vec3 vWorldPos;
        void main() {
          if (uClipEnabled > 0.5 && dot(vWorldPos, uClipPlane.xyz) + uClipPlane.w < -0.055) discard;
          float d = length(gl_PointCoord - 0.5);
          float core = smoothstep(0.48, 0.04, d);
          float hot = smoothstep(0.20, 0.0, d);
          float a = core * vAlpha;
          if (a < 0.004) discard;
          vec3 col = mix(vColor, vec3(0.94, 0.99, 1.0), hot * 0.58);
          gl_FragColor = vec4(col * a, clamp(a, 0.0, 0.95));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geo, mat);
    points.renderOrder = renderOrder;
    points.frustumCulled = false;

    const group: ParticleGroup = { points, mat, paths, pos, alpha, color, stageAttr, seeds };
    this.particleGroups.push(group);
    return group;
  }

  public setEnabled(on: boolean): void {
    this.enabled = on;
    this.opacityGoal = on ? 1.0 : 0.0;
    if (on) this.root.visible = true;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setSpotlight(on: boolean, activeStage = -1): void {
    this.spotlightGoal = on ? 1.0 : 0.0;
    this.activeStage = on ? activeStage : -1;
  }

  public setSplitOffset(offset: number, rotY: number): void {
    this.rightSubarachnoidGroup.position.x = offset;
    this.rightSubarachnoidGroup.rotation.y = rotY;
  }

  public setClipping(enabled: boolean, plane: THREE.Plane): void {
    const flag = enabled ? 1.0 : 0.0;
    for (const mat of [this.ventricleMat, this.choroidMat, this.sinusMat, this.granMat, ...this.ribbonMats]) {
      mat.uniforms.uClipEnabled.value = flag;
      mat.uniforms.uClipPlane.value.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    }
    for (const pg of this.particleGroups) {
      pg.mat.uniforms.uClipEnabled.value = flag;
      pg.mat.uniforms.uClipPlane.value.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    }
  }

  private flowTime = 0;

  public update(
    dt: number,
    _elapsed: number,
    speedMultiplier: number,
    playing: boolean,
    pixelRatio: number,
    reducedMotion: boolean
  ): void {
    this.opacityCur += (this.opacityGoal - this.opacityCur) * 0.12;
    this.spotlightCur += (this.spotlightGoal - this.spotlightCur) * 0.10;

    if (this.opacityCur < 0.005 && !this.enabled) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;

    const motionScale = reducedMotion ? 0.25 : 1.0;
    if (playing) {
      this.flowTime += dt * speedMultiplier * motionScale;
    }

    const t = this.flowTime;
    for (const mat of [this.ventricleMat, this.choroidMat, this.sinusMat, this.granMat]) {
      mat.uniforms.uTime.value = t;
      mat.uniforms.uOpacity.value = this.opacityCur;
      mat.uniforms.uSpotlight.value = this.spotlightCur;
    }
    for (const rMat of this.ribbonMats) {
      rMat.uniforms.uTime.value = t;
      rMat.uniforms.uOpacity.value = this.opacityCur;
      rMat.uniforms.uSpotlight.value = this.spotlightCur;
      rMat.uniforms.uActiveStage.value = this.activeStage;
    }

    // Dual-oscillator physiological CSF hydrodynamics:
    // ~1.12 Hz cardiac arterial systolic wave + ~0.24 Hz respiratory venous wave
    const cardiacOmega = Math.PI * 2 * 1.12;
    const respWave = Math.sin(t * Math.PI * 2 * 0.24);

    for (const pg of this.particleGroups) {
      pg.mat.uniforms.uPixelRatio.value = pixelRatio;
      pg.mat.uniforms.uOpacity.value = this.opacityCur;
      pg.mat.uniforms.uSpotlight.value = this.spotlightCur;
      pg.mat.uniforms.uActiveStage.value = this.activeStage;

      const count = pg.alpha.length;
      for (let i = 0; i < count; i++) {
        const pIdx = pg.seeds[i * 4];
        const u0 = pg.seeds[i * 4 + 1];
        const ox = pg.seeds[i * 4 + 2];
        const oy = pg.seeds[i * 4 + 3];
        const fp = pg.paths[pIdx];

        const pulsatileShift =
          (fp.pulsatility * Math.sin(t * cardiacOmega - u0 * 5.0) + fp.pulsatility * 0.45 * respWave) * motionScale;
        let u = (u0 + t * fp.speed + pulsatileShift) % 1.0;
        if (u < 0) u += 1.0;

        fp.curve.getPointAt(u, this.tmpPt);
        fp.curve.getTangentAt(u, this.tmpTan);

        // Apply perpendicular lumen jitter so droplets fill the ventricular / subarachnoid lumen naturally
        pg.pos[i * 3] = this.tmpPt.x + ox * (1.0 - Math.abs(this.tmpTan.x) * 0.5);
        pg.pos[i * 3 + 1] = this.tmpPt.y + oy * (1.0 - Math.abs(this.tmpTan.y) * 0.5);
        pg.pos[i * 3 + 2] = this.tmpPt.z + (ox - oy) * 0.5 * (1.0 - Math.abs(this.tmpTan.z) * 0.5);

        const systoleGlow = 0.78 + 0.22 * Math.sin(t * cardiacOmega - u * 4.0);
        pg.alpha[i] = Math.sin(u * Math.PI) * systoleGlow;

        if (fp.venousFade) {
          // Smoothly transition reabsorbed CSF from bright aqua (#67e8f9) to dural venous blue (#60a5fa)
          pg.color[i * 3] = THREE.MathUtils.lerp(0.40, 0.36, u);
          pg.color[i * 3 + 1] = THREE.MathUtils.lerp(0.91, 0.62, u);
          pg.color[i * 3 + 2] = THREE.MathUtils.lerp(0.98, 0.98, u);
        }
      }
      (pg.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (pg.points.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
      if (pg.paths.some((p) => p.venousFade)) {
        (pg.points.geometry.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
      }
    }
  }

  public dispose(): void {
    this.root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      m.geometry?.dispose();
      if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
      else m.material?.dispose();
    });
  }
}
