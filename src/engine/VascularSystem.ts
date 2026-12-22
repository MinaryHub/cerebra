import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3Tuple } from '../data/neuroscience';

export interface VascularStageInfo {
  index: number;
  titleKo: string;
  subtitleEn: string;
  badge: string;
  detailKo: string;
  cameraPos: Vec3Tuple;
  cameraTarget: Vec3Tuple;
}

/**
 * 6 Physiological & Anatomical Stages of Human Cerebrovascular Circulation:
 * 0: Internal Carotid & Vertebrobasilar Inflow
 * 1: Circle of Willis Collateral Ring
 * 2: Major Cerebral Arteries (ACA · MCA · PCA) & Lenticulostriate Perforators
 * 3: Posterior Fossa & Cerebellar Arteries (SCA · AICA · PICA)
 * 4: Pial Arterioles, Cortical Capillary Bed & BBB Neurovascular Coupling (BOLD)
 * 5: Superficial/Deep Cerebral Veins (Trolard · Labbé · Galen) & Dural Venous Sinuses → Jugular Outflow
 */
export const VASCULAR_STAGES: VascularStageInfo[] = [
  {
    index: 0,
    titleKo: '① 내경동맥(ICA) · 척추·기저동맥 유입',
    subtitleEn: 'Internal Carotid & Vertebrobasilar Arterial Inflow',
    badge: '~750 mL/분 유입',
    detailKo:
      '심박출량의 약 15%(분당 ~750 mL, 하루 ~1,000 L)가 앞쪽의 좌·우 내경동맥(ICA, 전방순환 80%)과 뒤쪽의 좌·우 척추동맥→기저동맥(VA–BA, 후방순환 20%) 두 계통을 통해 두개강 내부로 박동하며 유입됩니다.',
    cameraPos: [3.25, -0.85, 2.75],
    cameraTarget: [0.0, -1.05, 0.05],
  },
  {
    index: 1,
    titleKo: '② 윌리스 동맥륜 (뇌저 측부순환 고리)',
    subtitleEn: 'Circle of Willis Anastomotic Arterial Polygon',
    badge: '측부순환 안전망',
    detailKo:
      '뇌 바닥 시교차·뇌하수체 둘레에서 전교통동맥(AComA)·전대뇌동맥(A1)·내경동맥·후교통동맥(PComA)·후대뇌동맥(P1)이 칠각형 고리를 이룹니다. 한쪽 큰 동맥이 좁아져도 반대편·후방 혈류를 우회 공급하는 생명의 안전망입니다.',
    cameraPos: [2.85, -1.35, 2.55],
    cameraTarget: [0.0, -0.62, 0.22],
  },
  {
    index: 2,
    titleKo: '③ 3대 대뇌동맥 (ACA · MCA · PCA) & 심부 관통동맥',
    subtitleEn: 'ACA, MCA, PCA & Lenticulostriate Perforators',
    badge: '대뇌 피질 · 기저핵 관류',
    detailKo:
      '전대뇌동맥(ACA)은 뇌량 위를 감싸 내측 전두·두정엽에, 중대뇌동맥(MCA)은 실비우스 고랑을 통해 외측 대뇌피질 대부분과 기저핵(렌즈핵선조체 관통동맥)에, 후대뇌동맥(PCA)은 후두엽 시각피질(V1)과 해마·하측두엽에 산소혈을 공급합니다.',
    cameraPos: [3.75, 0.65, 2.65],
    cameraTarget: [0.0, 0.05, 0.05],
  },
  {
    index: 3,
    titleKo: '④ 소뇌 3대 동맥 (SCA · AICA · PICA) & 뇌간 관류',
    subtitleEn: 'Superior, Anterior Inferior & Posterior Inferior Cerebellar Arteries',
    badge: '후두개와 · 생명중추 공급',
    detailKo:
      '척추동맥에서 분지하는 후하소뇌동맥(PICA)과 기저동맥에서 갈라지는 전하소뇌동맥(AICA)·상소뇌동맥(SCA), 그리고 미세 교뇌 관통동맥들이 호흡·심박 중추인 뇌간과 소뇌 전체를 촘촘히 감싸 관류합니다.',
    cameraPos: [3.15, -1.05, -2.15],
    cameraTarget: [0.0, -1.12, -0.82],
  },
  {
    index: 4,
    titleKo: '⑤ 연막 세동맥 · 모세혈관망 · 혈액뇌장벽(BBB)',
    subtitleEn: 'Pial Arterioles, Cortical Capillaries & BOLD Coupling',
    badge: '총연장 ~640 km · 산소 20%',
    detailKo:
      '연막 동맥에서 수직으로 파고든 관통 세동맥이 피질 모세혈관망(총연장 약 640 km)으로 이어집니다. 치밀이음부 내피·주위세포·성상교세포 종족이 혈액뇌장벽(BBB)을 이루며, 활성 뉴런 부위로 즉시 혈류를 늘리는 신경혈관 결합(fMRI BOLD 신호의 원리)이 일어납니다.',
    cameraPos: [3.55, 1.35, 2.55],
    cameraTarget: [0.25, 0.35, 0.15],
  },
  {
    index: 5,
    titleKo: '⑥ 표재·심부 대뇌정맥(갈렌) · 경막 정맥동 → 내경정맥',
    subtitleEn: 'Cortical/Deep Veins (Trolard, Labbé, Galen) & Dural Sinuses → IJV',
    badge: '판막 없는 정맥동 배출',
    detailKo:
      '피질의 트롤라르·라베·교량정맥과 뇌 심부의 내대뇌정맥→갈렌 대뇌대정맥→직정맥동이 상·하시상정맥동과 함께 후두부 정맥동합류(Torcular)로 모인 뒤, 좌·우 횡정맥동과 S상정맥동을 거쳐 내경정맥(IJV)으로 빠져나갑니다.',
    cameraPos: [3.65, 0.75, -2.75],
    cameraTarget: [0.0, -0.15, -0.55],
  },
];

export interface VascularPinLabel {
  id: string;
  stageIndex: number;
  text: string;
  position: Vec3Tuple;
  ambientVisible: boolean;
  isVenous?: boolean;
}

export const VASCULAR_PIN_LABELS: VascularPinLabel[] = [
  {
    id: 'vasc-willis',
    stageIndex: 1,
    text: '내경동맥 · 윌리스 동맥륜',
    position: [0.24, -0.62, 0.44],
    ambientVisible: true,
  },
  {
    id: 'vasc-aca',
    stageIndex: 2,
    text: '전대뇌동맥 (ACA · 뇌량주위)',
    position: [0.07, 0.50, 0.44],
    ambientVisible: false,
  },
  {
    id: 'vasc-mca',
    stageIndex: 2,
    text: '중대뇌동맥 (MCA · 실비우스 분지)',
    position: [1.34, 0.16, 0.34],
    ambientVisible: true,
  },
  {
    id: 'vasc-striate',
    stageIndex: 2,
    text: '렌즈핵선조체 관통동맥 (기저핵)',
    position: [0.46, -0.22, 0.36],
    ambientVisible: false,
  },
  {
    id: 'vasc-vb-pca',
    stageIndex: 3,
    text: '척추·기저동맥 · 소뇌/후대뇌동맥',
    position: [0.0, -1.16, 0.04],
    ambientVisible: false,
  },
  {
    id: 'vasc-galen',
    stageIndex: 5,
    text: '갈렌 대뇌대정맥 · 직정맥동',
    position: [0.0, 0.06, -1.24],
    ambientVisible: false,
    isVenous: true,
  },
  {
    id: 'vasc-sinus-ijv',
    stageIndex: 5,
    text: '횡·S상정맥동 → 내경정맥 (정맥 배출)',
    position: [0.98, -0.62, -1.22],
    ambientVisible: true,
    isVenous: true,
  },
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

/** Builds a smoothly tapered vessel TubeGeometry with `aFlowU` (0..1) and `aStage` vertex attributes. */
function buildVesselTube(
  pts: THREE.Vector3[],
  rStart: number,
  rEnd: number,
  tubularSegs: number,
  radialSegs: number,
  stageTag: number
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, tubularSegs, 1.0, radialSegs, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const ring = radialSegs + 1;
  const center = new THREE.Vector3();
  const flowU = new Float32Array(pos.count);
  const stageArr = new Float32Array(pos.count);

  for (let i = 0; i <= tubularSegs; i++) {
    const u = i / tubularSegs;
    curve.getPointAt(u, center);
    const r = THREE.MathUtils.lerp(rStart, rEnd, u);
    for (let j = 0; j < ring; j++) {
      const idx = i * ring + j;
      pos.setXYZ(
        idx,
        center.x + (pos.getX(idx) - center.x) * r,
        center.y + (pos.getY(idx) - center.y) * r,
        center.z + (pos.getZ(idx) - center.z) * r
      );
      flowU[idx] = u;
      stageArr[idx] = stageTag;
    }
  }
  geo.setAttribute('aFlowU', new THREE.BufferAttribute(flowU, 1));
  geo.setAttribute('aStage', new THREE.BufferAttribute(stageArr, 1));
  geo.computeVertexNormals();
  return geo;
}

/** Snaps a unit-sphere direction (nx, ny, nz) onto the sculpted hemisphere mesh + outward pial lift. */
function snapHemisphereSurface(
  geo: THREE.BufferGeometry,
  nx: number,
  ny: number,
  nz: number,
  lift = 0.019
): THREE.Vector3 {
  const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
  const tx = nx * inv;
  const ty = ny * inv;
  const tz = nz * inv;
  const sc = geo.userData.sphereCoords as Float32Array | undefined;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nrm = geo.attributes.normal as THREE.BufferAttribute;

  if (!sc) {
    return new THREE.Vector3(tx * 1.38, ty * 1.34, tz * 2.1);
  }

  let bestI = 0;
  let bestDot = -2;
  const count = pos.count;
  for (let i = 0; i < count; i += 6) {
    const d = sc[i * 3] * tx + sc[i * 3 + 1] * ty + sc[i * 3 + 2] * tz;
    if (d > bestDot) {
      bestDot = d;
      bestI = i;
    }
  }
  const lo = Math.max(0, bestI - 8);
  const hi = Math.min(count - 1, bestI + 8);
  for (let i = lo; i <= hi; i++) {
    const d = sc[i * 3] * tx + sc[i * 3 + 1] * ty + sc[i * 3 + 2] * tz;
    if (d > bestDot) {
      bestDot = d;
      bestI = i;
    }
  }
  return new THREE.Vector3(
    pos.getX(bestI) + nrm.getX(bestI) * lift,
    pos.getY(bestI) + nrm.getY(bestI) * lift,
    pos.getZ(bestI) + nrm.getZ(bestI) * lift
  );
}

interface BloodPath {
  curve: THREE.CatmullRomCurve3;
  stage: number;
  speed: number;
  isVenous: boolean;
  spread: number;
}

interface BloodParticleGroup {
  points: THREE.Points;
  mat: THREE.ShaderMaterial;
  paths: BloodPath[];
  pos: Float32Array;
  alpha: Float32Array;
  color: Float32Array;
  stageAttr: Float32Array;
  seeds: Float32Array; // [pathIdx, u0, jitterX, jitterY]
}

export class VascularSystem {
  public readonly root = new THREE.Group();
  public readonly pickMeshes: THREE.Mesh[] = [];

  private readonly rightHemiVascularGroup = new THREE.Group();
  private readonly vesselMats: THREE.ShaderMaterial[] = [];
  private readonly particleGroups: BloodParticleGroup[] = [];

  private enabled = true;
  private opacityCur = 1.0;
  private opacityGoal = 1.0;
  private spotlightCur = 0.0;
  private spotlightGoal = 0.0;
  private activeStage = -1;
  private flowTime = 0;

  private readonly tmpPt = new THREE.Vector3();

  constructor(leftHemiGeo: THREE.BufferGeometry, rightHemiGeo: THREE.BufferGeometry, brainstemGeo: THREE.BufferGeometry) {
    this.root.name = 'CerebrovascularSystem';

    // Sample anterior surface Z of the sculpted brainstem so vertebral & basilar arteries hug the pons/medulla cleanly
    const stemPos = brainstemGeo.attributes.position as THREE.BufferAttribute;
    const stemFrontZ = (y: number, xc = 0): number => {
      let best = -Infinity;
      for (let i = 0; i < stemPos.count; i++) {
        if (Math.abs(stemPos.getY(i) - y) < 0.035 && Math.abs(stemPos.getX(i) - xc) < 0.04) {
          best = Math.max(best, stemPos.getZ(i));
        }
      }
      return Number.isFinite(best) ? best : -0.22;
    };

    const centralArtGeos: THREE.BufferGeometry[] = [];
    const leftArtGeos: THREE.BufferGeometry[] = [];
    const rightArtGeos: THREE.BufferGeometry[] = [];

    const centralVeinGeos: THREE.BufferGeometry[] = [];
    const leftVeinGeos: THREE.BufferGeometry[] = [];
    const rightVeinGeos: THREE.BufferGeometry[] = [];

    const centralBloodPaths: BloodPath[] = [];
    const leftBloodPaths: BloodPath[] = [];
    const rightBloodPaths: BloodPath[] = [];

    const addVessel = (
      geoBucket: THREE.BufferGeometry[],
      flowBucket: BloodPath[] | null,
      pts: THREE.Vector3[],
      rStart: number,
      rEnd: number,
      segs: number,
      radSegs: number,
      stage: number,
      isVenous: boolean,
      speed = 0.24
    ) => {
      geoBucket.push(buildVesselTube(pts, rStart, rEnd, segs, radSegs, stage));
      if (flowBucket) {
        flowBucket.push({
          curve: new THREE.CatmullRomCurve3(pts),
          stage,
          speed,
          isVenous,
          spread: Math.max(0.004, rStart * 0.45),
        });
      }
    };

    const addDrapedVessel = (
      hemiGeo: THREE.BufferGeometry,
      side: -1 | 1,
      geoBucket: THREE.BufferGeometry[],
      flowBucket: BloodPath[] | null,
      waypoints: [number, number, number][],
      rStart: number,
      rEnd: number,
      stage: number,
      isVenous: boolean,
      speed = 0.22,
      lift = 0.019
    ) => {
      const densePts: THREE.Vector3[] = [];
      const steps = 5;
      for (let i = 0; i < waypoints.length - 1; i++) {
        const a = waypoints[i];
        const b = waypoints[i + 1];
        const endK = i === waypoints.length - 2 ? steps : steps - 1;
        for (let k = 0; k <= endK; k++) {
          const t = k / steps;
          const lat = a[0] + (b[0] - a[0]) * t;
          const ny = a[1] + (b[1] - a[1]) * t;
          const nz = a[2] + (b[2] - a[2]) * t;
          densePts.push(snapHemisphereSurface(hemiGeo, lat * side, ny, nz, lift));
        }
      }
      addVessel(geoBucket, flowBucket, densePts, rStart, rEnd, Math.max(20, densePts.length), 6, stage, isVenous, speed);
    };

    /* =====================================================================
       1. ARTERIAL SYSTEM: ICA, VERTEBROBASILAR, CIRCLE OF WILLIS, CEREBELLAR
       ===================================================================== */
    // Basilar Artery along ventral pontine basilar sulcus
    const basilarPts: THREE.Vector3[] = [];
    for (let y = -1.46; y <= -0.82; y += 0.08) {
      basilarPts.push(new THREE.Vector3(0, y, stemFrontZ(y) + 0.028));
    }
    const basilarBottom = basilarPts[0].clone();
    const basilarTop = basilarPts[basilarPts.length - 1].clone();
    addVessel(centralArtGeos, centralBloodPaths, basilarPts, 0.032, 0.030, 26, 8, 0, false, 0.30);

    for (const side of [-1, 1] as const) {
      // Paired Vertebral Arteries (VA) ascending from lateral medulla to basilar origin
      const vertPts: THREE.Vector3[] = [];
      for (let k = 0; k <= 6; k++) {
        const s = k / 6;
        const y = -2.06 + s * (basilarBottom.y + 2.06);
        const x = side * (0.19 * (1 - s) + 0.012);
        vertPts.push(new THREE.Vector3(x, y, stemFrontZ(y, x) + 0.024));
      }
      addVessel(centralArtGeos, centralBloodPaths, vertPts, 0.025, 0.026, 22, 8, 0, false, 0.28);

      // Paired Internal Carotid Arteries (ICA: Cervical/Petrous → Cavernous Siphon → Supraclinoid Bifurcation)
      const icaBif = new THREE.Vector3(side * 0.24, -0.58, 0.44);
      addVessel(
        centralArtGeos,
        centralBloodPaths,
        [
          new THREE.Vector3(side * 0.36, -1.96, 0.16),
          new THREE.Vector3(side * 0.32, -1.42, 0.24),
          new THREE.Vector3(side * 0.27, -1.02, 0.32),
          new THREE.Vector3(side * 0.25, -0.82, 0.52), // Cavernous carotid siphon knee
          new THREE.Vector3(side * 0.24, -0.68, 0.48),
          icaBif,
        ],
        0.031,
        0.026,
        28,
        8,
        0,
        false,
        0.30
      );

      // Ophthalmic Artery branching anteriorly from supraclinoid ICA toward orbit/eye
      addVessel(
        centralArtGeos,
        null,
        [
          new THREE.Vector3(side * 0.24, -0.66, 0.50),
          new THREE.Vector3(side * 0.36, -0.72, 0.92),
          new THREE.Vector3(side * 0.52, -0.76, 1.38),
        ],
        0.012,
        0.007,
        14,
        6,
        0,
        false
      );

      // Circle of Willis — Anterior Cerebral Artery A1 segment
      const acaA1End = new THREE.Vector3(side * 0.065, -0.46, 0.68);
      addVessel(
        centralArtGeos,
        centralBloodPaths,
        [icaBif, new THREE.Vector3(side * 0.15, -0.52, 0.58), acaA1End],
        0.020,
        0.018,
        14,
        7,
        1,
        false,
        0.26
      );

      // Circle of Willis — Posterior Communicating Artery (PComA) & Posterior Cerebral Artery P1
      const pcaP1Junc = new THREE.Vector3(side * 0.20, -0.76, -0.14);
      addVessel(
        centralArtGeos,
        centralBloodPaths,
        [icaBif, new THREE.Vector3(side * 0.23, -0.68, 0.15), pcaP1Junc],
        0.013,
        0.013,
        14,
        6,
        1,
        false,
        0.22
      );
      addVessel(
        centralArtGeos,
        centralBloodPaths,
        [basilarTop, new THREE.Vector3(side * 0.10, basilarTop.y + 0.03, basilarTop.z - 0.02), pcaP1Junc],
        0.022,
        0.020,
        12,
        7,
        1,
        false,
        0.26
      );

      // Middle Cerebral Artery M1 Sphenoidal Trunk + 4 Deep Lenticulostriate Perforating Arteries (Basal Ganglia)
      const mcaM1End = new THREE.Vector3(side * 0.72, -0.44, 0.36);
      addVessel(
        centralArtGeos,
        centralBloodPaths,
        [
          icaBif,
          new THREE.Vector3(side * 0.40, -0.53, 0.42),
          new THREE.Vector3(side * 0.56, -0.49, 0.40),
          mcaM1End,
        ],
        0.024,
        0.020,
        18,
        8,
        2,
        false,
        0.28
      );

      for (let p = 0; p < 4; p++) {
        const fx = side * (0.34 + p * 0.075);
        const fz = 0.41 - p * 0.015;
        addVessel(
          centralArtGeos,
          p % 2 === 0 ? centralBloodPaths : null,
          [
            new THREE.Vector3(fx, -0.51, fz),
            new THREE.Vector3(fx + side * 0.04, -0.26, fz - 0.04),
            new THREE.Vector3(fx + side * 0.02, 0.02, fz - 0.10),
            new THREE.Vector3(fx - side * 0.02, 0.16, fz - 0.14),
          ],
          0.0085,
          0.0038,
          14,
          5,
          2,
          false,
          0.20
        );
      }

      // Cerebellar Arteries (Stage 3):
      // 1) PICA (Posterior Inferior Cerebellar Artery) from Vertebral Artery → inferior cerebellum
      addVessel(
        centralArtGeos,
        centralBloodPaths,
        [
          new THREE.Vector3(side * 0.14, -1.68, stemFrontZ(-1.68, side * 0.14) + 0.02),
          new THREE.Vector3(side * 0.32, -1.62, -0.56),
          new THREE.Vector3(side * 0.48, -1.52, -1.04),
          new THREE.Vector3(side * 0.42, -1.44, -1.54),
        ],
        0.015,
        0.007,
        20,
        6,
        3,
        false,
        0.22
      );

      // 2) AICA (Anterior Inferior Cerebellar Artery) from lower Basilar → anterolateral cerebellum
      addVessel(
        centralArtGeos,
        centralBloodPaths,
        [
          new THREE.Vector3(0, -1.32, stemFrontZ(-1.32) + 0.025),
          new THREE.Vector3(side * 0.28, -1.28, -0.32),
          new THREE.Vector3(side * 0.68, -1.24, -0.84),
          new THREE.Vector3(side * 0.92, -1.16, -1.32),
        ],
        0.014,
        0.006,
        20,
        6,
        3,
        false,
        0.22
      );

      // 3) SCA (Superior Cerebellar Artery) from upper Basilar → superior tentorial cerebellum
      addVessel(
        centralArtGeos,
        centralBloodPaths,
        [
          new THREE.Vector3(0, -0.88, stemFrontZ(-0.88) + 0.025),
          new THREE.Vector3(side * 0.26, -0.84, -0.34),
          new THREE.Vector3(side * 0.58, -0.76, -0.88),
          new THREE.Vector3(side * 0.74, -0.74, -1.48),
          new THREE.Vector3(side * 0.42, -0.82, -1.78),
        ],
        0.016,
        0.007,
        22,
        6,
        3,
        false,
        0.24
      );
    }

    // Anterior Communicating Artery (AComA) bridging Left & Right A1
    addVessel(
      centralArtGeos,
      null,
      [
        new THREE.Vector3(-0.065, -0.46, 0.68),
        new THREE.Vector3(0.0, -0.45, 0.70),
        new THREE.Vector3(0.065, -0.46, 0.68),
      ],
      0.014,
      0.014,
      8,
      6,
      1,
      false
    );

    /* =====================================================================
       2. HEMISPHERIC CORTICAL ARTERIES: ACA, MCA (M2-M4), PCA (P2-P4)
       ===================================================================== */
    for (const [side, hemiGeo, artBucket, flowBucket] of [
      [-1, leftHemiGeo, leftArtGeos, leftBloodPaths],
      [1, rightHemiGeo, rightArtGeos, rightBloodPaths],
    ] as const) {
      // ACA A2 → Pericallosal Artery sweeping around Corpus Callosum Genu & Body along medial wall
      addVessel(
        artBucket,
        flowBucket,
        [
          new THREE.Vector3(side * 0.062, -0.46, 0.68),
          new THREE.Vector3(side * 0.058, -0.14, 0.90),
          new THREE.Vector3(side * 0.058, 0.24, 0.93),
          new THREE.Vector3(side * 0.058, 0.44, 0.42),
          new THREE.Vector3(side * 0.058, 0.43, -0.22),
          new THREE.Vector3(side * 0.062, 0.26, -0.74),
        ],
        0.017,
        0.007,
        32,
        7,
        2,
        false,
        0.24
      );

      // ACA Callosomarginal & Medial Frontopolar / Paracentral Branches reaching dorsal crest
      addVessel(
        artBucket,
        flowBucket,
        [
          new THREE.Vector3(side * 0.058, 0.14, 0.92),
          new THREE.Vector3(side * 0.062, 0.56, 1.12),
          new THREE.Vector3(side * 0.066, 0.96, 0.84),
          new THREE.Vector3(side * 0.072, 1.24, 0.24),
          new THREE.Vector3(side * 0.075, 1.22, -0.36),
        ],
        0.014,
        0.006,
        28,
        6,
        2,
        false,
        0.22
      );
      addVessel(
        artBucket,
        null,
        [
          new THREE.Vector3(side * 0.058, 0.02, 0.92),
          new THREE.Vector3(side * 0.065, 0.28, 1.44),
          new THREE.Vector3(side * 0.085, 0.42, 1.84),
        ],
        0.011,
        0.005,
        16,
        6,
        2,
        false
      );

      // PCA P2 → P3/P4 Calcarine (to V1 Occipital Pole) & Inferior Temporal Branches
      addVessel(
        artBucket,
        flowBucket,
        [
          new THREE.Vector3(side * 0.20, -0.76, -0.14),
          new THREE.Vector3(side * 0.36, -0.68, -0.38),
          new THREE.Vector3(side * 0.32, -0.50, -0.82),
          new THREE.Vector3(side * 0.18, -0.28, -1.36),
          new THREE.Vector3(side * 0.14, -0.14, -1.88), // Calcarine artery into V1
        ],
        0.019,
        0.007,
        28,
        7,
        2,
        false,
        0.24
      );
      addVessel(
        artBucket,
        flowBucket,
        [
          new THREE.Vector3(side * 0.32, -0.50, -0.82),
          new THREE.Vector3(side * 0.16, 0.04, -1.34),
          new THREE.Vector3(side * 0.14, 0.42, -1.68), // Parieto-occipital branch
        ],
        0.013,
        0.006,
        18,
        6,
        2,
        false,
        0.21
      );

      // MCA M2–M4 Cortical Arterial Arborization draped directly across lateral frontal, parietal, & temporal gyri
      const mcaTrees: { pts: [number, number, number][]; r0: number; r1: number; stage: number }[] = [
        // Orbitofrontal & Prefrontal trunk (to OFC / dlPFC / Broca)
        {
          pts: [
            [0.82, -0.24, 0.34],
            [0.82, -0.06, 0.56],
            [0.68, 0.18, 0.74],
            [0.44, 0.38, 0.86],
            [0.24, 0.52, 0.90],
          ],
          r0: 0.015,
          r1: 0.0055,
          stage: 2,
        },
        // Precentral & Rolandic Central Sulcus trunk (to M1 & S1)
        {
          pts: [
            [0.88, -0.16, 0.18],
            [0.88, 0.08, 0.16],
            [0.74, 0.42, 0.08],
            [0.46, 0.74, 0.0],
            [0.18, 0.92, -0.06],
          ],
          r0: 0.016,
          r1: 0.0055,
          stage: 4,
        },
        // Anterior & Posterior Parietal trunk (to S1 / PPC)
        {
          pts: [
            [0.88, -0.10, -0.02],
            [0.84, 0.18, -0.14],
            [0.66, 0.54, -0.28],
            [0.36, 0.80, -0.40],
          ],
          r0: 0.015,
          r1: 0.0055,
          stage: 4,
        },
        // Angular & Temporo-Occipital trunk (to Wernicke / Angular Gyrus)
        {
          pts: [
            [0.86, -0.06, -0.20],
            [0.78, 0.14, -0.46],
            [0.58, 0.28, -0.68],
            [0.32, 0.24, -0.86],
          ],
          r0: 0.014,
          r1: 0.005,
          stage: 4,
        },
        // Superior & Middle Temporal trunk (to A1 / Temporal lobe)
        {
          pts: [
            [0.88, -0.18, 0.10],
            [0.88, -0.34, -0.12],
            [0.76, -0.40, -0.44],
            [0.54, -0.30, -0.72],
          ],
          r0: 0.014,
          r1: 0.005,
          stage: 4,
        },
        // Anterior Temporal pole branch
        {
          pts: [
            [0.84, -0.26, 0.24],
            [0.82, -0.44, 0.34],
            [0.68, -0.54, 0.42],
          ],
          r0: 0.012,
          r1: 0.005,
          stage: 2,
        },
      ];
      for (const br of mcaTrees) {
        addDrapedVessel(hemiGeo, side, artBucket, flowBucket, br.pts, br.r0, br.r1, br.stage, false, 0.21, 0.019);
      }
    }

    /* =====================================================================
       3. DEEP VENOUS SYSTEM & COMPLETE DURAL VENOUS SINUSES → JUGULAR VEINS
       ===================================================================== */
    // Superior Sagittal Sinus (Frontal crest → Parietal crown → Occipital Confluence of Sinuses / Torcular)
    const torcular = new THREE.Vector3(0, -0.22, -2.02);
    const sssPts: THREE.Vector3[] = [
      new THREE.Vector3(0, 0.36, 1.98),
      new THREE.Vector3(0, 1.04, 1.48),
      new THREE.Vector3(0, 1.36, 0.72),
      new THREE.Vector3(0, 1.40, 0.0),
      new THREE.Vector3(0, 1.23, -0.82),
      new THREE.Vector3(0, 0.73, -1.58),
      torcular,
    ];
    addVessel(centralVeinGeos, centralBloodPaths, sssPts, 0.020, 0.046, 48, 10, 5, true, 0.18);

    // Inferior Sagittal Sinus along lower margin of Falx Cerebri → joining Great Vein of Galen
    const galenApex = new THREE.Vector3(0, 0.18, -0.94);
    addVessel(
      centralVeinGeos,
      centralBloodPaths,
      [
        new THREE.Vector3(0, 0.26, 0.74),
        new THREE.Vector3(0, 0.49, 0.24),
        new THREE.Vector3(0, 0.47, -0.32),
        new THREE.Vector3(0, 0.30, -0.74),
        galenApex,
      ],
      0.012,
      0.020,
      24,
      7,
      5,
      true,
      0.17
    );

    // Paired Internal Cerebral Veins & Basal Veins of Rosenthal → Great Cerebral Vein of Galen
    for (const side of [-1, 1] as const) {
      addVessel(
        centralVeinGeos,
        centralBloodPaths,
        [
          new THREE.Vector3(side * 0.12, 0.18, 0.22),
          new THREE.Vector3(side * 0.06, 0.16, -0.08),
          new THREE.Vector3(side * 0.06, 0.15, -0.44),
          new THREE.Vector3(side * 0.04, 0.12, -0.76),
          galenApex,
        ],
        0.011,
        0.018,
        22,
        7,
        5,
        true,
        0.18
      );

      // Basal Vein of Rosenthal wrapping around midbrain into Vein of Galen
      addVessel(
        centralVeinGeos,
        null,
        [
          new THREE.Vector3(side * 0.34, -0.58, 0.16),
          new THREE.Vector3(side * 0.38, -0.46, -0.34),
          new THREE.Vector3(side * 0.22, -0.14, -0.74),
          galenApex,
        ],
        0.010,
        0.014,
        18,
        6,
        5,
        true
      );
    }

    // Straight Sinus (tentorial-falx junction: Galen + Inferior Sagittal → Torcular Confluence of Sinuses)
    addVessel(
      centralVeinGeos,
      centralBloodPaths,
      [galenApex, new THREE.Vector3(0, -0.02, -1.48), torcular],
      0.028,
      0.038,
      20,
      8,
      5,
      true,
      0.21
    );

    // Paired Transverse Sinuses → Sigmoid Sinuses → Internal Jugular Veins (IJV) + Cavernous/Petrosal Sinuses
    for (const side of [-1, 1] as const) {
      const sigmoidKnee = new THREE.Vector3(side * 1.04, -0.56, -1.24);
      const jugularBulb = new THREE.Vector3(side * 0.64, -1.42, -0.56);
      addVessel(
        centralVeinGeos,
        centralBloodPaths,
        [
          torcular,
          new THREE.Vector3(side * 0.56, -0.34, -1.86),
          sigmoidKnee, // Transverse Sinus
          new THREE.Vector3(side * 1.02, -0.94, -0.88), // Sigmoid Sinus upper curve
          new THREE.Vector3(side * 0.80, -1.24, -0.72), // Sigmoid Sinus lower curve
          jugularBulb, // Jugular Foramen / Bulb
          new THREE.Vector3(side * 0.58, -1.76, -0.46),
          new THREE.Vector3(side * 0.54, -2.08, -0.38), // Internal Jugular Vein (IJV)
        ],
        0.036,
        0.044,
        38,
        9,
        5,
        true,
        0.21
      );

      // Cavernous Sinus → Superior & Inferior Petrosal Sinuses draining into Transverse/Sigmoid/Jugular
      const cavSinus = new THREE.Vector3(side * 0.27, -0.74, 0.36);
      addVessel(
        centralVeinGeos,
        centralBloodPaths,
        [
          new THREE.Vector3(side * 0.32, -0.72, 0.72),
          cavSinus,
          new THREE.Vector3(side * 0.46, -0.98, -0.08),
          jugularBulb, // Inferior Petrosal Sinus
        ],
        0.018,
        0.016,
        18,
        7,
        5,
        true,
        0.17
      );
      addVessel(
        centralVeinGeos,
        null,
        [cavSinus, new THREE.Vector3(side * 0.66, -0.68, -0.46), sigmoidKnee], // Superior Petrosal Sinus
        0.013,
        0.013,
        16,
        6,
        5,
        true
      );
    }

    /* =====================================================================
       4. SUPERFICIAL CORTICAL BRIDGING VEINS (Trolard, Labbé & Superior Veins)
       ===================================================================== */
    for (const [side, hemiGeo, veinBucket, flowBucket] of [
      [-1, leftHemiGeo, leftVeinGeos, leftBloodPaths],
      [1, rightHemiGeo, rightVeinGeos, rightBloodPaths],
    ] as const) {
      const corticalVeins: [number, number, number][][] = [
        // Great Anastomotic Vein of Trolard (Sylvian fissure → Frontoparietal convexity → Superior Sagittal Sinus)
        [
          [0.88, -0.14, 0.08],
          [0.82, 0.22, -0.02],
          [0.60, 0.58, -0.12],
          [0.30, 0.86, -0.18],
          [0.06, 0.98, -0.20],
        ],
        // Inferior Anastomotic Vein of Labbé (Sylvian fissure → Temporal convexity → Transverse Sinus)
        [
          [0.86, -0.12, -0.08],
          [0.86, -0.28, -0.32],
          [0.72, -0.36, -0.58],
          [0.52, -0.34, -0.78],
        ],
        // Frontal Superior Bridging Vein → Superior Sagittal Sinus
        [
          [0.74, 0.16, 0.50],
          [0.56, 0.50, 0.46],
          [0.28, 0.78, 0.40],
          [0.06, 0.93, 0.34],
        ],
        // Anterior Frontal Bridging Vein → Superior Sagittal Sinus
        [
          [0.54, 0.12, 0.78],
          [0.38, 0.46, 0.74],
          [0.18, 0.68, 0.68],
          [0.05, 0.78, 0.62],
        ],
        // Posterior Parieto-Occipital Bridging Vein → Superior Sagittal Sinus
        [
          [0.70, 0.22, -0.50],
          [0.50, 0.52, -0.56],
          [0.22, 0.74, -0.56],
          [0.06, 0.82, -0.54],
        ],
      ];
      for (const cv of corticalVeins) {
        addDrapedVessel(hemiGeo, side, veinBucket, flowBucket, cv, 0.015, 0.019, 5, true, 0.16, 0.022);
      }
    }

    // Build ShaderMaterials & Merged Vessel Meshes (6 total static vessel draw calls!)
    const centralArtMesh = new THREE.Mesh(
      mergeClean(centralArtGeos, ['aFlowU', 'aStage']),
      this.makeVesselMaterial(false)
    );
    centralArtMesh.renderOrder = 11.3;
    centralArtMesh.userData.regionId = 'cerebrovascular';

    const leftArtMesh = new THREE.Mesh(
      mergeClean(leftArtGeos, ['aFlowU', 'aStage']),
      this.makeVesselMaterial(false)
    );
    leftArtMesh.renderOrder = 18.05;
    leftArtMesh.userData.regionId = 'cerebrovascular';

    const rightArtMesh = new THREE.Mesh(
      mergeClean(rightArtGeos, ['aFlowU', 'aStage']),
      this.makeVesselMaterial(false)
    );
    rightArtMesh.renderOrder = 18.05;
    rightArtMesh.userData.regionId = 'cerebrovascular';

    const centralVeinMesh = new THREE.Mesh(
      mergeClean(centralVeinGeos, ['aFlowU', 'aStage']),
      this.makeVesselMaterial(true)
    );
    centralVeinMesh.renderOrder = 18.12;
    centralVeinMesh.userData.regionId = 'cerebrovascular';

    const leftVeinMesh = new THREE.Mesh(
      mergeClean(leftVeinGeos, ['aFlowU', 'aStage']),
      this.makeVesselMaterial(true)
    );
    leftVeinMesh.renderOrder = 18.16;
    leftVeinMesh.userData.regionId = 'cerebrovascular';

    const rightVeinMesh = new THREE.Mesh(
      mergeClean(rightVeinGeos, ['aFlowU', 'aStage']),
      this.makeVesselMaterial(true)
    );
    rightVeinMesh.renderOrder = 18.16;
    rightVeinMesh.userData.regionId = 'cerebrovascular';

    this.pickMeshes.push(centralArtMesh, centralVeinMesh);

    this.root.add(centralArtMesh, centralVeinMesh, leftArtMesh, leftVeinMesh);
    this.rightHemiVascularGroup.add(rightArtMesh, rightVeinMesh);

    // Build Pulsatile Hemodynamic Erythrocyte / Blood Flow Particle Sets (3 Points draw calls total!)
    const centralParticles = this.buildBloodParticles(centralBloodPaths, 28, 12.7);
    const leftParticles = this.buildBloodParticles(leftBloodPaths, 28, 18.3);
    const rightParticles = this.buildBloodParticles(rightBloodPaths, 28, 18.3);

    this.root.add(centralParticles.points, leftParticles.points);
    this.rightHemiVascularGroup.add(rightParticles.points);
    this.root.add(this.rightHemiVascularGroup);
  }

  private makeVesselMaterial(isVenous: boolean): THREE.ShaderMaterial {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 1.0 },
        uSpotlight: { value: 0.0 },
        uActiveStage: { value: -1.0 },
        uIsVenous: { value: isVenous ? 1.0 : 0.0 },
        uClipPlane: { value: new THREE.Vector4(0, -1, 0, 0) },
        uClipEnabled: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        attribute float aFlowU;
        attribute float aStage;
        varying float vFlowU;
        varying float vStage;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec3 vWorldPos;
        void main() {
          vFlowU = aFlowU;
          vStage = aStage;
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
        uniform float uActiveStage;
        uniform float uIsVenous;
        uniform vec4 uClipPlane;
        uniform float uClipEnabled;
        varying float vFlowU;
        varying float vStage;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec3 vWorldPos;
        void main() {
          if (uClipEnabled > 0.5 && dot(vWorldPos, uClipPlane.xyz) + uClipPlane.w < -0.055) discard;
          vec3 N = vNormal / max(length(vNormal), 1e-5);
          vec3 V = vViewPos / max(length(vViewPos), 1e-5);
          vec3 L = normalize(vec3(0.45, 0.78, 0.52));
          float ndotl = 0.42 + 0.58 * max(dot(N, L), 0.0);
          float spec = pow(max(dot(reflect(-L, N), V), 1e-4), 22.0);
          float fresnel = pow(max(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 1e-4), 1.7);

          // Travelling cardiac systolic pulse wave on arteries vs steady laminar shimmer on veins
          float wave = uIsVenous < 0.5
            ? pow(max(0.5 + 0.5 * sin(vFlowU * 10.0 - uTime * 7.2), 1e-4), 2.6)
            : 0.5 + 0.5 * sin(vFlowU * 8.0 - uTime * 3.0);

          vec3 artBase = mix(vec3(0.76, 0.11, 0.18), vec3(1.0, 0.42, 0.46), wave * 0.55 + fresnel * 0.35);
          vec3 veinBase = mix(vec3(0.15, 0.32, 0.78), vec3(0.42, 0.66, 1.0), wave * 0.30 + fresnel * 0.45);
          vec3 baseCol = uIsVenous < 0.5 ? artBase : veinBase;

          float stageMatch = uActiveStage < -0.5 ? 1.0 : (abs(vStage - uActiveStage) < 0.4 ? 1.35 : 0.26);
          vec3 col = baseCol * ndotl + vec3(1.0, 0.94, 0.92) * spec * 0.38;
          col *= mix(0.95, 1.22, uSpotlight);

          float baseAlpha = uIsVenous < 0.5 ? mix(0.68, 0.92, uSpotlight) : mix(0.52, 0.84, uSpotlight);
          float alpha = uOpacity * baseAlpha * stageMatch;
          if (alpha < 0.005) discard;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
        }
      `,
      transparent: true,
      depthWrite: false,
    });
    this.vesselMats.push(mat);
    return mat;
  }

  private buildBloodParticles(paths: BloodPath[], perPath: number, renderOrder: number): BloodParticleGroup {
    const total = paths.length * perPath;
    const pos = new Float32Array(total * 3);
    const alpha = new Float32Array(total);
    const color = new Float32Array(total * 3);
    const stageAttr = new Float32Array(total);
    const seeds = new Float32Array(total * 4);

    let s = 8191 + renderOrder * 131;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };

    const cArtA = new THREE.Color('#ff4d5e');
    const cArtB = new THREE.Color('#fda4af');
    const cVeinA = new THREE.Color('#3b82f6');
    const cVeinB = new THREE.Color('#93c5fd');
    const cTmp = new THREE.Color();

    let idx = 0;
    for (let pIdx = 0; pIdx < paths.length; pIdx++) {
      const bp = paths[pIdx];
      for (let k = 0; k < perPath; k++) {
        const u0 = (k + rand() * 0.85) / perPath;
        const ang = rand() * Math.PI * 2;
        const rad = rand() * bp.spread;
        seeds[idx * 4] = pIdx;
        seeds[idx * 4 + 1] = u0;
        seeds[idx * 4 + 2] = Math.cos(ang) * rad;
        seeds[idx * 4 + 3] = Math.sin(ang) * rad;
        stageAttr[idx] = bp.stage;

        if (bp.isVenous) {
          cTmp.copy(cVeinA).lerp(cVeinB, 0.3 + 0.7 * rand());
        } else {
          cTmp.copy(cArtA).lerp(cArtB, 0.25 + 0.65 * rand());
        }
        color[idx * 3] = cTmp.r;
        color[idx * 3 + 1] = cTmp.g;
        color[idx * 3 + 2] = cTmp.b;
        alpha[idx] = 0.75;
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
          float stageGain = uActiveStage < -0.5 ? 1.0 : (abs(aStage - uActiveStage) < 0.4 ? 1.45 : 0.22);
          vAlpha = aAlpha * uOpacity * stageGain * mix(0.75, 1.15, uSpotlight);
          vColor = aColor;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vec4 mv = viewMatrix * worldPos;
          float baseSize = mix(14.5, 19.5, uSpotlight);
          gl_PointSize = clamp(baseSize * uPixelRatio * (5.5 / max(-mv.z, 0.6)), 2.0, 28.0);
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
          float core = smoothstep(0.48, 0.05, d);
          float hot = smoothstep(0.20, 0.0, d);
          float a = core * vAlpha;
          if (a < 0.004) discard;
          vec3 col = mix(vColor, vec3(1.0, 0.96, 0.92), hot * 0.55);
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

    const group: BloodParticleGroup = { points, mat, paths, pos, alpha, color, stageAttr, seeds };
    this.particleGroups.push(group);
    return group;
  }

  public setEnabled(on: boolean): void {
    this.enabled = on;
    this.opacityGoal = on ? 1.0 : 0.0;
    if (on) this.root.visible = true;
  }

  public setSpotlight(on: boolean, activeStage = -1): void {
    this.spotlightGoal = on ? 1.0 : 0.0;
    this.activeStage = on ? activeStage : -1;
  }

  public snapToGoal(): void {
    this.opacityCur = this.opacityGoal;
    this.spotlightCur = this.spotlightGoal;
  }

  public setSplitOffset(offset: number, rotY: number): void {
    this.rightHemiVascularGroup.position.x = offset;
    this.rightHemiVascularGroup.rotation.y = rotY;
  }

  public setClipping(enabled: boolean, plane: THREE.Plane): void {
    const flag = enabled ? 1.0 : 0.0;
    for (const mat of this.vesselMats) {
      mat.uniforms.uClipEnabled.value = flag;
      mat.uniforms.uClipPlane.value.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    }
    for (const pg of this.particleGroups) {
      pg.mat.uniforms.uClipEnabled.value = flag;
      pg.mat.uniforms.uClipPlane.value.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    }
  }

  public update(
    dt: number,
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
    for (const mat of this.vesselMats) {
      mat.uniforms.uTime.value = t;
      mat.uniforms.uOpacity.value = this.opacityCur;
      mat.uniforms.uSpotlight.value = this.spotlightCur;
      mat.uniforms.uActiveStage.value = this.activeStage;
    }

    // Arterial systolic surge (~1.15 Hz heartbeat) vs steady venous outflow
    const cardiacOmega = Math.PI * 2 * 1.15;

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
        const bp = pg.paths[pIdx];

        // Arteries exhibit brisk systolic forward thrust; veins exhibit smooth continuous drainage
        const systolicThrust = bp.isVenous
          ? 0.004 * Math.sin(t * Math.PI * 2 * 0.25)
          : 0.024 * Math.sin(t * cardiacOmega - u0 * 4.0) * motionScale;

        let u = (u0 + t * bp.speed + systolicThrust) % 1.0;
        if (u < 0) u += 1.0;

        bp.curve.getPointAt(u, this.tmpPt);
        pg.pos[i * 3] = this.tmpPt.x + ox;
        pg.pos[i * 3 + 1] = this.tmpPt.y + oy;
        pg.pos[i * 3 + 2] = this.tmpPt.z + (ox - oy) * 0.5;

        const beatGlow = bp.isVenous ? 0.85 : 0.76 + 0.24 * Math.sin(t * cardiacOmega - u * 3.5);
        pg.alpha[i] = Math.sin(u * Math.PI) * beatGlow;
      }
      (pg.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (pg.points.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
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
