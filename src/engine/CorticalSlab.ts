import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MicroContext, MicroLabel } from './MicroWorld';

/**
 * Level 1 (~1 cm) — Gyrus, Meninges, Penetrating Arterioles & 6-Layer Cortical Cutaway Block.
 *
 * Bridges the 100× scale gap between whole-brain macro anatomy (10 cm) and the cortical
 * microcircuit column (1 mm):
 *  - Sculpted 3D gyral crown + winding sulcus valley with glossy living Pia Mater
 *  - Terraced 3-layer meningeal canopy: peeled Dura Mater, gossamer Arachnoid Mater bridging
 *    over the sulcus, ~160 instanced Arachnoid Trabeculae filaments in the CSF Subarachnoid Space
 *  - Superficial Pial Arteries & Veins plunging into vertical Penetrating Arterioles with
 *    Virchow-Robin perivascular cuffs and a deep Layer IV Capillary Plexus + live BOLD flow pulses
 *  - Procedural 6-layer cytoarchitecture on all 4 vertical cutaway walls (Layer I–VI + curved
 *    subcortical white-matter U-fibers), automatically adapting to the selected brain region:
 *      · V1: prominent pale myelinated Line of Gennari inside thick Layer IV
 *      · M1: agranular thin Layer IV + giant Layer V Betz pyramidal cells
 *      · Hippocampus: 3-layer allocortex lamellar band
 *  - Embedded 3D micro-column pyramidal neurons in relief along the cutaway edge showing the exact
 *    transition down into Level 2 (1 mm cortical column).
 */

const SLAB_W = 6.2; // X span: [-3.1, +3.1]
const SLAB_D = 5.2; // Z span: [-2.6, +2.6]
const SLAB_BOT = -2.35;

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Smooth anatomical gyral height y(x, z) — two plump gyral crowns divided by a winding sulcus valley. */
export function gyrusHeight(x: number, z: number): number {
  const sulcCenter = -0.35 + 0.34 * Math.sin(z * 0.58 + 0.4) - 0.14 * Math.cos(z * 1.15);
  const dx = x - sulcCenter;
  // Deep natural sulcus trough (~1.18 units deep) with rounded gyral shoulders
  const sulcusDip = 1.18 * Math.exp(-(dx * dx) / 0.44);
  // Subtle broad arch across the gyral crowns + fine organic undulation
  const crownArch = 1.98 - 0.032 * (x * x * 0.42 + z * z * 0.48);
  const ripple = 0.065 * Math.sin(x * 1.35 + z * 0.85) + 0.035 * Math.cos(x * 2.4 - z * 1.9);
  return crownArch - sulcusDip + ripple;
}

/** Normalized sulcus depth [0 = gyral crown, 1 = deep sulcus floor]. */
function sulcusFactor(x: number, z: number): number {
  const sulcCenter = -0.35 + 0.34 * Math.sin(z * 0.58 + 0.4) - 0.14 * Math.cos(z * 1.15);
  const dx = x - sulcCenter;
  return Math.exp(-(dx * dx) / 0.44);
}

/** Soft studio gradient backdrop dome matching MicroWorld's observatory atmosphere. */
function makeBackdrop(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 vP;
      void main() { vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vP;
      void main() {
        float t = clamp(vP.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 col = mix(vec3(0.015, 0.022, 0.042), vec3(0.042, 0.062, 0.115), smoothstep(0.12, 0.92, t));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(75, 28, 16), mat);
  m.renderOrder = -10;
  m.frustumCulled = false;
  return m;
}

/** Safely merges BufferGeometries keeping position & normal attributes. */
function mergeClean(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const norm = geos.map((g) => {
    const out = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(out.attributes)) {
      if (k !== 'position' && k !== 'normal') out.deleteAttribute(k);
    }
    g.dispose();
    return out;
  });
  const merged = mergeGeometries(norm, false);
  for (const g of norm) g.dispose();
  return merged ?? new THREE.BufferGeometry();
}

/** Builds the top sculpted gyral pial surface geometry with vertex AO & crown shading. */
function buildTopPialGeometry(): THREE.BufferGeometry {
  const segX = 64;
  const segZ = 54;
  const geo = new THREE.PlaneGeometry(SLAB_W, SLAB_D, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cCrown = new THREE.Color('#e8bfb3');
  const cMid = new THREE.Color('#c9867d');
  const cSulc = new THREE.Color('#732d2d');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = gyrusHeight(x, z);
    pos.setY(i, y);

    const sf = sulcusFactor(x, z);
    const mottle = 0.04 * Math.sin(x * 4.5 + z * 3.8) * Math.cos(x * 3.1 - z * 5.2);
    if (sf < 0.45) {
      tmp.copy(cCrown).lerp(cMid, sf / 0.45);
    } else {
      tmp.copy(cMid).lerp(cSulc, (sf - 0.45) / 0.55);
    }
    tmp.multiplyScalar(1.0 + mottle);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the 4 vertical cut walls + bottom floor of the cortical slab, storing
 * `aSurfY` (top gyral height directly above each vertex) & `aSlopeCos` (local normal Y)
 * so the 6-layer cytoarchitecture shader conforms seamlessly to every gyral crown & sulcus floor.
 */
function buildCutWallsGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const surfYs: number[] = [];
  const slopeCos: number[] = [];
  const indices: number[] = [];

  const halfW = SLAB_W * 0.5;
  const halfD = SLAB_D * 0.5;
  const segV = 28;

  const evalSlopeCos = (x: number, z: number): number => {
    const eps = 0.04;
    const dhdx = (gyrusHeight(x + eps, z) - gyrusHeight(x - eps, z)) / (2 * eps);
    const dhdz = (gyrusHeight(x, z + eps) - gyrusHeight(x, z - eps)) / (2 * eps);
    return 1.0 / Math.sqrt(1.0 + dhdx * dhdx + dhdz * dhdz);
  };

  const addWall = (
    steps: number,
    coordAt: (u: number) => [number, number],
    nx: number,
    ny: number,
    nz: number
  ) => {
    const base = positions.length / 3;
    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV; // 0 = top, 1 = bottom
      for (let iu = 0; iu <= steps; iu++) {
        const u = iu / steps;
        const [x, z] = coordAt(u);
        const topY = gyrusHeight(x, z);
        const y = topY + (SLAB_BOT - topY) * v;
        positions.push(x, y, z);
        normals.push(nx, ny, nz);
        surfYs.push(topY);
        slopeCos.push(evalSlopeCos(x, z));
      }
    }
    const stride = steps + 1;
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < steps; iu++) {
        const a = base + iv * stride + iu;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  };

  // Front (+Z), Right (+X), Back (-Z), Left (-X) — outward winding
  addWall(64, (u) => [-halfW + u * SLAB_W, halfD], 0, 0, 1);
  addWall(54, (u) => [halfW, halfD - u * SLAB_D], 1, 0, 0);
  addWall(64, (u) => [halfW - u * SLAB_W, -halfD], 0, 0, -1);
  addWall(54, (u) => [-halfW, -halfD + u * SLAB_D], -1, 0, 0);

  // Bottom white-matter base cap (y = SLAB_BOT, normal = -Y)
  const bBase = positions.length / 3;
  const corners: [number, number][] = [
    [-halfW, halfD],
    [halfW, halfD],
    [halfW, -halfD],
    [-halfW, -halfD],
  ];
  for (const [cx, cz] of corners) {
    positions.push(cx, SLAB_BOT, cz);
    normals.push(0, -1, 0);
    surfYs.push(gyrusHeight(cx, cz));
    slopeCos.push(1.0);
  }
  indices.push(bBase, bBase + 2, bBase + 1, bBase, bBase + 3, bBase + 2);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('aSurfY', new THREE.Float32BufferAttribute(surfYs, 1));
  geo.setAttribute('aSlopeCos', new THREE.Float32BufferAttribute(slopeCos, 1));
  geo.setIndex(indices);
  return geo;
}

/** Builds a curved, terraced meningeal canopy sheet that peels gracefully along a diagonal cut edge. */
function buildMeningealSheet(
  xMin: number,
  xMax: number,
  zMin: number,
  zMax: number,
  liftAboveCrown: number,
  bridgeSulcus: boolean,
  peelEdgeLift: number
): THREE.BufferGeometry {
  const segX = 36;
  const segZ = 32;
  const w = xMax - xMin;
  const d = zMax - zMin;
  const geo = new THREE.PlaneGeometry(w, d, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + (xMin + xMax) * 0.5;
    const z = pos.getZ(i) + (zMin + zMax) * 0.5;

    // Arachnoid & Dura bridge smoothly across the sulcus valley (defining the CSF subarachnoid space!)
    const baseY = bridgeSulcus
      ? 1.98 - 0.032 * (x * x * 0.42 + z * z * 0.48) - 0.14 * sulcusFactor(x, z)
      : gyrusHeight(x, z);

    // Graceful anatomical curl-up toward the front-right cutaway edge (u + v near corner)
    const ux = (x - xMin) / Math.max(w, 1e-4);
    const uz = (z - zMin) / Math.max(d, 1e-4);
    const edgeT = Math.max(0, ux * 0.65 + uz * 0.65 - 0.72) / 0.58;
    const curl = peelEdgeLift * edgeT * edgeT;

    pos.setXYZ(i, x, baseY + liftAboveCrown + curl, z);
  }
  geo.computeVertexNormals();
  return geo;
}

const WALL_VERT = /* glsl */ `
  attribute float aSurfY;
  attribute float aSlopeCos;
  varying vec3 vPos;
  varying vec3 vNormal;
  varying float vSurfY;
  varying float vSlopeCos;

  void main() {
    vPos = position;
    vSurfY = aSurfY;
    vSlopeCos = aSlopeCos;
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * Procedural 6-Layer Cortical Cytoarchitecture & Subcortical White Matter Shader.
 * Renders Layer I–VI Nissl-like cellular granularity, radial cortical columns, curved U-fibers,
 * and region-specific hallmarks (V1 Line of Gennari, M1 Giant Betz Cells, Hippocampal 3-layer).
 */
const WALL_FRAG = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec3 uPrimary;
  uniform vec3 uSecondary;
  uniform int uRegionKind; // 0 = neocortex, 1 = V1 striate, 2 = M1 motor, 3 = hippocampus 3-layer

  varying vec3 vPos;
  varying vec3 vNormal;
  varying float vSurfY;
  varying float vSlopeCos;

  float hash31(vec3 p) {
    p = fract(p * vec3(443.897, 441.423, 437.195));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
  }

  float vnoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i);
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
    return mix(
      mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
      mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
      f.z
    );
  }

  void main() {
    // True inward perpendicular cortical depth from curved gyral/sulcal surface above
    float rawDepth = max(0.0, vSurfY - vPos.y);
    float depth = rawDepth * (0.58 + 0.42 * vSlopeCos);
    float wobble = (vnoise(vPos * 2.2) - 0.5) * 0.08;
    float d = depth + wobble;

    // Cortical ribbon thickness (~1.95 units; thinner at sulcus floor, thicker on motor crown)
    float ctxThick = uRegionKind == 2 ? 2.25 : uRegionKind == 3 ? 1.55 : 1.98;
    float dt = d / ctxThick; // 0 = pia, 1 = gray/white junction

    // Radial micro-columnar & cellular Nissl granularity
    float colStripes = vnoise(vec3(vPos.x * 16.0, vPos.y * 2.6, vPos.z * 16.0));
    float somaFine = smoothstep(0.62, 0.94, vnoise(vPos * 22.0));
    float somaMed  = smoothstep(0.68, 0.96, vnoise(vPos * 12.5 + vec3(3.1, 1.7, -2.4)));
    float somaLarge = smoothstep(0.77, 0.975, vnoise(vPos * 8.2 - vec3(1.9, 4.3, 2.1)));

    // Palettes: realistic fresh anatomical gray/white cross-section tones
    vec3 piaCol   = vec3(0.62, 0.20, 0.19);
    vec3 l1Col    = vec3(0.76, 0.58, 0.52); // Layer I: pale molecular
    vec3 l23Col   = vec3(0.63, 0.41, 0.37); // Layer II/III: densely packed somata
    vec3 l4Col    = vec3(0.56, 0.36, 0.34); // Layer IV: granular band
    vec3 l5Col    = vec3(0.61, 0.38, 0.35); // Layer V: large pyramidal
    vec3 l6Col    = vec3(0.67, 0.47, 0.42); // Layer VI: multiform transition
    vec3 wmCol    = vec3(0.88, 0.83, 0.76); // Subcortical White Matter ivory
    vec3 uFiberCol = vec3(0.95, 0.91, 0.85);

    vec3 tissue = wmCol;
    float cellDensity = 0.0;
    float activityBand = 0.0;

    if (uRegionKind == 3) {
      // Hippocampal 3-layer allocortex: Molecular / compact glowing Stratum Pyramidale / Oriens
      float sMol = 1.0 - smoothstep(0.28, 0.36, dt);
      float sPyr = smoothstep(0.30, 0.38, dt) * (1.0 - smoothstep(0.58, 0.66, dt));
      float sOri = smoothstep(0.60, 0.68, dt) * (1.0 - smoothstep(0.95, 1.05, dt));
      vec3 hippoCol = l1Col * sMol + vec3(0.52, 0.30, 0.30) * sPyr + l6Col * sOri;
      float inCtx = 1.0 - smoothstep(0.94, 1.06, dt);
      tissue = mix(wmCol, hippoCol, inCtx);
      cellDensity = sPyr * (0.45 * somaMed + 0.55 * somaLarge);
      activityBand = sPyr;
    } else {
      // Standard 6-Layer Neocortex (with V1 Gennari Stripe or M1 Giant Betz customization)
      float w1  = 1.0 - smoothstep(0.08, 0.13, dt);
      float w23 = smoothstep(0.09, 0.14, dt) * (1.0 - smoothstep(0.36, 0.41, dt));
      float l4End = uRegionKind == 1 ? 0.60 : uRegionKind == 2 ? 0.47 : 0.54;
      float w4  = smoothstep(0.37, 0.42, dt) * (1.0 - smoothstep(l4End - 0.02, l4End + 0.03, dt));
      float w5  = smoothstep(l4End - 0.01, l4End + 0.04, dt) * (1.0 - smoothstep(0.78, 0.83, dt));
      float w6  = smoothstep(0.79, 0.84, dt) * (1.0 - smoothstep(0.96, 1.05, dt));

      vec3 grayMix = l1Col * w1 + l23Col * w23 + l4Col * w4 + l5Col * w5 + l6Col * w6;
      float wSum = max(w1 + w23 + w4 + w5 + w6, 1e-4);
      grayMix /= wSum;

      // Subtle laminar horizon lines between cortical layers so Layers I-VI read unmistakably
      float b12 = exp(-((dt - 0.11) * (dt - 0.11)) / 0.00022);
      float b34 = exp(-((dt - 0.39) * (dt - 0.39)) / 0.00022);
      float b45 = exp(-((dt - l4End) * (dt - l4End)) / 0.00022);
      float b56 = exp(-((dt - 0.80) * (dt - 0.80)) / 0.00022);
      float layerLines = clamp(b12 + b34 + b45 + b56, 0.0, 1.0);
      grayMix *= 1.0 - layerLines * 0.14;

      // V1 Striate Cortex hallmark: bright myelinated Line of Gennari running through Layer IV!
      if (uRegionKind == 1) {
        float gennari = exp(-((dt - 0.50) * (dt - 0.50)) / 0.0014);
        grayMix = mix(grayMix, vec3(0.90, 0.85, 0.78), gennari * 0.76);
      }

      // Layer-specific Nissl cell body texture
      cellDensity = w23 * somaFine * 0.75 + w4 * somaFine * 0.95 + w5 * somaMed * 0.85 + w6 * somaFine * 0.55;
      // M1 Motor Cortex hallmark: prominent Giant Betz Pyramidal Cells in Layer V!
      if (uRegionKind == 2) {
        float betz = w5 * somaLarge;
        cellDensity += betz * 1.15;
        grayMix = mix(grayMix, mix(vec3(0.32, 0.14, 0.16), uPrimary, 0.32), betz * 0.55);
      }

      float inCtx = 1.0 - smoothstep(0.95, 1.06, dt);
      tissue = mix(wmCol, grayMix, inCtx);
      activityBand = (w23 * 0.6 + w4 * 0.9 + w5 * 0.8) * inCtx;
    }

    // Apply cellular Nissl micro-dots & radial cortical column striations inside gray matter
    float inGray = 1.0 - smoothstep(0.95, 1.05, dt);
    tissue *= 1.0 - cellDensity * 0.24;
    tissue *= 0.94 + 0.10 * colStripes * inGray;

    // Subcortical White Matter: sweeping arcuate U-fibers curving smoothly beneath the sulcus!
    float inWhite = smoothstep(0.95, 1.12, dt);
    float uFiberWave = 0.5 + 0.5 * sin((vPos.y - vSurfY * 0.45) * 18.0 + sin(vPos.x * 1.4) * 2.2 + vnoise(vPos * 4.5) * 1.5);
    float radialFib = 0.5 + 0.5 * sin(vPos.x * 22.0 + vPos.z * 14.0 + vnoise(vPos * 3.8) * 2.0);
    tissue = mix(tissue, mix(wmCol, uFiberCol, uFiberWave * 0.62 + radialFib * 0.22), inWhite * 0.85);

    // Crisp dark gray/white junction contrast + thin vascular pial top edge
    float piaEdge = 1.0 - smoothstep(0.0, 0.045, dt);
    tissue = mix(tissue, piaCol, piaEdge * 0.75);

    // Gentle living laminar electrical wave synchronized with active circuit color
    float wave = 0.5 + 0.5 * sin(vPos.x * 1.8 - uTime * 2.4 + dt * 5.0);
    vec3 liveGlow = mix(uPrimary, uSecondary, wave) * activityBand * (0.08 + 0.12 * wave * wave) * (0.45 + 0.55 * cellDensity);

    // Studio 3-point lighting on the flat cut walls
    vec3 N = vNormal / max(length(vNormal), 1e-5);
    vec3 L1 = normalize(vec3(0.55, 0.72, 0.62));
    vec3 L2 = normalize(vec3(-0.60, 0.25, -0.55));
    float diff = 0.56 + 0.44 * max(dot(N, L1), 0.0) + 0.20 * max(dot(N, L2), 0.0);

    vec3 finalCol = tissue * diff + liveGlow;
    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

interface VesselPath {
  curve: THREE.CatmullRomCurve3;
  speed: number;
}

export class CorticalSlabModel {
  public readonly scene = new THREE.Scene();
  private readonly wallMat: THREE.ShaderMaterial;
  private readonly duraMat: THREE.MeshPhysicalMaterial;
  private readonly arachnoidMat: THREE.MeshPhysicalMaterial;
  private readonly microSomaMat: THREE.MeshPhysicalMaterial;
  private readonly microNeuriteMat: THREE.MeshBasicMaterial;
  private readonly boldPoints: THREE.Points;
  private readonly boldPos: Float32Array;
  private readonly boldAlpha: Float32Array;
  private readonly boldPaths: VesselPath[] = [];
  private readonly boldSeed: Float32Array;
  private readonly boldMat: THREE.ShaderMaterial;
  private readonly csfPaths: { curve: THREE.CatmullRomCurve3; speed: number; spread: number }[] = [];
  private readonly csfPoints: THREE.Points;
  private readonly csfPos: Float32Array;
  private readonly csfAlpha: Float32Array;
  private readonly csfSeed: Float32Array;
  private readonly csfMat: THREE.ShaderMaterial;
  private readonly primary = new THREE.Color('#38bdf8');
  private readonly secondary = new THREE.Color('#e8c47a');
  private regionKind = 0;
  private elapsed = 0;

  constructor() {
    this.scene.add(makeBackdrop());
    this.scene.fog = new THREE.FogExp2('#060a14', 0.022);

    // Warm surgical-anatomical lighting so meningeal translucency, wet pia, and 6-layer cut walls pop
    this.scene.add(new THREE.HemisphereLight('#fff0e4', '#16233a', 0.78));
    const key = new THREE.DirectionalLight('#fff5ea', 1.28);
    key.position.set(5.5, 8.5, 6.5);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#7dd3fc', 0.78);
    rim.position.set(-6.5, 3.5, -5.5);
    this.scene.add(rim);
    const fill = new THREE.DirectionalLight('#f8d6c4', 0.42);
    fill.position.set(1.5, -5.0, 4.0);
    this.scene.add(fill);

    // 1. Sculpted Top Pial Gyral Surface (wet living pink-beige pia mater)
    const pialMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.02,
      clearcoat: 0.62,
      clearcoatRoughness: 0.28,
      envMapIntensity: 0.48,
      sheen: 0.36,
      sheenColor: new THREE.Color('#ffd8cc'),
    });
    const topPia = new THREE.Mesh(buildTopPialGeometry(), pialMat);
    this.scene.add(topPia);

    // 2. Vertical Cutaway Cross-Section Walls (6-Layer Cytoarchitecture + White Matter U-Fibers)
    this.wallMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPrimary: { value: this.primary },
        uSecondary: { value: this.secondary },
        uRegionKind: { value: 0 },
      },
      vertexShader: WALL_VERT,
      fragmentShader: WALL_FRAG,
    });
    const walls = new THREE.Mesh(buildCutWallsGeometry(), this.wallMat);
    this.scene.add(walls);

    // 3. Terraced 3-Layer Meningeal Canopy (Peeled Dura Mater -> Arachnoid Veil -> Trabeculae in CSF Space)
    // 3a. Dura Mater (leathery cream fibrous outer sheet, peeled back gracefully over the rear-left quadrant)
    this.duraMat = new THREE.MeshPhysicalMaterial({
      color: '#dfd5c6',
      roughness: 0.52,
      metalness: 0.02,
      clearcoat: 0.25,
      sheen: 0.4,
      sheenColor: new THREE.Color('#fff5e6'),
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    });
    const duraMesh = new THREE.Mesh(
      buildMeningealSheet(-3.12, 0.35, -2.62, 0.35, 0.78, true, 0.65),
      this.duraMat
    );
    duraMesh.renderOrder = 8;
    this.scene.add(duraMesh);

    // 3b. Arachnoid Mater (gossamer translucent glass veil bridging over the sulcus valley!)
    this.arachnoidMat = new THREE.MeshPhysicalMaterial({
      color: '#cfe8f7',
      emissive: '#1e3a5f',
      emissiveIntensity: 0.18,
      roughness: 0.16,
      metalness: 0.02,
      clearcoat: 0.9,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const arachnoidMesh = new THREE.Mesh(
      buildMeningealSheet(-3.10, 1.55, -2.60, 1.35, 0.42, true, 0.28),
      this.arachnoidMat
    );
    arachnoidMesh.renderOrder = 7;
    this.scene.add(arachnoidMesh);

    // 3c. Arachnoid Trabeculae (instanced gossamer cobweb pillars crossing the CSF Subarachnoid Space!)
    const rand = seeded(99117);
    const trabCount = 156;
    const trabGeo = new THREE.CylinderGeometry(0.006, 0.011, 1.0, 5, 1);
    const trabMat = new THREE.MeshBasicMaterial({
      color: '#d8eefc',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const trabeculae = new THREE.InstancedMesh(trabGeo, trabMat, trabCount);
    const dummy = new THREE.Object3D();
    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < trabCount; i++) {
      // Concentrate richly inside and around the sulcus subarachnoid cistern
      const inSulc = i < 95;
      const z = -2.45 + rand() * 3.65;
      const sulcX = -0.35 + 0.34 * Math.sin(z * 0.58 + 0.4) - 0.14 * Math.cos(z * 1.15);
      const x = inSulc ? sulcX + (rand() - 0.5) * 1.35 : -2.95 + rand() * 4.35;
      const yBot = gyrusHeight(x, z) + 0.01;
      const yTop = 1.98 - 0.032 * (x * x * 0.42 + z * z * 0.48) - 0.14 * sulcusFactor(x, z) + 0.41;

      pA.set(x, yBot, z);
      pB.set(x + (rand() - 0.5) * 0.24, yTop, z + (rand() - 0.5) * 0.24);
      mid.copy(pA).add(pB).multiplyScalar(0.5);
      dir.copy(pB).sub(pA);
      const len = dir.length();
      dummy.position.copy(mid);
      dummy.quaternion.setFromUnitVectors(up, dir.normalize());
      dummy.scale.set(0.8 + rand() * 0.7, len, 0.8 + rand() * 0.7);
      dummy.updateMatrix();
      trabeculae.setMatrixAt(i, dummy.matrix);
    }
    trabeculae.instanceMatrix.needsUpdate = true;
    trabeculae.renderOrder = 6;
    this.scene.add(trabeculae);

    // 4. Superficial Pial Arteries & Veins -> Vertical Penetrating Arterioles -> Layer IV Capillary Plexus
    const arteryGeos: THREE.BufferGeometry[] = [];
    const veinGeos: THREE.BufferGeometry[] = [];
    const perivascGeos: THREE.BufferGeometry[] = [];

    const samplePial = (x: number, z: number, lift = 0.045) => new THREE.Vector3(x, gyrusHeight(x, z) + lift, z);

    // Main pial artery winding through the sulcus valley + branching onto right gyral crown
    const mainArtPts: THREE.Vector3[] = [];
    for (let k = 0; k <= 14; k++) {
      const z = -2.55 + (k / 14) * 5.05;
      const sx = -0.35 + 0.34 * Math.sin(z * 0.58 + 0.4) - 0.14 * Math.cos(z * 1.15) + 0.12;
      mainArtPts.push(samplePial(sx, z, 0.055));
    }
    const mainArtCurve = new THREE.CatmullRomCurve3(mainArtPts);
    arteryGeos.push(new THREE.TubeGeometry(mainArtCurve, 44, 0.058, 8, false));
    this.boldPaths.push({ curve: mainArtCurve, speed: 0.28 });

    // 3 superficial arterial branches arching across the front-right & left gyral crowns
    const artBranches: [number, number][][] = [
      [[-0.12, 0.6], [0.55, 1.15], [1.45, 1.65], [2.45, 2.05]],
      [[-0.08, -0.5], [0.75, -0.15], [1.75, 0.35], [2.75, 0.72]],
      [[-0.38, 1.1], [-1.25, 1.55], [-2.25, 1.85], [-2.95, 2.15]],
    ];
    for (const br of artBranches) {
      const curve = new THREE.CatmullRomCurve3(br.map(([bx, bz]) => samplePial(bx, bz, 0.04)));
      arteryGeos.push(new THREE.TubeGeometry(curve, 24, 0.036, 7, false));
      this.boldPaths.push({ curve, speed: 0.34 });
    }

    // Superficial pial vein (deep burgundy-plum) running alongside the sulcus + draining tributary
    const mainVeinPts: THREE.Vector3[] = [];
    for (let k = 0; k <= 12; k++) {
      const z = -2.55 + (k / 12) * 5.05;
      const sx = -0.35 + 0.34 * Math.sin(z * 0.58 + 0.4) - 0.14 * Math.cos(z * 1.15) - 0.16;
      mainVeinPts.push(samplePial(sx, z, 0.06));
    }
    veinGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(mainVeinPts), 36, 0.068, 8, false));
    const veinTrib = new THREE.CatmullRomCurve3([
      samplePial(2.4, -1.65, 0.042),
      samplePial(1.3, -1.25, 0.045),
      samplePial(0.4, -0.95, 0.048),
      samplePial(-0.35, -0.82, 0.055),
    ]);
    veinGeos.push(new THREE.TubeGeometry(veinTrib, 20, 0.040, 7, false));

    // Vertical Penetrating Arterioles plunging down right along the front (+Z) & right (+X) cutaway faces
    // into Layer IV capillary loops, wrapped at entry by translucent Virchow-Robin perivascular cuffs!
    const penSites: [number, number, number, number][] = [
      // [x, z, depth, outwardNudgeAxis: 0 = +Z front face, 1 = +X right face]
      [-2.10, SLAB_D * 0.5 + 0.015, 1.52, 0],
      [-0.95, SLAB_D * 0.5 + 0.015, 1.38, 0],
      [0.65, SLAB_D * 0.5 + 0.015, 1.62, 0],
      [1.75, SLAB_D * 0.5 + 0.015, 1.55, 0],
      [2.58, SLAB_D * 0.5 + 0.015, 1.44, 0],
      [SLAB_W * 0.5 + 0.015, 1.65, 1.56, 1],
      [SLAB_W * 0.5 + 0.015, 0.45, 1.64, 1],
      [SLAB_W * 0.5 + 0.015, -0.85, 1.48, 1],
      [SLAB_W * 0.5 + 0.015, -1.95, 1.40, 1],
    ];
    for (const [px, pz, pDepth, face] of penSites) {
      const yTop = gyrusHeight(Math.min(SLAB_W * 0.5, px), Math.min(SLAB_D * 0.5, pz));
      const p0 = new THREE.Vector3(px, yTop + 0.03, pz);
      const p1 = new THREE.Vector3(px + (face === 0 ? 0.05 : 0), yTop - pDepth * 0.42, pz + (face === 1 ? 0.05 : 0));
      const p2 = new THREE.Vector3(px - (face === 0 ? 0.04 : 0), yTop - pDepth * 0.85, pz - (face === 1 ? 0.04 : 0));
      const p3 = new THREE.Vector3(px + (face === 0 ? 0.03 : 0), yTop - pDepth, pz + (face === 1 ? 0.03 : 0));
      const pCurve = new THREE.CatmullRomCurve3([p0, p1, p2, p3]);
      arteryGeos.push(new THREE.TubeGeometry(pCurve, 16, 0.022, 6, false));
      this.boldPaths.push({ curve: pCurve, speed: 0.46 });

      // Virchow-Robin perivascular CSF cuff at upper entry (Layer I-II) + Glymphatic CSF influx stream
      const cuffCurve = new THREE.CatmullRomCurve3([p0, p1]);
      perivascGeos.push(new THREE.TubeGeometry(cuffCurve, 8, 0.046, 7, false));
      this.csfPaths.push({ curve: cuffCurve, speed: 0.24, spread: 0.024 });

      // Deep Layer IV horizontal capillary plexus loops fanning laterally from each penetrating arteriole
      for (const sgn of [-1, 1]) {
        const capY = yTop - pDepth * (0.68 + 0.14 * rand());
        const cPts =
          face === 0
            ? [
                new THREE.Vector3(px, capY, pz),
                new THREE.Vector3(px + sgn * 0.24, capY - 0.06, pz + 0.012),
                new THREE.Vector3(px + sgn * 0.46, capY + 0.04, pz + 0.008),
              ]
            : [
                new THREE.Vector3(px, capY, pz),
                new THREE.Vector3(px + 0.012, capY - 0.06, pz + sgn * 0.24),
                new THREE.Vector3(px + 0.008, capY + 0.04, pz + sgn * 0.46),
              ];
        arteryGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cPts), 10, 0.011, 5, false));
      }
    }

    const arteryMat = new THREE.MeshPhysicalMaterial({
      color: '#b51d2b',
      emissive: '#450910',
      emissiveIntensity: 0.28,
      roughness: 0.24,
      clearcoat: 0.9,
    });
    const veinMat = new THREE.MeshPhysicalMaterial({
      color: '#3f1c45',
      emissive: '#1a0a28',
      emissiveIntensity: 0.20,
      roughness: 0.26,
      clearcoat: 0.85,
    });
    const perivascMat = new THREE.MeshBasicMaterial({
      color: '#7dd3fc',
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });

    this.scene.add(new THREE.Mesh(mergeClean(arteryGeos), arteryMat));
    this.scene.add(new THREE.Mesh(mergeClean(veinGeos), veinMat));
    const perivascMesh = new THREE.Mesh(mergeClean(perivascGeos), perivascMat);
    perivascMesh.renderOrder = 5;
    this.scene.add(perivascMesh);

    // 5. Embedded 3D Micro-Column Pyramidal Neurons in Relief along Front-Right Gyral Face
    // Gives an unmistakable physical bridge from 1 cm slab -> 1 mm cortical column!
    const pyrGeo = new THREE.ConeGeometry(0.052, 0.145, 7);
    this.microSomaMat = new THREE.MeshPhysicalMaterial({
      color: '#7dd3fc',
      emissive: '#38bdf8',
      emissiveIntensity: 0.65,
      roughness: 0.3,
      transparent: true,
      opacity: 0.9,
    });
    const microCount = 46;
    const microSomas = new THREE.InstancedMesh(pyrGeo, this.microSomaMat, microCount);
    const neuriteGeos: THREE.BufferGeometry[] = [];

    for (let i = 0; i < microCount; i++) {
      const onFront = i < 28;
      const x = onFront ? 0.35 + rand() * 2.55 : SLAB_W * 0.5 + 0.025;
      const z = onFront ? SLAB_D * 0.5 + 0.025 : -1.8 + rand() * 3.8;
      const yTop = gyrusHeight(Math.min(SLAB_W * 0.5, x), Math.min(SLAB_D * 0.5, z));
      // Distribute across Layers II/III and V
      const inL5 = i % 3 === 0;
      const depthFrac = inL5 ? 0.58 + rand() * 0.20 : 0.18 + rand() * 0.24;
      const sy = yTop - depthFrac * 1.95;
      const scale = inL5 ? 1.32 : 0.86;

      dummy.position.set(x, sy, z);
      dummy.rotation.set(0, rand() * Math.PI, 0);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      microSomas.setMatrixAt(i, dummy.matrix);

      // Rising apical dendrite up toward Layer I + descending axon toward subcortical white matter
      const apicalTop = yTop - 0.14;
      const apCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x, sy + 0.04, z),
        new THREE.Vector3(x + (onFront ? (rand() - 0.5) * 0.06 : 0.01), (sy + apicalTop) * 0.5, z + (onFront ? 0.01 : (rand() - 0.5) * 0.06)),
        new THREE.Vector3(x, apicalTop, z),
      ]);
      neuriteGeos.push(new THREE.TubeGeometry(apCurve, 6, 0.0085 * scale, 4, false));
      if (inL5) {
        const axCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(x, sy - 0.05, z),
          new THREE.Vector3(x, Math.max(SLAB_BOT + 0.12, sy - 0.85), z),
        ]);
        neuriteGeos.push(new THREE.TubeGeometry(axCurve, 5, 0.007, 4, false));
      }
    }
    microSomas.instanceMatrix.needsUpdate = true;
    this.microNeuriteMat = new THREE.MeshBasicMaterial({
      color: '#93c5fd',
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.scene.add(microSomas);
    this.scene.add(new THREE.Mesh(mergeClean(neuriteGeos), this.microNeuriteMat));

    // 6. Live BOLD / Erythrocyte Blood Flow Pulses streaming through Pial & Penetrating Arteries
    const boldCount = 128;
    this.boldPos = new Float32Array(boldCount * 3);
    this.boldAlpha = new Float32Array(boldCount);
    this.boldSeed = new Float32Array(boldCount * 2); // [pathIdx, phase]
    for (let i = 0; i < boldCount; i++) {
      this.boldSeed[i * 2] = i % this.boldPaths.length;
      this.boldSeed[i * 2 + 1] = rand();
    }
    const boldGeo = new THREE.BufferGeometry();
    boldGeo.setAttribute('position', new THREE.BufferAttribute(this.boldPos, 3));
    boldGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.boldAlpha, 1));
    this.boldMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color('#ff6b6b') },
        uAccent: { value: this.secondary },
        uPixelRatio: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        uniform float uPixelRatio;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(12.0 * uPixelRatio * (10.0 / max(-mv.z, 1.0)), 2.5, 22.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec3 uAccent;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float core = smoothstep(0.48, 0.04, d);
          float hot = smoothstep(0.24, 0.0, d);
          float a = core * vAlpha;
          if (a < 0.005) discard;
          vec3 col = mix(uColor, uAccent, hot * 0.55);
          gl_FragColor = vec4(col * a, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.boldPoints = new THREE.Points(boldGeo, this.boldMat);
    this.boldPoints.renderOrder = 10;
    this.boldPoints.frustumCulled = false;
    this.scene.add(this.boldPoints);

    // 7. Subarachnoid & Perivascular Glymphatic CSF Flow Droplets (weaving across Arachnoid Trabeculae & diving into Virchow-Robin spaces)
    const subArachOffsets = [-0.55, -0.18, 0.16, 0.52, -1.35];
    for (let sIdx = 0; sIdx < subArachOffsets.length; sIdx++) {
      const xOff = subArachOffsets[sIdx];
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 10; k++) {
        const z = -2.45 + (k / 10) * 3.75;
        const sulcX = -0.35 + 0.34 * Math.sin(z * 0.58 + 0.4) - 0.14 * Math.cos(z * 1.15);
        const x = THREE.MathUtils.clamp(sulcX + xOff, -2.95, 1.48);
        const yBot = gyrusHeight(x, z) + 0.04;
        const yTop = 1.98 - 0.032 * (x * x * 0.42 + z * z * 0.48) - 0.14 * sulcusFactor(x, z) + 0.38;
        const yMid = THREE.MathUtils.lerp(yBot, yTop, 0.38 + 0.22 * ((sIdx + k) % 2));
        pts.push(new THREE.Vector3(x, yMid, z));
      }
      this.csfPaths.push({ curve: new THREE.CatmullRomCurve3(pts), speed: 0.16 + sIdx * 0.015, spread: 0.08 });
    }

    const csfCount = 148;
    this.csfPos = new Float32Array(csfCount * 3);
    this.csfAlpha = new Float32Array(csfCount);
    this.csfSeed = new Float32Array(csfCount * 4); // [pathIdx, phase, jitterX, jitterY]
    for (let i = 0; i < csfCount; i++) {
      const pIdx = i % this.csfPaths.length;
      const sp = this.csfPaths[pIdx].spread;
      this.csfSeed[i * 4] = pIdx;
      this.csfSeed[i * 4 + 1] = rand();
      this.csfSeed[i * 4 + 2] = (rand() - 0.5) * sp;
      this.csfSeed[i * 4 + 3] = (rand() - 0.5) * sp * 0.65;
    }
    const csfGeo = new THREE.BufferGeometry();
    csfGeo.setAttribute('position', new THREE.BufferAttribute(this.csfPos, 3));
    csfGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.csfAlpha, 1));
    this.csfMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color('#22d3ee') },
        uHighlight: { value: new THREE.Color('#cffafe') },
        uPixelRatio: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        uniform float uPixelRatio;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(14.5 * uPixelRatio * (10.0 / max(-mv.z, 1.0)), 2.5, 24.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec3 uHighlight;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float core = smoothstep(0.48, 0.04, d);
          float hot = smoothstep(0.22, 0.0, d);
          float a = core * vAlpha;
          if (a < 0.005) discard;
          vec3 col = mix(uColor, uHighlight, hot * 0.65);
          gl_FragColor = vec4(col * a, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.csfPoints = new THREE.Points(csfGeo, this.csfMat);
    this.csfPoints.renderOrder = 10.5;
    this.csfPoints.frustumCulled = false;
    this.scene.add(this.csfPoints);

    // 3D Pulsing Zoom-Target Portal Frame highlighting the 1 mm Cortical Micro-Column on the front cutaway wall
    this.portalRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.022, 10, 36),
      new THREE.MeshBasicMaterial({
        color: '#fde047',
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.portalRing.position.set(2.05, 0.35, 2.65);
    this.portalRing.renderOrder = 12;
    this.scene.add(this.portalRing);
  }

  private readonly portalRing: THREE.Mesh;

  public configure(ctx: MicroContext): void {
    this.primary.set(ctx.primary);
    this.secondary.set(ctx.secondary);
    this.wallMat.uniforms.uPrimary.value.copy(this.primary);
    this.wallMat.uniforms.uSecondary.value.copy(this.secondary);

    // Region-adaptive cortical cytoarchitecture!
    const rid = ctx.regionId ?? '';
    if (rid === 'v1') this.regionKind = 1;
    else if (rid === 'm1') this.regionKind = 2;
    else if (rid === 'hippocampus') this.regionKind = 3;
    else this.regionKind = 0;
    this.wallMat.uniforms.uRegionKind.value = this.regionKind;

    this.microSomaMat.color.copy(this.primary).lerp(new THREE.Color('#ffffff'), 0.25);
    this.microSomaMat.emissive.copy(this.primary);
    this.microNeuriteMat.color.copy(this.primary).lerp(new THREE.Color('#e8c47a'), 0.35);
    this.boldMat.uniforms.uAccent.value.copy(this.secondary);
  }

  private readonly tmpPt = new THREE.Vector3();

  public update(dt: number, motionScale: number, pixelRatio: number): void {
    this.elapsed += dt * (0.35 + 0.65 * motionScale);
    this.wallMat.uniforms.uTime.value = this.elapsed;
    this.boldMat.uniforms.uPixelRatio.value = pixelRatio;
    this.csfMat.uniforms.uPixelRatio.value = pixelRatio;

    const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 3.0);
    this.portalRing.scale.setScalar(0.94 + 0.14 * pulse);
    (this.portalRing.material as THREE.MeshBasicMaterial).opacity = 0.42 + 0.38 * pulse;

    const count = this.boldAlpha.length;
    for (let i = 0; i < count; i++) {
      const pIdx = this.boldSeed[i * 2];
      const phase = this.boldSeed[i * 2 + 1];
      const vp = this.boldPaths[pIdx];
      const u = (this.elapsed * vp.speed + phase) % 1;
      vp.curve.getPointAt(u, this.tmpPt);
      this.boldPos[i * 3] = this.tmpPt.x;
      this.boldPos[i * 3 + 1] = this.tmpPt.y;
      this.boldPos[i * 3 + 2] = this.tmpPt.z;
      this.boldAlpha[i] = Math.sin(u * Math.PI) * 0.9;
    }
    (this.boldPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.boldPoints.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;

    // Pulsatile Subarachnoid & Virchow-Robin Glymphatic CSF flow (~1.12 Hz cardiac pulse)
    const csfTotal = this.csfAlpha.length;
    const cardiacOmega = Math.PI * 2 * 1.12;
    for (let i = 0; i < csfTotal; i++) {
      const pIdx = this.csfSeed[i * 4];
      const phase = this.csfSeed[i * 4 + 1];
      const jx = this.csfSeed[i * 4 + 2];
      const jy = this.csfSeed[i * 4 + 3];
      const cp = this.csfPaths[pIdx];
      const pulsatile = 0.022 * Math.sin(this.elapsed * cardiacOmega - phase * 4.0);
      let u = (this.elapsed * cp.speed + phase + pulsatile) % 1;
      if (u < 0) u += 1;
      cp.curve.getPointAt(u, this.tmpPt);
      this.csfPos[i * 3] = this.tmpPt.x + jx;
      this.csfPos[i * 3 + 1] = this.tmpPt.y + jy;
      this.csfPos[i * 3 + 2] = this.tmpPt.z + jx * 0.5;
      this.csfAlpha[i] = Math.sin(u * Math.PI) * (0.72 + 0.24 * Math.sin(this.elapsed * cardiacOmega));
    }
    (this.csfPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.csfPoints.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }

  public labels(): MicroLabel[] {
    const layerTag =
      this.regionKind === 1
        ? 'L4 겐나리 선 (V1 줄무늬)'
        : this.regionKind === 2
          ? 'L5 거대 Betz 피라미드 (M1)'
          : this.regionKind === 3
            ? '3층 해마 피질 (CA 피라미드층)'
            : '피질 6층 (Layer I–VI)';
    return [
      { text: '경막 (Dura Mater)', position: new THREE.Vector3(-1.45, 2.92, -1.15) },
      { text: '지주막하 CSF 흐름 · 섬유주', position: new THREE.Vector3(0.45, 2.38, 0.35) },
      { text: '연막 · 표면 동맥', position: new THREE.Vector3(1.55, 2.02, 1.45) },
      { text: '관통 세동맥 · 글림프 혈관주위공간', position: new THREE.Vector3(0.68, 1.02, 2.65) },
      { text: layerTag, position: new THREE.Vector3(3.18, 0.52, 0.35) },
      { text: '피질하 백질 (U-섬유)', position: new THREE.Vector3(-0.35, -1.42, 2.65) },
    ];
  }
}
