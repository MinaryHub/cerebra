import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CorticalSlabModel } from './CorticalSlab';
import { NeurovascularUnitModel } from './NeurovascularUnit';
import { SynapticNanodomainModel } from './SynapticNanodomain';
import { DnaChromatinModel } from './DnaChromatin';

/**
 * Microscopic levels below the whole-brain view ("powers of ten"):
 *
 *  level 1 — CorticalSlabModel: a ~1 cm gyral cutaway block with 3-layer meninges (Dura,
 *            Arachnoid + CSF Trabeculae, Pia), penetrating arterioles, 6-layer cytoarchitecture,
 *            subcortical white-matter U-fibers, and embedded relief micro-columns.
 *  level 2 — NeuronNetwork: a ~1 mm 6-layer cortical column. Sculpted pyramidal neurons (with cell
 *            nuclei, dendritic spines, myelinated axons & Nodes of Ranvier), multipolar inhibitory
 *            interneurons, 3D cortical capillary bed with BOLD flow, thalamocortical afferents,
 *            and region-adaptive cytoarchitecture (V1 Line of Gennari, M1 Giant Betz cells).
 *  level 3 — NeurovascularUnitModel: a ~100 µm neuro-glial-vascular unit. Central pyramidal neuron
 *            with visible nucleus/nucleolus/Nissl ER/Golgi/mitochondria, AIS ignition & Nodes of
 *            Ranvier saltatory conduction, oligodendrocyte myelinating arms, astrocyte Ca²⁺ wave
 *            to BBB perivascular endfeet, microglia surveillance, and cutaway capillary with RBCs.
 *  level 4 — SynapseModel: a single ~1 µm tripartite chemical synapse replaying one transmission:
 *            action potential → voltage-gated Ca²⁺ rosette opening & influx → SNARE zippering &
 *            omega-pore vesicle fusion → cleft diffusion & pentameric receptor docking/opening →
 *            postsynaptic ion / 2nd-messenger cascade + EPSP wave down spine & dendrite →
 *            transporter reuptake, astrocyte clearance, & clathrin-coated vesicle endocytosis.
 *  level 5 — SynapticNanodomainModel: a ~10 nm molecular cryo-EM cutaway across the 20 nm cleft:
 *            dual-leaflet phospholipid bilayers, rotary V-ATPase/VGLUT, 4-helix SNARE zippering +
 *            Synaptotagmin-1, Ca_v2.1 + RIM tether, Neurexin–Neuroligin bridge, AMPA & Mg²⁺-gated
 *            NMDA receptors, PSD-95/Shank/F-Actin scaffold, and blooming 12-mer CaMKII holoenzyme.
 *  level 6 — DnaChromatinModel: a ~2 nm genomic B-DNA double helix & histone octamer nucleosome
 *            inside the neuron nucleus: PO₄³⁻ phosphates, pentagonal 2'-deoxyribose sugars, 5'↔3'
 *            antiparallel strands, A=T (2 H-bonds) & G≡C (3 H-bonds) purine/pyrimidine base pairs,
 *            true 2.2 nm Major & 1.2 nm Minor Grooves, acetylated histone tails, and p-CREB + mRNA.
 *
 * All six are ordinary three.js scenes rendered by BrainScene's composer in place of the brain.
 */

export type NtKind = 'excitatory' | 'inhibitory' | 'metabotropic';

export interface MicroContext {
  /** Selected region ID (drives region-adaptive cytoarchitecture such as V1 Gennari / M1 Betz). */
  regionId?: string;
  /** Region shown (for the column's character / colours). */
  regionName: string;
  primary: string;
  secondary: string;
  /** Korean neurotransmitter name (e.g. 글루탐산, GABA, 도파민, 아세틸콜린) for molecular labels. */
  ntName?: string;
  /** Neurotransmitter colour, its postsynaptic ion / messenger colour and receptor kind. */
  ntColor: string;
  ionColor: string;
  ntKind: NtKind;
}

export interface MicroLabel {
  text: string;
  position: THREE.Vector3;
}

/** Interactive 3D zoom-target portal pin anchoring a sub-structure to a deeper magnification level. */
export interface MicroPortal {
  text: string;
  targetLevel: number;
  position: THREE.Vector3;
  diveTarget: THREE.Vector3;
}

/** Synaptic transmission timeline (seconds within one replay cycle). */
export const SYNAPSE_STAGES: [number, number][] = [
  [0.0, 1.0], // action potential arrives
  [1.0, 1.8], // Ca²⁺ channels open
  [1.8, 2.8], // vesicle fusion & release
  [2.6, 4.0], // diffusion & receptor binding
  [3.6, 5.0], // ion influx / second messengers → postsynaptic potential
  [5.0, 6.6], // reuptake, degradation, vesicle recycling
];
const SYNAPSE_CYCLE = 7.0;

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function glowTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.58)');
  g.addColorStop(0.65, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

function ringTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.24, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.52, 'rgba(255,255,255,1)');
  g.addColorStop(0.74, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

/** Soft round additive points (particles, ions, neurotransmitter molecules). */
function pointsMaterial(size: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uSize: { value: size }, uPixelRatio: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      attribute vec3 aColor;
      uniform float uSize;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        vAlpha = aAlpha;
        vColor = aColor;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(uSize * uPixelRatio * (300.0 / max(-mv.z, 0.5)), 1.5, 42.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float core = smoothstep(0.48, 0.04, d);
        float hot = smoothstep(0.22, 0.0, d);
        float a = core * vAlpha;
        if (a < 0.003) discard;
        vec3 c = mix(vColor, vec3(1.0), hot * 0.45);
        gl_FragColor = vec4(c * a, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

class ParticleSet {
  public readonly points: THREE.Points;
  public readonly pos: Float32Array;
  public readonly vel: Float32Array;
  public readonly alpha: Float32Array;
  public readonly color: Float32Array;
  private readonly geo: THREE.BufferGeometry;
  public readonly count: number;

  constructor(count: number, size: number) {
    this.count = count;
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.alpha = new Float32Array(count);
    this.color = new Float32Array(count * 3);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3));
    this.points = new THREE.Points(this.geo, pointsMaterial(size));
    this.points.frustumCulled = false;
  }

  public setAllColor(c: THREE.Color): void {
    for (let i = 0; i < this.count; i++) this.color.set([c.r, c.g, c.b], i * 3);
    (this.geo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
  }

  public commit(pixelRatio: number): void {
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    (this.points.material as THREE.ShaderMaterial).uniforms.uPixelRatio.value = pixelRatio;
  }
}

/** Dark, softly lit backdrop sphere with drifting extracellular haze colour (NaN-safe). */
function backdrop(top: string, bottom: string): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTop: { value: new THREE.Color(top) }, uBottom: { value: new THREE.Color(bottom) } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 uTop; uniform vec3 uBottom; varying vec3 vDir;
      void main(){ vec3 c = mix(uBottom, uTop, smoothstep(-0.8, 0.9, vDir.y)); gl_FragColor = vec4(pow(max(c, vec3(0.0001)), vec3(2.2)), 1.0); }`,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(80, 32, 16), mat);
  m.renderOrder = -10;
  m.frustumCulled = false;
  return m;
}

/** Sculpted pyramidal soma profile (tapered apical neck + broad pyramid base + axon hillock). */
function createPyramidalSomaGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.001, -0.30), // axon hillock exit
    new THREE.Vector2(0.065, -0.25),
    new THREE.Vector2(0.165, -0.17),
    new THREE.Vector2(0.235, -0.07), // wide basal pyramid skirt
    new THREE.Vector2(0.215, 0.05),
    new THREE.Vector2(0.155, 0.17),
    new THREE.Vector2(0.095, 0.28),
    new THREE.Vector2(0.052, 0.38),  // apical dendrite root neck
    new THREE.Vector2(0.001, 0.42),
  ];
  const geo = new THREE.LatheGeometry(pts, 20);
  // Subtle triangular prism fluting characteristic of cortical pyramidal somata
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const flute = 1.0 + 0.09 * Math.cos(a * 3.0) * Math.max(0, 1 - Math.abs(y) * 2.5);
    pos.setXYZ(i, x * flute, y, z * flute);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted multipolar stellate interneuron soma with radiating root cones. */
function createInterneuronSomaGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.17, 3);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, y, z) || 1;
    const nx = x / r;
    const ny = y / r;
    const nz = z / r;
    const star = 1.0 + 0.14 * Math.sin(nx * 5.2) * Math.sin(ny * 5.2) * Math.sin(nz * 5.2);
    pos.setXYZ(i, x * star, y * star, z * star);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Smooth Fresnel membrane shader for translucent cellular somata & myelin sheaths. */
function cellShellMaterial(opacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: opacity } },
    vertexShader: /* glsl */ `
      varying vec3 vColor;
      varying float vFres;
      varying float vNdotL;
      void main() {
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #else
          vColor = vec3(1.0);
        #endif
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        mat3 instN = mat3(modelViewMatrix * instanceMatrix);
        vec3 n = instN * normal;
        n = n / max(length(n), 1e-5);
        vec3 vDir = -mv.xyz / max(length(mv.xyz), 1e-5);
        vFres = pow(max(1.0 - abs(dot(n, vDir)), 1e-4), 1.6);
        vNdotL = max(dot(n, normalize(vec3(0.45, 0.7, 0.55))), 0.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vFres;
      varying float vNdotL;
      void main() {
        vec3 col = vColor * (0.42 + 0.45 * vNdotL + 0.95 * vFres);
        float a = clamp(uOpacity * (0.34 + 0.66 * vFres), 0.0, 0.96);
        gl_FragColor = vec4(col, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/* =====================================================================
   Level 1 — Cortical microcircuit (~1 mm)
   ===================================================================== */

interface Connection {
  curve: THREE.CatmullRomCurve3;
  target: number;
  bouton: number;
  isMyelinated: boolean;
}

interface Neuron {
  pos: THREE.Vector3;
  kind: 'pyr' | 'int';
  act: number; // visual glow, decays
  waveT: number; // 0..1.4 backpropagating dendritic wave cursor
  v: number; // integrated membrane potential
  refractory: number;
  outs: Connection[];
  sites: THREE.Vector3[]; // dendritic points available for incoming synapses
}

const AP_TRAIL = 5;

interface Pulse {
  conn: Connection;
  source: number;
  t: number;
  head: THREE.Sprite;
  trail: THREE.Sprite[];
}

interface ArrivalRing {
  sprite: THREE.Sprite;
  age: number; // < 0 = idle
  maxScale: number;
}

const MAX_NEURONS = 64;

export class NeuronNetwork {
  public readonly scene = new THREE.Scene();
  private readonly neurons: Neuron[] = [];
  private readonly pyrIndices: number[] = [];
  private readonly intIndices: number[] = [];
  private readonly pyrYaws: number[] = [];
  private readonly dendriteMat: THREE.ShaderMaterial;
  private readonly axonMat: THREE.ShaderMaterial;
  private readonly pyrSomas: THREE.InstancedMesh;
  private readonly intSomas: THREE.InstancedMesh;
  private readonly nuclei: THREE.InstancedMesh;
  private readonly spines: THREE.InstancedMesh;
  private readonly myelin: THREE.InstancedMesh;
  private readonly ranvierNodes: THREE.InstancedMesh;
  private readonly l4RingMat: THREE.MeshBasicMaterial;
  private readonly gennariBandMat: THREE.MeshBasicMaterial;
  private readonly thalamoMat: THREE.MeshBasicMaterial;
  private readonly capCurves: THREE.CatmullRomCurve3[] = [];
  private readonly capPulses: ParticleSet;
  private readonly capPhase: Float32Array;
  private readonly halos: THREE.Sprite[] = [];
  private readonly boutons: THREE.InstancedMesh;
  private boutonFlash: Float32Array;
  private boutonInhib: Uint8Array;
  private readonly pulseSpritePool: THREE.Sprite[] = [];
  private readonly pulses: Pulse[] = [];
  private readonly arrivalRings: ArrivalRing[] = [];
  private readonly haze: ParticleSet;
  private readonly primary = new THREE.Color();
  private readonly secondary = new THREE.Color();
  private readonly inhibColor = new THREE.Color('#a78bfa');
  private readonly whiteColor = new THREE.Color('#ffffff');
  private readonly tmpColor = new THREE.Color();
  private readonly tmpColor2 = new THREE.Color();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpPt = new THREE.Vector3();
  private readonly tmpM = new THREE.Matrix4();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpS = new THREE.Vector3(1, 1, 1);
  private volley = 0;
  private elapsed = 0;
  private regionId = '';
  private readonly rand = seeded(424242);
  private myelinLabelPos = new THREE.Vector3(0, -1, 0);
  private spineLabelPos = new THREE.Vector3(0, 2, 0);
  private capLabelPos = new THREE.Vector3(2.8, 0.3, 1.3);

  constructor() {
    this.scene.add(backdrop('#0b1630', '#03050b'));
    this.scene.fog = new THREE.FogExp2('#050912', 0.032);
    const glow = glowTexture();
    const ringTex = ringTexture();
    const rand = this.rand;

    // Explicit 6-layer cortical laminar rings (L1, L2/3, L4, L5, L6, White Matter boundary)
    const layerMat = new THREE.MeshBasicMaterial({
      color: '#5b82bf',
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    for (const ly of [4.35, 2.7, -1.15, -3.15, -4.3]) {
      const lr = new THREE.Mesh(new THREE.RingGeometry(4.15, 4.22, 72), layerMat);
      lr.rotation.x = Math.PI / 2;
      lr.position.y = ly;
      this.scene.add(lr);
    }
    // Dedicated Layer IV ring & myelinated horizontal band (highlights V1 Line of Gennari)
    this.l4RingMat = new THREE.MeshBasicMaterial({
      color: '#7dd3fc',
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const l4Ring = new THREE.Mesh(new THREE.RingGeometry(4.08, 4.24, 72), this.l4RingMat);
    l4Ring.rotation.x = Math.PI / 2;
    l4Ring.position.y = 0.85;
    this.scene.add(l4Ring);

    this.gennariBandMat = new THREE.MeshBasicMaterial({
      color: '#fde68a',
      transparent: true,
      opacity: 0.04,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const gennariBand = new THREE.Mesh(new THREE.CylinderGeometry(4.12, 4.12, 0.56, 64, 1, true), this.gennariBandMat);
    gennariBand.position.y = 0.85;
    this.scene.add(gennariBand);

    // --- Neurons: layered pyramidal cells (L2/3, L5, L6) + multipolar interneurons ---
    const disk = () => {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * 3.8;
      return [Math.cos(a) * r, Math.sin(a) * r];
    };
    const layers: [number, number, number][] = [
      [18, 1.6, 3.6],
      [14, -1.6, 0.4],
      [8, -3.8, -2.6],
    ];
    for (const [n, y0, y1] of layers) {
      for (let i = 0; i < n; i++) {
        const [x, z] = disk();
        this.pyrIndices.push(this.neurons.length);
        this.neurons.push(this.newNeuron(new THREE.Vector3(x, y0 + rand() * (y1 - y0), z), 'pyr'));
      }
    }
    for (let i = 0; i < 14; i++) {
      const [x, z] = disk();
      this.intIndices.push(this.neurons.length);
      this.neurons.push(this.newNeuron(new THREE.Vector3(x, -3.5 + rand() * 7, z), 'int'));
    }

    // --- Dendritic trees + dendritic spine anchor collection ---
    const dendriteGeos: THREE.BufferGeometry[] = [];
    const spineAnchors: { pos: THREE.Vector3; dir: THREE.Vector3 }[] = [];
    this.neurons.forEach((nrn, idx) => {
      if (nrn.kind === 'pyr') {
        const apicalLen = Math.max(1.25, (5.2 - nrn.pos.y) * 0.43);
        this.growTree(nrn, idx, nrn.pos.clone().add(new THREE.Vector3(0, 0.34, 0)), new THREE.Vector3(0, 1, 0), apicalLen, 0.072, 3, dendriteGeos, 0, spineAnchors);
        for (let b = 0; b < 5; b++) {
          const a = (b / 5) * Math.PI * 2 + rand();
          const dir = new THREE.Vector3(Math.cos(a), -0.25 - rand() * 0.4, Math.sin(a));
          this.growTree(nrn, idx, nrn.pos.clone().add(new THREE.Vector3(0, -0.06, 0)), dir, 1.0 + rand() * 0.42, 0.044, 2, dendriteGeos, 0, spineAnchors);
        }
      } else {
        for (let b = 0; b < 6; b++) {
          const dir = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1);
          this.growTree(nrn, idx, nrn.pos.clone(), dir, 0.82 + rand() * 0.32, 0.036, 2, dendriteGeos, 0, spineAnchors);
        }
      }
    });
    this.dendriteMat = this.neuriteMaterial(1.0);
    const dendrites = new THREE.Mesh(mergeGeometries(dendriteGeos), this.dendriteMat);
    dendrites.frustumCulled = false;
    this.scene.add(dendrites);

    // --- Mushroom-shaped Dendritic Spines budding along pyramidal dendrites ---
    const spineGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.008, 0.0),
        new THREE.Vector2(0.011, 0.045),
        new THREE.Vector2(0.032, 0.075),
        new THREE.Vector2(0.028, 0.10),
        new THREE.Vector2(0.001, 0.11),
      ],
      8
    );
    const maxSpines = Math.min(420, spineAnchors.length);
    this.spines = new THREE.InstancedMesh(
      spineGeo,
      new THREE.MeshBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false }),
      maxSpines
    );
    const stepSp = Math.max(1, Math.floor(spineAnchors.length / maxSpines));
    const q = new THREE.Quaternion();
    const sVec = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < maxSpines; i++) {
      const sp = spineAnchors[(i * stepSp) % spineAnchors.length];
      q.setFromUnitVectors(this.tmpUp, sp.dir);
      const sc = 0.75 + rand() * 0.55;
      sVec.set(sc, sc, sc);
      this.tmpM.compose(sp.pos, q, sVec);
      this.spines.setMatrixAt(i, this.tmpM);
      if (i === Math.floor(maxSpines * 0.2)) this.spineLabelPos.copy(sp.pos);
    }
    this.scene.add(this.spines);

    // --- Axons, Myelin Sheaths, Nodes of Ranvier, & Synaptic Boutons ---
    const axonGeos: THREE.BufferGeometry[] = [];
    const myelinTransforms: { pos: THREE.Vector3; tan: THREE.Vector3; len: number }[] = [];
    const nodePositions: THREE.Vector3[] = [];
    let boutonCount = 0;
    const near = (i: number, k: number) =>
      this.neurons
        .map((n, j) => ({ j, d: n.pos.distanceTo(this.neurons[i].pos) }))
        .filter((e) => e.j !== i)
        .sort((a, b) => a.d - b.d)
        .slice(0, k)
        .map((e) => e.j);

    this.neurons.forEach((nrn, idx) => {
      const candidates = near(idx, nrn.kind === 'pyr' ? 9 : 6);
      const targets = candidates.sort(() => rand() - 0.5).slice(0, 3);
      for (const t of targets) {
        const tgt = this.neurons[t];
        const end =
          nrn.kind === 'pyr'
            ? tgt.sites[Math.floor(rand() * tgt.sites.length)].clone()
            : tgt.pos.clone().add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.45));
        const start = nrn.pos.clone().add(new THREE.Vector3(0, -0.26, 0));
        const drop = nrn.pos.clone().add(new THREE.Vector3(0, nrn.kind === 'pyr' ? -1.05 : -0.4, 0));
        const mid = drop.clone().lerp(end, 0.5).add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.9));
        const curve = new THREE.CatmullRomCurve3([start, drop, mid, end]);
        const g = new THREE.TubeGeometry(curve, 32, 0.017, 5, false);
        this.tagGeometry(g, idx, 32, 5);
        axonGeos.push(g);
        const isMyelinated = nrn.kind === 'pyr' && curve.getLength() > 2.2;
        if (isMyelinated) {
          // Place 4 translucent myelin sheath sleeves separated by glowing Nodes of Ranvier
          const segCount = 4;
          for (let s = 0; s < segCount; s++) {
            const u0 = 0.14 + (s / segCount) * 0.70;
            const uMid = u0 + 0.065;
            const p0 = curve.getPointAt(u0);
            const p1 = curve.getPointAt(Math.min(0.92, u0 + 0.13));
            const pMid = curve.getPointAt(Math.min(0.90, uMid));
            const tan = p1.clone().sub(p0);
            const segLen = tan.length();
            if (segLen > 0.12) {
              myelinTransforms.push({ pos: pMid, tan: tan.normalize(), len: segLen * 0.78 });
              if (s < segCount - 1) {
                nodePositions.push(curve.getPointAt(Math.min(0.92, u0 + 0.155)));
              }
            }
          }
        }
        nrn.outs.push({ curve, target: t, bouton: boutonCount++, isMyelinated });
      }
    });
    this.axonMat = this.neuriteMaterial(0.58);
    const axons = new THREE.Mesh(mergeGeometries(axonGeos), this.axonMat);
    axons.frustumCulled = false;
    this.scene.add(axons);

    // Myelin sheaths (smooth oligodendrocyte sleeves along pyramidal axons)
    this.myelin = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(0.044, 0.82, 5, 10),
      cellShellMaterial(0.32),
      Math.max(1, myelinTransforms.length)
    );
    const myelinCol = new THREE.Color('#a5c8ff');
    myelinTransforms.forEach((mt, i) => {
      q.setFromUnitVectors(this.tmpUp, mt.tan);
      sVec.set(1, mt.len, 1);
      this.tmpM.compose(mt.pos, q, sVec);
      this.myelin.setMatrixAt(i, this.tmpM);
      this.myelin.setColorAt(i, myelinCol);
      if (i === Math.floor(myelinTransforms.length * 0.25)) this.myelinLabelPos.copy(mt.pos);
    });
    this.scene.add(this.myelin);

    // Nodes of Ranvier (tiny bright ionic collars between myelin sheaths)
    this.ranvierNodes = new THREE.InstancedMesh(
      new THREE.TorusGeometry(0.032, 0.011, 6, 12),
      new THREE.MeshBasicMaterial({ color: '#fde68a', transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }),
      Math.max(1, nodePositions.length)
    );
    nodePositions.forEach((np, i) => {
      this.tmpM.makeTranslation(np);
      this.ranvierNodes.setMatrixAt(i, this.tmpM);
    });
    this.scene.add(this.ranvierNodes);

    // --- Sculpted Pyramidal Somata, Stellate Interneuron Somata, Inner Nuclei, & Halos ---
    this.pyrSomas = new THREE.InstancedMesh(createPyramidalSomaGeometry(), cellShellMaterial(0.88), this.pyrIndices.length);
    this.intSomas = new THREE.InstancedMesh(createInterneuronSomaGeometry(), cellShellMaterial(0.86), this.intIndices.length);
    this.nuclei = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.082, 14, 10),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
      this.neurons.length
    );
    const m = new THREE.Matrix4();
    let pi = 0;
    let ii = 0;
    this.neurons.forEach((nrn, i) => {
      const yaw = (rand() - 0.5) * Math.PI * 2;
      q.setFromAxisAngle(this.tmpUp, yaw);
      sVec.set(1, 1, 1);
      m.compose(nrn.pos, q, sVec);
      if (nrn.kind === 'pyr') {
        this.pyrYaws.push(yaw);
        this.pyrSomas.setMatrixAt(pi, m);
        this.pyrSomas.setColorAt(pi, this.whiteColor);
        pi++;
      } else {
        this.intSomas.setMatrixAt(ii, m);
        this.intSomas.setColorAt(ii, this.whiteColor);
        ii++;
      }
      // Inner luminous nucleus nestled inside each soma
      m.makeTranslation(nrn.pos.x, nrn.pos.y - (nrn.kind === 'pyr' ? 0.02 : 0), nrn.pos.z);
      this.nuclei.setMatrixAt(i, m);
      this.nuclei.setColorAt(i, this.whiteColor);

      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.28 })
      );
      halo.position.copy(nrn.pos);
      halo.scale.setScalar(0.95);
      this.scene.add(halo);
      this.halos.push(halo);
    });
    this.scene.add(this.pyrSomas, this.intSomas, this.nuclei);

    // --- 3D Cortical Capillary Bed (Penetrating Arteriole → Layers III–V Microvascular Plexus → Venule) ---
    const capGeos: THREE.BufferGeometry[] = [];
    const arteriolePts = [
      new THREE.Vector3(3.35, 4.95, 1.35),
      new THREE.Vector3(3.15, 2.85, 1.25),
      new THREE.Vector3(2.95, 0.95, 1.05),
      new THREE.Vector3(2.78, -0.85, 0.92),
      new THREE.Vector3(2.85, -2.95, 1.15),
    ];
    const venulePts = [
      new THREE.Vector3(-3.35, 4.95, -1.25),
      new THREE.Vector3(-3.08, 2.4, -1.15),
      new THREE.Vector3(-2.88, 0.45, -1.05),
      new THREE.Vector3(-2.75, -1.45, -0.95),
      new THREE.Vector3(-2.95, -3.1, -1.1),
    ];
    const artCurve = new THREE.CatmullRomCurve3(arteriolePts);
    const venCurve = new THREE.CatmullRomCurve3(venulePts);
    capGeos.push(new THREE.TubeGeometry(artCurve, 28, 0.075, 8, false));
    capGeos.push(new THREE.TubeGeometry(venCurve, 28, 0.088, 8, false));
    this.capCurves.push(artCurve, venCurve);
    this.capLabelPos.set(2.95, 0.95, 1.05);

    const loopHeights = [2.15, 0.95, -0.35, -1.55];
    loopHeights.forEach((ly, idx) => {
      const side = idx % 2 === 0 ? 1 : -1;
      const c = new THREE.CatmullRomCurve3([
        artCurve.getPointAt(0.2 + idx * 0.2),
        new THREE.Vector3(1.45, ly + 0.22 * side, 1.55 * side),
        new THREE.Vector3(0.05, ly - 0.18 * side, 1.92 * side),
        new THREE.Vector3(-1.55, ly + 0.14 * side, 0.85 * side),
        venCurve.getPointAt(0.22 + idx * 0.2),
      ]);
      capGeos.push(new THREE.TubeGeometry(c, 26, 0.036, 6, false));
      this.capCurves.push(c);
    });
    const capMerged = mergeGeometries(capGeos);
    for (const g of capGeos) g.dispose();
    const capMesh = new THREE.Mesh(
      capMerged,
      new THREE.MeshBasicMaterial({
        color: '#b83b4a',
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    capMesh.frustumCulled = false;
    this.scene.add(capMesh);

    // Erythrocyte / BOLD oxygenated blood-flow pulses gliding along the cortical capillary bed
    const capPulseCount = 48;
    this.capPulses = new ParticleSet(capPulseCount, 0.34);
    this.capPhase = new Float32Array(capPulseCount);
    for (let i = 0; i < capPulseCount; i++) {
      this.capPhase[i] = rand();
      this.capPulses.alpha[i] = 0.78;
    }
    this.capPulses.setAllColor(new THREE.Color('#ff6b6b'));
    this.scene.add(this.capPulses.points);

    // --- Thalamocortical Ascending Input Axons (White Matter → Layer IV Afferent Arbors) ---
    const thalGeos: THREE.BufferGeometry[] = [];
    for (let t = 0; t < 6; t++) {
      const ang = (t / 6) * Math.PI * 2 + 0.35;
      const r0 = 1.15 + (t % 2) * 0.95;
      const x0 = Math.cos(ang) * r0;
      const z0 = Math.sin(ang) * r0;
      const trunk = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x0 * 1.12, -4.65, z0 * 1.12),
        new THREE.Vector3(x0 * 0.92, -2.4, z0 * 0.92),
        new THREE.Vector3(x0 * 1.05, -0.45, z0 * 1.05),
        new THREE.Vector3(x0 * 0.88, 0.88, z0 * 0.88),
      ]);
      thalGeos.push(new THREE.TubeGeometry(trunk, 18, 0.022, 5, false));
      // Horizontal terminal tuft spreading inside Layer IV
      for (const sgn of [-1, 1]) {
        const tipAng = ang + sgn * 0.7;
        const tuft = new THREE.CatmullRomCurve3([
          new THREE.Vector3(x0 * 0.88, 0.88, z0 * 0.88),
          new THREE.Vector3(x0 * 0.88 + Math.cos(tipAng) * 0.55, 0.96, z0 * 0.88 + Math.sin(tipAng) * 0.55),
          new THREE.Vector3(x0 * 0.88 + Math.cos(tipAng) * 1.05, 0.82 + sgn * 0.12, z0 * 0.88 + Math.sin(tipAng) * 1.05),
        ]);
        thalGeos.push(new THREE.TubeGeometry(tuft, 8, 0.013, 4, false));
      }
    }
    const thalMerged = mergeGeometries(thalGeos);
    for (const g of thalGeos) g.dispose();
    this.thalamoMat = new THREE.MeshBasicMaterial({
      color: '#f59e0b',
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const thalamoMesh = new THREE.Mesh(thalMerged, this.thalamoMat);
    thalamoMesh.frustumCulled = false;
    this.scene.add(thalamoMesh);

    // --- Synaptic boutons at every connection end ---
    this.boutons = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.062, 12, 10),
      new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      boutonCount
    );
    this.boutonFlash = new Float32Array(boutonCount);
    this.boutonInhib = new Uint8Array(boutonCount);
    this.neurons.forEach((nrn) =>
      nrn.outs.forEach((c) => {
        m.makeTranslation(c.curve.getPointAt(1));
        this.boutons.setMatrixAt(c.bouton, m);
        this.boutons.setColorAt(c.bouton, this.whiteColor);
        this.boutonInhib[c.bouton] = nrn.kind === 'int' ? 1 : 0;
      })
    );
    this.scene.add(this.boutons);

    // --- Action-potential sprite pool (head + 5-segment comet trail per pulse) ---
    for (let i = 0; i < 360; i++) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      sp.scale.setScalar(0.32);
      sp.visible = false;
      this.scene.add(sp);
      this.pulseSpritePool.push(sp);
    }

    // --- Synaptic arrival shockwave ring pool ---
    for (let i = 0; i < 24; i++) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: ringTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })
      );
      sp.visible = false;
      this.scene.add(sp);
      this.arrivalRings.push({ sprite: sp, age: -1, maxScale: 0.72 });
    }

    // --- Extracellular haze ---
    this.haze = new ParticleSet(700, 0.22);
    for (let i = 0; i < this.haze.count; i++) {
      this.haze.pos.set([(rand() - 0.5) * 16, (rand() - 0.5) * 12, (rand() - 0.5) * 16], i * 3);
      this.haze.alpha[i] = 0.08 + rand() * 0.16;
    }
    this.haze.setAllColor(new THREE.Color('#9fb8e8'));
    this.scene.add(this.haze.points);
  }

  private newNeuron(pos: THREE.Vector3, kind: 'pyr' | 'int'): Neuron {
    return { pos, kind, act: 0, waveT: 2.0, v: 0, refractory: this.rand() * 2, outs: [], sites: [] };
  }

  /** Tag a TubeGeometry with the owning neuron index and normalised distance along the tube. */
  private tagGeometry(g: THREE.BufferGeometry, neuron: number, tubular: number, radial: number, t0 = 0, t1 = 1): void {
    const n = (g.attributes.position as THREE.BufferAttribute).count;
    const idx = new Float32Array(n).fill(neuron);
    const tt = new Float32Array(n);
    for (let i = 0; i <= tubular; i++) tt.fill(t0 + (t1 - t0) * (i / tubular), i * (radial + 1), (i + 1) * (radial + 1));
    g.setAttribute('aNeuron', new THREE.BufferAttribute(idx, 1));
    g.setAttribute('aT', new THREE.BufferAttribute(tt, 1));
    g.deleteAttribute('uv');
  }

  /** Recursive dendritic branching with organic wander, tapering radius, and spine anchor harvesting. */
  private growTree(
    nrn: Neuron,
    idx: number,
    start: THREE.Vector3,
    dir: THREE.Vector3,
    len: number,
    radius: number,
    depth: number,
    out: THREE.BufferGeometry[],
    level = 0,
    spines?: { pos: THREE.Vector3; dir: THREE.Vector3 }[]
  ): void {
    const rand = this.rand;
    const d = dir.clone().normalize();
    const pts = [start.clone()];
    const p = start.clone();
    for (let k = 1; k <= 3; k++) {
      p.addScaledVector(d, len / 3).add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(len * 0.12));
      pts.push(p.clone());
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const g = new THREE.TubeGeometry(curve, 8, Math.max(0.012, radius), 5, false);
    const t0 = level / 4;
    this.tagGeometry(g, idx, 8, 5, t0, t0 + 0.25);
    out.push(g);
    nrn.sites.push(curve.getPointAt(0.6), curve.getPointAt(1));
    if (spines && nrn.kind === 'pyr' && level >= 1) {
      for (const u of [0.35, 0.72]) {
        const spPos = curve.getPointAt(u);
        const tangent = curve.getTangentAt(u);
        const perp = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(tangent).normalize();
        if (perp.lengthSq() > 0.1) spines.push({ pos: spPos, dir: perp });
      }
    }
    if (depth <= 1) return;
    for (let c = 0; c < 2; c++) {
      const axis = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
      const nd = d.clone().applyAxisAngle(axis, 0.45 + rand() * 0.35);
      this.growTree(nrn, idx, p.clone(), nd, len * 0.68, radius * 0.62, depth - 1, out, level + 1, spines);
    }
  }

  /** Luminous neurite shader with true travelling backpropagating action-potential (bAP) waves. */
  private neuriteMaterial(strength: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: {
        uAct: { value: new Float32Array(MAX_NEURONS) },
        uWave: { value: new Float32Array(MAX_NEURONS).fill(2.0) },
        uKind: { value: new Float32Array(MAX_NEURONS) },
        uColA: { value: new THREE.Color('#38bdf8') },
        uColB: { value: new THREE.Color('#a78bfa') },
        uStrength: { value: strength },
      },
      vertexShader: /* glsl */ `
        attribute float aNeuron;
        attribute float aT;
        uniform float uAct[${MAX_NEURONS}];
        uniform float uWave[${MAX_NEURONS}];
        uniform float uKind[${MAX_NEURONS}];
        varying float vAct;
        varying float vWave;
        varying float vKind;
        varying float vT;
        varying float vFres;
        void main() {
          int i = int(aNeuron + 0.5);
          vAct = uAct[i];
          vWave = uWave[i];
          vKind = uKind[i];
          vT = aT;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vec3 n = normalize(normalMatrix * normal);
          vec3 vDir = -mv.xyz / max(length(mv.xyz), 1e-5);
          vFres = pow(max(1.0 - abs(dot(n, vDir)), 1e-4), 1.5);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColA;
        uniform vec3 uColB;
        uniform float uStrength;
        varying float vAct;
        varying float vWave;
        varying float vKind;
        varying float vT;
        varying float vFres;
        void main() {
          vec3 base = mix(uColA, uColB, vKind);
          float taper = 1.0 - vT * 0.52;
          // Travelling backpropagating action potential band along dendritic arbor (safe squaring)
          float wd = (vT - vWave) / 0.16;
          float bap = exp(-(wd * wd)) * smoothstep(1.35, 0.95, vWave);
          vec3 hot = mix(base, vec3(1.0), 0.58);
          vec3 col = base * (0.28 + 0.9 * vFres) * taper + hot * (vAct * 1.15 + bap * 1.45);
          float a = uStrength * clamp((0.30 + 0.58 * vFres) * taper + vAct * 0.55 + bap * 0.72, 0.0, 1.0);
          gl_FragColor = vec4(col * a, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  }

  public configure(ctx: MicroContext): void {
    this.regionId = ctx.regionId ?? '';
    this.primary.set(ctx.primary);
    this.secondary.set(ctx.secondary);
    for (const mat of [this.dendriteMat, this.axonMat]) {
      mat.uniforms.uColA.value.copy(this.primary);
      mat.uniforms.uColB.value.copy(this.inhibColor);
      const kinds = mat.uniforms.uKind.value as Float32Array;
      this.neurons.forEach((n, i) => (kinds[i] = n.kind === 'int' ? 1 : 0));
    }
    (this.spines.material as THREE.MeshBasicMaterial).color.copy(this.primary).lerp(this.whiteColor, 0.3);

    // Region-adaptive cortical micro-anatomy (V1 Line of Gennari, M1 Giant Betz cells, Hippocampus CA)
    const isV1 = this.regionId === 'v1';
    const isM1 = this.regionId === 'm1';
    const isHippo = this.regionId === 'hippocampus';

    this.l4RingMat.color.set(isV1 ? '#fde68a' : isHippo ? '#fbbf24' : '#7dd3fc');
    this.l4RingMat.opacity = isV1 ? 0.42 : isM1 ? 0.11 : 0.22;
    this.gennariBandMat.color.set(isV1 ? '#fef08a' : isHippo ? '#f59e0b' : '#7dd3fc');
    this.gennariBandMat.opacity = isV1 ? 0.18 : isHippo ? 0.08 : isM1 ? 0.015 : 0.035;

    // Rescale Layer V pyramidal somata for M1 Giant Betz cells (1.44×) or Hippocampus CA band (1.14×)
    for (let pi = 0; pi < this.pyrIndices.length; pi++) {
      const nrn = this.neurons[this.pyrIndices[pi]];
      const isL5 = nrn.pos.y >= -1.7 && nrn.pos.y <= 0.5;
      const sc = isM1 && isL5 ? 1.44 : isHippo && isL5 ? 1.16 : 1.0;
      this.tmpQ.setFromAxisAngle(this.tmpUp, this.pyrYaws[pi]);
      this.tmpS.set(sc, sc, sc);
      this.tmpM.compose(nrn.pos, this.tmpQ, this.tmpS);
      this.pyrSomas.setMatrixAt(pi, this.tmpM);
    }
    this.pyrSomas.instanceMatrix.needsUpdate = true;
  }

  private acquireSprite(): THREE.Sprite | null {
    return this.pulseSpritePool.find((s) => !s.visible) ?? null;
  }

  private spawnArrivalRing(pos: THREE.Vector3, isInhib: boolean): void {
    const slot = this.arrivalRings.find((r) => r.age < 0);
    if (!slot) return;
    slot.age = 0;
    slot.maxScale = isInhib ? 0.62 : 0.78;
    slot.sprite.position.copy(pos);
    const mat = slot.sprite.material as THREE.SpriteMaterial;
    mat.color.copy(isInhib ? this.inhibColor : this.secondary).lerp(this.whiteColor, 0.45);
    mat.opacity = 0.95;
    slot.sprite.scale.setScalar(0.12);
    slot.sprite.visible = true;
  }

  private fire(i: number): void {
    const n = this.neurons[i];
    n.act = 1;
    n.waveT = 0; // kick off backpropagating dendritic wave from soma outward!
    n.v = 0;
    n.refractory = 0.9;
    const isInhib = n.kind === 'int';
    for (const conn of n.outs) {
      const head = this.acquireSprite();
      if (!head) break;
      head.visible = true;
      const headMat = head.material as THREE.SpriteMaterial;
      headMat.color.copy(isInhib ? this.inhibColor : this.primary).lerp(this.whiteColor, 0.62);
      headMat.opacity = 1.0;

      const trail: THREE.Sprite[] = [];
      for (let tr = 0; tr < AP_TRAIL; tr++) {
        const ts = this.acquireSprite();
        if (!ts) break;
        ts.visible = true;
        const tm = ts.material as THREE.SpriteMaterial;
        tm.color.copy(isInhib ? this.inhibColor : this.primary).lerp(this.whiteColor, 0.25);
        tm.opacity = 0;
        trail.push(ts);
      }
      this.pulses.push({ conn, source: i, t: 0, head, trail });
    }
  }

  public update(dt: number, motion: number, pixelRatio: number): void {
    const rand = this.rand;
    this.elapsed += dt;

    // Periodic thalamic / sensory volley into upper layers (travelling cortical cascade)
    this.volley -= dt;
    if (this.volley <= 0) {
      this.volley = 2.2;
      for (let k = 0; k < 4; k++) {
        const i = Math.floor(rand() * 18);
        if (this.neurons[i].refractory <= 0) this.fire(i);
      }
    }
    let avgAct = 0;
    this.neurons.forEach((n, i) => {
      n.act *= Math.exp(-dt * 2.5);
      n.waveT = Math.min(2.0, n.waveT + dt * 2.1);
      n.v *= Math.exp(-dt * 1.8);
      n.refractory -= dt;
      avgAct += n.act;
      const rate = n.kind === 'pyr' ? 0.11 : 0.17;
      if (n.refractory <= 0 && rand() < rate * dt) this.fire(i);
    });
    avgAct /= Math.max(1, this.neurons.length);

    // Action potentials travelling down axons with comet tails & saltatory Node-of-Ranvier boosts
    for (let k = this.pulses.length - 1; k >= 0; k--) {
      const p = this.pulses[k];
      const speed = p.conn.isMyelinated ? 1.55 : 1.15;
      p.t += dt * speed;
      if (p.t >= 1) {
        p.head.visible = false;
        for (const ts of p.trail) ts.visible = false;
        this.pulses.splice(k, 1);
        this.boutonFlash[p.conn.bouton] = 1;
        const src = this.neurons[p.source];
        const tgt = this.neurons[p.conn.target];
        this.spawnArrivalRing(p.conn.curve.getPointAt(1), src.kind === 'int');
        tgt.v += src.kind === 'pyr' ? 0.44 : -0.62;
        tgt.act = Math.max(tgt.act, src.kind === 'pyr' ? 0.28 : 0.12);
        if (tgt.v > 0.78 && tgt.refractory <= 0) this.fire(p.conn.target);
        continue;
      }
      p.conn.curve.getPointAt(p.t, p.head.position);
      // Saltatory flash pulse when crossing a Node of Ranvier on myelinated axons
      const nodeFlash = p.conn.isMyelinated ? 0.5 + 0.5 * Math.sin(p.t * 25.0) : 0.3;
      p.head.scale.setScalar(0.26 + 0.12 * Math.sin(p.t * Math.PI) + 0.08 * nodeFlash);
      for (let tr = 0; tr < p.trail.length; tr++) {
        const tt = p.t - (tr + 1) * 0.032;
        const sp = p.trail[tr];
        if (tt <= 0) {
          sp.visible = false;
        } else {
          sp.visible = true;
          p.conn.curve.getPointAt(tt, sp.position);
          const frac = 1 - (tr + 1) / (AP_TRAIL + 1);
          sp.scale.setScalar(0.24 * frac);
          (sp.material as THREE.SpriteMaterial).opacity = 0.68 * frac * frac;
        }
      }
    }

    // Expanding synaptic arrival shockwave rings
    for (const r of this.arrivalRings) {
      if (r.age < 0) continue;
      r.age += dt * 1.9;
      if (r.age >= 1) {
        r.age = -1;
        r.sprite.visible = false;
        continue;
      }
      const ease = 1 - (1 - r.age) * (1 - r.age);
      r.sprite.scale.setScalar(0.12 + ease * r.maxScale);
      (r.sprite.material as THREE.SpriteMaterial).opacity = (1 - r.age) * (1 - r.age) * 0.85;
    }

    // Push neural activity & bAP waves to GPU (zero per-frame allocations!)
    const acts = this.dendriteMat.uniforms.uAct.value as Float32Array;
    const waves = this.dendriteMat.uniforms.uWave.value as Float32Array;
    this.neurons.forEach((n, i) => {
      acts[i] = n.act;
      waves[i] = n.waveT;
    });
    (this.axonMat.uniforms.uAct.value as Float32Array).set(acts);
    (this.axonMat.uniforms.uWave.value as Float32Array).set(waves);

    let pi = 0;
    let ii = 0;
    this.neurons.forEach((n, i) => {
      this.tmpColor.copy(n.kind === 'pyr' ? this.primary : this.inhibColor);
      this.tmpColor2.copy(this.tmpColor).multiplyScalar(0.58 + 1.55 * n.act).lerp(this.whiteColor, n.act * 0.52);
      if (n.kind === 'pyr') {
        this.pyrSomas.setColorAt(pi++, this.tmpColor2);
      } else {
        this.intSomas.setColorAt(ii++, this.tmpColor2);
      }
      // Nucleus glows warmly in core when neuron integrates input or fires
      this.tmpColor2.copy(this.tmpColor).lerp(this.whiteColor, 0.45 + 0.5 * n.act).multiplyScalar(0.75 + 1.2 * n.act);
      this.nuclei.setColorAt(i, this.tmpColor2);

      const halo = this.halos[i];
      (halo.material as THREE.SpriteMaterial).color.copy(this.tmpColor);
      (halo.material as THREE.SpriteMaterial).opacity = 0.20 + 0.72 * n.act;
      halo.scale.setScalar(0.85 + 1.45 * n.act);
    });
    this.pyrSomas.instanceColor!.needsUpdate = true;
    this.intSomas.instanceColor!.needsUpdate = true;
    this.nuclei.instanceColor!.needsUpdate = true;

    for (let b = 0; b < this.boutonFlash.length; b++) {
      this.boutonFlash[b] *= Math.exp(-dt * 4.2);
      const baseC = this.boutonInhib[b] ? this.inhibColor : this.secondary;
      this.tmpColor.copy(baseC).multiplyScalar(0.5 + 2.1 * this.boutonFlash[b]).lerp(this.whiteColor, this.boutonFlash[b] * 0.4);
      this.boutons.setColorAt(b, this.tmpColor);
    }
    this.boutons.instanceColor!.needsUpdate = true;

    // Subtle breath pulse on Nodes of Ranvier & thalamocortical afferents
    (this.ranvierNodes.material as THREE.MeshBasicMaterial).opacity = 0.58 + 0.22 * Math.sin(this.elapsed * 2.2);
    this.thalamoMat.opacity = 0.18 + 0.14 * Math.max(0, Math.sin(this.elapsed * 2.8)) + avgAct * 0.18;

    // Neurovascular coupling: erythrocyte / BOLD oxygen pulses flow faster when firing rises
    const flowRate = (0.16 + avgAct * 0.42) * (0.35 + 0.65 * motion);
    const nCurves = this.capCurves.length;
    for (let i = 0; i < this.capPulses.count; i++) {
      const cIdx = i % nCurves;
      const u = (this.capPhase[i] + this.elapsed * flowRate) % 1;
      this.capCurves[cIdx].getPointAt(u, this.tmpPt);
      this.capPulses.pos.set([this.tmpPt.x, this.tmpPt.y, this.tmpPt.z], i * 3);
      this.capPulses.alpha[i] = Math.sin(u * Math.PI) * (0.55 + avgAct * 0.45);
    }
    this.capPulses.commit(pixelRatio);

    // Drifting extracellular haze
    for (let i = 0; i < this.haze.count; i++) {
      this.haze.pos[i * 3 + 1] += dt * 0.05 * motion;
      if (this.haze.pos[i * 3 + 1] > 6) this.haze.pos[i * 3 + 1] = -6;
    }
    this.haze.commit(pixelRatio);
  }

  public labels(): MicroLabel[] {
    const pyrL23 = this.neurons.find((n) => n.kind === 'pyr' && n.pos.y > 2)!;
    const pyrL5 = this.neurons.find((n) => n.kind === 'pyr' && n.pos.y >= -1.6 && n.pos.y <= 0.2) ?? this.neurons[20];
    const int = this.neurons.find((n) => n.kind === 'int')!;
    const l4Text =
      this.regionId === 'v1'
        ? 'L4 겐나리 선 (시상 입력층)'
        : this.regionId === 'hippocampus'
          ? 'CA 피라미드 층'
          : 'L4 시상 입력층';
    const l5Text = this.regionId === 'm1' ? 'L5 거대 Betz 세포 (운동 출력)' : 'L5 출력 피라미드';
    return [
      { text: 'L2/3 피라미드 뉴런 (흥분성)', position: pyrL23.pos.clone() },
      { text: l4Text, position: new THREE.Vector3(-3.2, 0.85, 2.2) },
      { text: l5Text, position: pyrL5.pos.clone() },
      { text: '피질 모세혈관망 (BOLD)', position: this.capLabelPos.clone() },
      { text: '사이 뉴런 (억제성)', position: int.pos.clone() },
      { text: '수초 · 랑비에 결절', position: this.myelinLabelPos.clone() },
      { text: '수상돌기 가시', position: this.spineLabelPos.clone() },
    ];
  }

  /** Central pyramidal neuron anchor used as the 3D zoom-target portal into Level 3 (100 µm). */
  public heroPortalPos(): THREE.Vector3 {
    const hero =
      this.neurons.find(
        (n) => n.kind === 'pyr' && n.pos.y > 0.3 && n.pos.y < 2.2 && Math.hypot(n.pos.x, n.pos.z) < 2.4
      ) ?? this.neurons[6];
    return hero.pos.clone();
  }
}

/* =====================================================================
   Level 3 — Tripartite Chemical Synapse (~1 µm)
   ===================================================================== */

/** Phospholipid bilayer membrane shader with NaN-safe Fresnel, subtle micro-shimmer, and dual depolarization waves. */
function membraneMaterial(color: string, opacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uGlow: { value: new THREE.Color('#ffffff') },
      uWaveY: { value: -100 },
      uPostWaveY: { value: -100 },
      uPost: { value: 0 },
      uTime: { value: 0 },
      uOpacity: { value: opacity },
    },
    vertexShader: /* glsl */ `
      varying float vFres;
      varying float vY;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vY = wp.y;
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vec3 n = normalize(normalMatrix * normal);
        vec3 vDir = -mv.xyz / max(length(mv.xyz), 1e-5);
        float f = clamp(1.0 - abs(dot(n, vDir)), 0.0, 1.0);
        vFres = f * f;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uGlow;
      uniform float uWaveY;
      uniform float uPostWaveY;
      uniform float uPost;
      uniform float uTime;
      uniform float uOpacity;
      varying float vFres;
      varying float vY;
      varying vec3 vWorldPos;
      void main() {
        // Presynaptic action potential wave & postsynaptic EPSP wave (pure squaring — zero NaN risk!)
        float wd = (vY - uWaveY) / 0.62;
        float wave = exp(-(wd * wd));
        // Postsynaptic depolarization sweeps down spine neck then spreads bilaterally along dendrite (|x|)
        float postCoord = vY < -3.0 ? -3.0 - abs(vWorldPos.x) * 0.55 : vY;
        float pwd = (postCoord - uPostWaveY) / 0.72;
        float postWave = exp(-(pwd * pwd)) * smoothstep(-9.0, -7.0, uPostWaveY);
        // Subtle organic phospholipid bilayer texture
        float lipid = 0.5 + 0.5 * sin(vWorldPos.x * 16.0 + uTime * 0.4) * sin(vWorldPos.y * 16.0 - uTime * 0.3) * sin(vWorldPos.z * 16.0);
        float rim = vFres * (0.88 + 0.24 * lipid);
        vec3 col = uColor * (0.34 + 0.96 * rim) + uGlow * (wave * 1.45 + postWave * 1.15 + uPost * 0.72);
        float a = uOpacity * (0.17 + 0.83 * rim) + wave * 0.36 + postWave * 0.28 + uPost * 0.22;
        gl_FragColor = vec4(col, clamp(a, 0.0, 0.94));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** Hollow Fresnel lipid vesicle material so each synaptic vesicle looks like a translucent membrane sphere with cargo. */
function vesicleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 vColor;
      varying float vFres;
      void main() {
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #else
          vColor = vec3(1.0);
        #endif
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        mat3 nMat = mat3(modelViewMatrix * instanceMatrix);
        vec3 n = nMat * normal;
        n = n / max(length(n), 1e-5);
        vec3 vDir = -mv.xyz / max(length(mv.xyz), 1e-5);
        vFres = pow(max(1.0 - abs(dot(n, vDir)), 1e-4), 1.5);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vFres;
      void main() {
        // Bright glowing lipid rim + warm core representing packed neurotransmitter cargo
        vec3 col = mix(vColor * 0.85, vec3(1.0, 0.98, 0.94), vFres * 0.55);
        float a = clamp(0.28 + 0.68 * vFres, 0.0, 0.92);
        gl_FragColor = vec4(col, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/** Builds a sculpted 5-subunit pentameric ligand-gated receptor complex (AMPA/NMDA/GABA calyx + pore). */
function createReceptorGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Transmembrane pore barrel
  const barrel = new THREE.CylinderGeometry(0.052, 0.068, 0.19, 10);
  barrel.translate(0, -0.02, 0);
  parts.push(barrel);
  // 5 cleft-facing extracellular ligand-binding subunit petals forming a chalice/calyx
  for (let s = 0; s < 5; s++) {
    const a = (s / 5) * Math.PI * 2;
    const petal = new THREE.CapsuleGeometry(0.024, 0.075, 4, 6);
    petal.rotateZ(0.32);
    petal.rotateY(a);
    petal.translate(Math.cos(a) * 0.048, 0.095, Math.sin(a) * 0.048);
    parts.push(petal);
  }
  const merged = mergeGeometries(parts);
  merged.computeVertexNormals();
  return merged;
}

/** Builds a sculpted 4-subunit voltage-gated Ca²⁺ channel rosette with central pore. */
function createCaChannelGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let s = 0; s < 4; s++) {
    const a = (s / 4) * Math.PI * 2;
    const sub = new THREE.CapsuleGeometry(0.036, 0.16, 4, 8);
    sub.translate(Math.cos(a) * 0.052, 0, Math.sin(a) * 0.052);
    parts.push(sub);
  }
  const collar = new THREE.TorusGeometry(0.058, 0.018, 6, 14);
  collar.rotateX(Math.PI / 2);
  collar.translate(0, -0.08, 0);
  parts.push(collar);
  const merged = mergeGeometries(parts);
  merged.computeVertexNormals();
  return merged;
}

/** Builds a sculpted presynaptic reuptake transporter funnel (DAT / SERT / EAAT). */
function createTransporterGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.052, -0.11),
    new THREE.Vector2(0.076, -0.04),
    new THREE.Vector2(0.056, 0.02),
    new THREE.Vector2(0.082, 0.11),
    new THREE.Vector2(0.058, 0.11),
    new THREE.Vector2(0.032, 0.0),
    new THREE.Vector2(0.046, -0.11),
  ];
  const geo = new THREE.LatheGeometry(pts, 14);
  geo.computeVertexNormals();
  return geo;
}

/** Builds an internal sinusoidal mitochondrial cristae ribbon inside the outer capsule. */
function createCristaeGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 28; i++) {
    const u = i / 28;
    const y = (u - 0.5) * 0.68;
    const zig = Math.sin(u * Math.PI * 10) * 0.115;
    const zOff = Math.cos(u * Math.PI * 5) * 0.055;
    pts.push(new THREE.Vector3(zig, y, zOff));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, 0.024, 6, false);
}

export class SynapseModel {
  public readonly scene = new THREE.Scene();
  private time = 0;
  private stage = -1;
  private readonly preMats: THREE.ShaderMaterial[] = [];
  private readonly postMats: THREE.ShaderMaterial[] = [];
  private readonly cristaeMats: THREE.MeshBasicMaterial[] = [];
  private readonly vesicles: THREE.InstancedMesh;
  private readonly vesicleHome: THREE.Vector3[] = [];
  private readonly docked: number[] = [];
  private readonly snareRings: THREE.Mesh[] = [];
  private readonly fusionPores: THREE.Mesh[] = [];
  private readonly endoBuds: THREE.Mesh[] = [];
  private readonly endoPos: THREE.Vector3[] = [];
  private readonly receptors: THREE.InstancedMesh;
  private readonly receptorPos: THREE.Vector3[] = [];
  private readonly receptorGlow: Float32Array;
  private readonly channels: THREE.InstancedMesh;
  private readonly channelPos: THREE.Vector3[] = [];
  private readonly transporters: THREE.InstancedMesh;
  private readonly transporterPos: THREE.Vector3[] = [];
  private readonly actinMat: THREE.MeshBasicMaterial;
  private readonly astroMat: THREE.ShaderMaterial;
  private readonly nt: ParticleSet;
  private readonly ntTarget: Int32Array;
  private readonly ca: ParticleSet;
  private readonly ions: ParticleSet;
  private readonly ntColor = new THREE.Color();
  private readonly ionColor = new THREE.Color();
  private readonly whiteColor = new THREE.Color('#ffffff');
  private readonly goldColor = new THREE.Color('#fde047');
  private readonly recBaseColor = new THREE.Color('#3b6f60');
  private readonly tmpColor = new THREE.Color();
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly m4 = new THREE.Matrix4();
  private kind: NtKind = 'excitatory';
  private readonly rand = seeded(777);
  private readonly onStage: (i: number) => void;

  constructor(onStage: (i: number) => void) {
    this.onStage = onStage;
    this.scene.add(backdrop('#0d1f2c', '#03070b'));
    this.scene.fog = new THREE.FogExp2('#040a10', 0.036);
    const rand = this.rand;

    // 1. Presynaptic axon terminal (bouton) with sculpted active zone + axon shaft + internal microtubules
    const preMat = membraneMaterial('#7fb8ff', 0.50);
    const preFill = membraneMaterial('#2a4a7a', 0.12);
    this.preMats.push(preMat, preFill);
    const bouton = new THREE.SphereGeometry(1.7, 64, 48);
    const bp = bouton.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < bp.count; i++) {
      let y = bp.getY(i);
      if (y < -1.0) y = -1.0 - (y + 1.0) * 0.12; // flattened active zone facing the cleft
      bp.setY(i, y * 0.85);
    }
    bouton.computeVertexNormals();
    const boutonMesh = new THREE.Mesh(bouton, preMat);
    boutonMesh.position.set(0, 1.25, 0);
    this.scene.add(boutonMesh);

    const shaft = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.6, 8, -0.4),
          new THREE.Vector3(0.2, 5, 0),
          new THREE.Vector3(0, 2.6, 0),
        ]),
        40,
        0.42,
        18,
        false
      ),
      preMat
    );
    this.scene.add(shaft);

    // Presynaptic cytoskeleton microtubules guiding vesicles down the axon into the terminal
    const mtMat = new THREE.MeshBasicMaterial({
      color: '#6ea8fe',
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let m = 0; m < 5; m++) {
      const ang = (m / 5) * Math.PI * 2;
      const rx = Math.cos(ang) * 0.16;
      const rz = Math.sin(ang) * 0.16;
      const mtCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.6 + rx, 7.8, -0.4 + rz),
        new THREE.Vector3(0.2 + rx * 1.1, 4.9, rz * 1.1),
        new THREE.Vector3(rx * 2.2, 2.4, rz * 2.2),
        new THREE.Vector3(rx * 4.2, 1.15, rz * 4.2),
      ]);
      this.scene.add(new THREE.Mesh(new THREE.TubeGeometry(mtCurve, 32, 0.016, 6, false), mtMat));
    }

    // Active zone protein grid (Bassoon/RIM hexagonal scaffold disc on presynaptic release face)
    const azRing = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.88, 6, 3),
      new THREE.MeshBasicMaterial({
        color: '#93c5fd',
        wireframe: true,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    azRing.rotation.x = Math.PI / 2;
    azRing.position.set(0, 0.36, 0);
    this.scene.add(azRing);

    // 2. Sculpted Mitochondria with glowing internal sinusoidal Cristae (ATP bio-energy)
    const mitoOuterMat = new THREE.MeshPhysicalMaterial({
      color: '#f0a35c',
      emissive: '#7a3d12',
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.36,
      roughness: 0.35,
      clearcoat: 0.5,
      depthWrite: false,
    });
    const cristaeGeo = createCristaeGeometry();
    for (const [x, y, z, r] of [
      [-0.74, 1.92, 0.22, 0.58],
      [0.64, 2.12, -0.48, -0.42],
    ]) {
      const mGroup = new THREE.Group();
      mGroup.position.set(x, y, z);
      mGroup.rotation.z = r;
      mGroup.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.72, 10, 18), mitoOuterMat));
      const cMat = new THREE.MeshBasicMaterial({
        color: '#fdba74',
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.cristaeMats.push(cMat);
      mGroup.add(new THREE.Mesh(cristaeGeo, cMat));
      this.scene.add(mGroup);
    }

    // 3. Synaptic Vesicles (44 hollow Fresnel lipid spheres: 6 docked + 38 reserve)
    //    + SNARE zipper collars + Omega Exocytosis Fusion Pores + Clathrin Endocytosis Buds
    this.vesicles = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 20, 16), vesicleMaterial(), 44);
    for (let i = 0; i < 44; i++) {
      let p: THREE.Vector3;
      if (i < 6) {
        const a = (i / 6) * Math.PI * 2;
        p = new THREE.Vector3(Math.cos(a) * 0.46, 0.60, Math.sin(a) * 0.46);
        this.docked.push(i);
      } else {
        do {
          p = new THREE.Vector3((rand() - 0.5) * 2.4, 0.82 + rand() * 1.4, (rand() - 0.5) * 2.4);
        } while (p.length() > 2.6 || Math.hypot(p.x, p.z) > 1.24);
      }
      this.vesicleHome.push(p);
    }
    this.scene.add(this.vesicles);

    // SNARE protein zipper coils & Omega exocytosis fusion pores at each of the 6 docked active-zone sites
    const snareGeo = new THREE.TorusGeometry(0.115, 0.016, 8, 20);
    snareGeo.rotateX(Math.PI / 2);
    const poreGeo = new THREE.TorusGeometry(0.085, 0.022, 8, 20);
    poreGeo.rotateX(Math.PI / 2);
    for (const idx of this.docked) {
      const vp = this.vesicleHome[idx];
      const snare = new THREE.Mesh(
        snareGeo,
        new THREE.MeshBasicMaterial({ color: '#fef08a', transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      snare.position.set(vp.x, 0.43, vp.z);
      this.scene.add(snare);
      this.snareRings.push(snare);

      const pore = new THREE.Mesh(
        poreGeo,
        new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      pore.position.set(vp.x, 0.34, vp.z);
      this.scene.add(pore);
      this.fusionPores.push(pore);
    }

    // Clathrin-coated endocytosis recycling buds at the peri-active lateral rim (stage 6)
    const endoGeo = new THREE.IcosahedronGeometry(0.11, 1);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const ep = new THREE.Vector3(Math.cos(a) * 1.18, 0.52, Math.sin(a) * 1.18);
      this.endoPos.push(ep);
      const bud = new THREE.Mesh(
        endoGeo,
        new THREE.MeshBasicMaterial({
          color: '#7dd3fc',
          wireframe: true,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      bud.position.copy(ep);
      this.scene.add(bud);
      this.endoBuds.push(bud);
    }

    // 4. Sculpted 4-Subunit Voltage-Gated Ca²⁺ Channel Rosettes (6×) on the active zone
    this.channels = new THREE.InstancedMesh(
      createCaChannelGeometry(),
      new THREE.MeshBasicMaterial({ color: '#facc15', transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }),
      6
    );
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      const p = new THREE.Vector3(Math.cos(a) * 0.94, 0.42, Math.sin(a) * 0.94);
      this.channelPos.push(p);
      this.m4.makeTranslation(p);
      this.channels.setMatrixAt(i, this.m4);
      this.channels.setColorAt(i, this.goldColor);
    }
    this.scene.add(this.channels);

    // 5. Visible Sculpted Presynaptic Reuptake Transporters (6× DAT/SERT/EAAT funnels around lateral bouton rim)
    this.transporters = new THREE.InstancedMesh(
      createTransporterGeometry(),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }),
      6
    );
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.25;
      const p = new THREE.Vector3(Math.cos(a) * 1.46, 0.76, Math.sin(a) * 1.46);
      this.transporterPos.push(p);
      const outward = new THREE.Vector3(Math.cos(a), -0.45, Math.sin(a)).normalize();
      this.tmpQ.setFromUnitVectors(up, outward);
      this.m4.compose(p, this.tmpQ, new THREE.Vector3(1, 1, 1));
      this.transporters.setMatrixAt(i, this.m4);
      this.transporters.setColorAt(i, new THREE.Color('#38bdf8'));
    }
    this.scene.add(this.transporters);

    // 6. Postsynaptic Dendritic Spine (head + neck) on parent dendrite shaft + F-Actin Cytoskeleton
    const postMat = membraneMaterial('#7cf0c8', 0.45);
    this.postMats.push(postMat);
    const head = new THREE.SphereGeometry(1.36, 64, 40);
    const hp = head.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < hp.count; i++) {
      let y = hp.getY(i);
      if (y > 0.95) y = 0.95 + (y - 0.95) * 0.12; // flattened postsynaptic face
      hp.setY(i, y * 0.72);
    }
    head.computeVertexNormals();
    const headMesh = new THREE.Mesh(head, postMat);
    headMesh.position.set(0, -0.96, 0);
    this.scene.add(headMesh);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.46, 1.65, 24, 1, true), postMat);
    neck.position.set(0, -2.4, 0);
    this.scene.add(neck);

    const dendrite = new THREE.Mesh(new THREE.CapsuleGeometry(1.0, 9.4, 10, 32), postMat);
    dendrite.rotation.z = Math.PI / 2;
    dendrite.position.set(0, -4.0, 0);
    this.scene.add(dendrite);

    // Postsynaptic F-Actin cytoskeleton filaments branching inside spine head & neck
    this.actinMat = new THREE.MeshBasicMaterial({
      color: '#5eead4',
      transparent: true,
      opacity: 0.25,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let f = 0; f < 10; f++) {
      const ang = (f / 10) * Math.PI * 2;
      const rTop = 0.35 + (f % 3) * 0.22;
      const ac = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(ang) * rTop, -0.42, Math.sin(ang) * rTop),
        new THREE.Vector3(Math.cos(ang + 0.3) * rTop * 0.65, -1.05, Math.sin(ang + 0.3) * rTop * 0.65),
        new THREE.Vector3(Math.cos(ang + 0.6) * 0.18, -2.15, Math.sin(ang + 0.6) * 0.18),
        new THREE.Vector3(Math.cos(ang) * 0.35, -3.55, Math.sin(ang) * 0.35),
      ]);
      this.scene.add(new THREE.Mesh(new THREE.TubeGeometry(ac, 24, 0.015, 5, false), this.actinMat));
    }

    // 7. Postsynaptic Density (PSD-95 disc + hexagonal protein scaffold) & 28 Sculpted Pentameric Receptors
    const psd = new THREE.Mesh(
      new THREE.CylinderGeometry(0.98, 0.96, 0.055, 44),
      new THREE.MeshBasicMaterial({ color: '#164e3f', transparent: true, opacity: 0.82 })
    );
    psd.position.set(0, -0.33, 0);
    this.scene.add(psd);

    const psdLattice = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.96, 12, 4),
      new THREE.MeshBasicMaterial({
        color: '#5eead4',
        wireframe: true,
        transparent: true,
        opacity: 0.32,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    psdLattice.rotation.x = Math.PI / 2;
    psdLattice.position.set(0, -0.295, 0);
    this.scene.add(psdLattice);

    this.receptors = new THREE.InstancedMesh(
      createReceptorGeometry(),
      new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      28
    );
    this.receptorGlow = new Float32Array(28);
    for (let i = 0; i < 28; i++) {
      const a = i * 2.399963; // golden-angle spiral
      const r = Math.sqrt((i + 0.5) / 28) * 0.88;
      const p = new THREE.Vector3(Math.cos(a) * r, -0.21, Math.sin(a) * r);
      this.receptorPos.push(p);
      this.m4.makeTranslation(p);
      this.receptors.setMatrixAt(i, this.m4);
      this.receptors.setColorAt(i, this.recBaseColor);
    }
    this.scene.add(this.receptors);

    // 8. Perisynaptic Astrocyte Cradle (Tripartite Synapse — ethereal glial leaflet cradling the cleft edge)
    this.astroMat = membraneMaterial('#818cf8', 0.24);
    const astroGeo = new THREE.TorusGeometry(2.05, 0.34, 18, 44, Math.PI * 0.72);
    astroGeo.rotateX(Math.PI / 2);
    astroGeo.rotateY(-Math.PI * 0.86);
    const astroMesh = new THREE.Mesh(astroGeo, this.astroMat);
    astroMesh.position.set(0, 0.04, 0);
    this.scene.add(astroMesh);

    // 9. Multi-species molecular particle systems
    this.nt = new ParticleSet(480, 0.24);
    this.ntTarget = new Int32Array(480);
    this.ca = new ParticleSet(72, 0.18);
    this.ions = new ParticleSet(140, 0.17);
    this.ca.setAllColor(new THREE.Color('#fde047'));
    this.scene.add(this.nt.points, this.ca.points, this.ions.points);

    this.scene.add(new THREE.AmbientLight('#9fb8e8', 0.65));
    const key = new THREE.PointLight('#ffffff', 32, 32);
    key.position.set(4, 6, 6);
    this.scene.add(key);
  }

  public configure(ctx: MicroContext): void {
    this.ntColor.set(ctx.ntColor);
    this.ionColor.set(ctx.ionColor);
    this.kind = ctx.ntKind;
    this.nt.setAllColor(this.ntColor);
    this.ions.setAllColor(this.ionColor);
    for (const m of [...this.preMats, ...this.postMats]) {
      m.uniforms.uGlow.value.copy(this.ntColor).lerp(this.whiteColor, 0.42);
    }
    this.time = 0;
    this.stage = -1;
  }

  /** Jump to the start of a transmission stage. */
  public seekStage(i: number): void {
    this.time = SYNAPSE_STAGES[i][0] + 0.01;
  }

  private stageAt(t: number): number {
    let s = 0;
    for (let i = 0; i < SYNAPSE_STAGES.length; i++) if (t >= SYNAPSE_STAGES[i][0]) s = i;
    return t >= SYNAPSE_STAGES[SYNAPSE_STAGES.length - 1][1] ? SYNAPSE_STAGES.length - 1 : s;
  }

  public update(dt: number, pixelRatio: number): void {
    const prev = this.time;
    this.time = (this.time + dt) % SYNAPSE_CYCLE;
    const t = this.time;
    const wrapped = t < prev;
    const rand = this.rand;
    const phase = (a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));

    const s = this.stageAt(t);
    if (s !== this.stage) {
      this.stage = s;
      this.onStage(s);
    }

    // 1. Presynaptic Action Potential wave + gentle mitochondrial ATP cristae pulse
    const ap = phase(0, 1.05);
    for (const m of this.preMats) {
      m.uniforms.uWaveY.value = t < 1.25 ? 8.0 - ap * 8.4 : -100;
      m.uniforms.uTime.value = t;
    }
    for (let c = 0; c < this.cristaeMats.length; c++) {
      this.cristaeMats[c].opacity = 0.60 + 0.25 * Math.sin(t * 2.8 + c * 1.4);
    }

    // 2. Voltage-gated Ca²⁺ channels physically dilate & Ca²⁺ ions spiral inward toward docked vesicles
    const caOpen = Math.sin(phase(0.95, 2.35) * Math.PI);
    for (let i = 0; i < this.channelPos.length; i++) {
      const ch = this.channelPos[i];
      const scXZ = 1.0 + caOpen * 0.34;
      const scY = 1.0 - caOpen * 0.10;
      this.tmpScale.set(scXZ, scY, scXZ);
      this.m4.compose(ch, this.tmpQ.identity(), this.tmpScale);
      this.channels.setMatrixAt(i, this.m4);
      this.tmpColor.copy(this.goldColor).lerp(this.whiteColor, caOpen * 0.55);
      this.channels.setColorAt(i, this.tmpColor);
    }
    this.channels.instanceMatrix.needsUpdate = true;
    this.channels.instanceColor!.needsUpdate = true;

    const caP = phase(1.0, 2.35);
    for (let i = 0; i < this.ca.count; i++) {
      const ch = this.channelPos[i % this.channelPos.length];
      const dock = this.vesicleHome[this.docked[i % this.docked.length]];
      const k = (i / this.ca.count) * 0.42;
      const local = Math.min(1, Math.max(0, (caP - k) / 0.58));
      const ang = i * 1.7 + local * 5.0;
      const sx = ch.x + (dock.x - ch.x) * local * 0.65 + Math.cos(ang) * 0.07 * (1 - local);
      const sy = 0.04 + local * 0.62;
      const sz = ch.z + (dock.z - ch.z) * local * 0.65 + Math.sin(ang) * 0.07 * (1 - local);
      this.ca.pos.set([sx, sy, sz], i * 3);
      this.ca.alpha[i] = t >= 1.0 && t < 2.6 ? Math.sin(local * Math.PI) * 0.94 : 0;
    }

    // 3. SNARE zippering, Omega Fusion Pore opening, Vesicle exocytosis, & Clathrin endocytosis recycling
    const snareZip = Math.sin(phase(1.45, 2.35) * Math.PI);
    const poreOpen = Math.sin(phase(1.85, 2.85) * Math.PI);
    for (let d = 0; d < this.docked.length; d++) {
      const sr = this.snareRings[d];
      const srScale = 1.0 - snareZip * 0.26;
      sr.scale.set(srScale, 1.0 + snareZip * 0.4, srScale);
      const sm = sr.material as THREE.MeshBasicMaterial;
      sm.opacity = 0.30 + snareZip * 0.68;
      sm.color.copy(this.goldColor).lerp(this.whiteColor, snareZip * 0.6);

      const pr = this.fusionPores[d];
      pr.scale.setScalar(0.35 + poreOpen * 1.25);
      const pm = pr.material as THREE.MeshBasicMaterial;
      pm.opacity = poreOpen * 0.92;
      pm.color.copy(this.ntColor).lerp(this.whiteColor, 0.55);
    }

    const fuse = phase(1.8, 2.4);
    const recycle = phase(5.5, 6.8);
    for (let i = 0; i < this.vesicleHome.length; i++) {
      const home = this.vesicleHome[i];
      const isDocked = i < 6;
      let y = home.y + Math.sin(t * 1.4 + i) * 0.022;
      let sx = 1;
      let sy = 1;
      let visible = 1;
      if (isDocked) {
        if (t >= 1.8 && t < 5.5) {
          y = home.y - fuse * 0.28;
          sx = 1 + fuse * 0.55;
          sy = 1 - fuse * 0.72;
          visible = 1 - phase(2.2, 2.65);
        } else if (t >= 5.5) {
          visible = recycle;
          y = home.y + (1 - recycle) * 0.25;
          sx = sy = 0.35 + 0.65 * recycle;
        }
      }
      this.tmpV.set(home.x, y, home.z);
      this.tmpScale.set(sx * visible + 0.0001, sy * visible + 0.0001, sx * visible + 0.0001);
      this.m4.compose(this.tmpV, this.tmpQ.identity(), this.tmpScale);
      this.vesicles.setMatrixAt(i, this.m4);
      this.tmpColor.copy(this.ntColor).multiplyScalar(isDocked ? 0.95 : 0.78).lerp(this.whiteColor, isDocked ? 0.24 : 0.10);
      this.vesicles.setColorAt(i, this.tmpColor);
    }
    this.vesicles.instanceMatrix.needsUpdate = true;
    this.vesicles.instanceColor!.needsUpdate = true;

    // Clathrin-coated endocytosis buds pinching back into lateral bouton membrane (t = 5.2..6.8)
    const endoP = phase(5.2, 6.8);
    for (let i = 0; i < this.endoBuds.length; i++) {
      const bud = this.endoBuds[i];
      const ep = this.endoPos[i];
      const fade = Math.sin(endoP * Math.PI);
      bud.position.set(ep.x * (1 - endoP * 0.22), ep.y + endoP * 0.58, ep.z * (1 - endoP * 0.22));
      bud.rotation.y = t * 1.6 + i;
      bud.scale.setScalar(0.45 + 0.65 * fade);
      (bud.material as THREE.MeshBasicMaterial).opacity = t >= 5.2 ? fade * 0.78 : 0;
    }

    // 4. Neurotransmitter release from fusion pores → cleft diffusion → receptor docking → transporter reuptake
    if (wrapped || (t >= 1.8 && prev < 1.8)) {
      for (let i = 0; i < this.nt.count; i++) {
        const v = this.vesicleHome[this.docked[i % this.docked.length]];
        this.nt.pos.set([v.x + (rand() - 0.5) * 0.09, 0.33, v.z + (rand() - 0.5) * 0.09], i * 3);
        this.nt.vel.set([(rand() - 0.5) * 1.65, -0.75 - rand() * 0.85, (rand() - 0.5) * 1.65], i * 3);
        this.ntTarget[i] = rand() < 0.52 ? Math.floor(rand() * this.receptorPos.length) : -1;
        this.nt.alpha[i] = 0;
      }
    }
    this.receptorGlow.fill(0);
    for (let i = 0; i < this.nt.count; i++) {
      const j = i * 3;
      if (t < 1.95) {
        this.nt.alpha[i] = 0;
        continue;
      }
      const target = this.ntTarget[i];
      if (t < 5.0) {
        this.nt.pos[j] += this.nt.vel[j] * dt + (rand() - 0.5) * 0.04;
        this.nt.pos[j + 1] += this.nt.vel[j + 1] * dt + (rand() - 0.5) * 0.03;
        this.nt.pos[j + 2] += this.nt.vel[j + 2] * dt + (rand() - 0.5) * 0.04;
        this.nt.vel[j] *= 0.90;
        this.nt.vel[j + 1] *= 0.90;
        this.nt.vel[j + 2] *= 0.90;
        this.nt.pos[j + 1] = Math.min(0.32, Math.max(-0.12, this.nt.pos[j + 1]));
        if (target >= 0 && t > 2.55) {
          const r = this.receptorPos[target];
          const k = Math.min(1, dt * 4.4);
          this.nt.pos[j] += (r.x - this.nt.pos[j]) * k;
          this.nt.pos[j + 1] += (r.y + 0.13 - this.nt.pos[j + 1]) * k;
          this.nt.pos[j + 2] += (r.z - this.nt.pos[j + 2]) * k;
          if (Math.hypot(r.x - this.nt.pos[j], r.z - this.nt.pos[j + 2]) < 0.09) this.receptorGlow[target] += 1;
        }
        this.nt.alpha[i] = Math.min(1, (t - 1.95) * 3.2);
      } else {
        const tr = this.transporterPos[i % this.transporterPos.length];
        const back = phase(5.0, 6.45);
        if (i % 5 === 0) {
          // Enzymatic breakdown / astrocyte clearance drift
          this.nt.pos[j] *= 1 + dt * 0.45;
          this.nt.pos[j + 2] *= 1 + dt * 0.45;
          this.nt.alpha[i] = 1 - back * 1.45;
        } else {
          // Active spiral reuptake into presynaptic transporter funnels
          const k = Math.min(1, dt * 2.1);
          this.nt.pos[j] += (tr.x - this.nt.pos[j]) * k;
          this.nt.pos[j + 1] += (tr.y - this.nt.pos[j + 1]) * k;
          this.nt.pos[j + 2] += (tr.z - this.nt.pos[j + 2]) * k;
          this.nt.alpha[i] = 1 - back;
        }
      }
      this.nt.alpha[i] = Math.max(0, this.nt.alpha[i]);
    }

    // Reuptake transporters & perisynaptic astrocyte gently illuminate during Stage 6 clearance
    const reuptakeGlow = Math.sin(phase(5.0, 6.5) * Math.PI);
    for (let i = 0; i < this.transporterPos.length; i++) {
      this.tmpColor.set('#38bdf8').lerp(this.ntColor, reuptakeGlow * 0.55).lerp(this.whiteColor, reuptakeGlow * 0.35);
      this.transporters.setColorAt(i, this.tmpColor);
    }
    this.transporters.instanceColor!.needsUpdate = true;
    this.astroMat.uniforms.uPost.value = reuptakeGlow * 0.45;
    this.astroMat.uniforms.uTime.value = t;

    // 5. Pentameric receptors physically open (expand calyx) and illuminate while docked
    for (let i = 0; i < this.receptorPos.length; i++) {
      const g = Math.min(1, this.receptorGlow[i] / 3) * (t < 5.2 ? 1 : 0);
      const rp = this.receptorPos[i];
      this.tmpScale.set(1.0 + g * 0.30, 1.0 - g * 0.08, 1.0 + g * 0.30);
      this.m4.compose(rp, this.tmpQ.identity(), this.tmpScale);
      this.receptors.setMatrixAt(i, this.m4);
      this.tmpColor
        .copy(this.recBaseColor)
        .lerp(this.ntColor, 0.32)
        .multiplyScalar(0.65)
        .lerp(this.whiteColor, g * 0.72);
      this.receptors.setColorAt(i, this.tmpColor);
    }
    this.receptors.instanceMatrix.needsUpdate = true;
    this.receptors.instanceColor!.needsUpdate = true;

    // 6. Postsynaptic ion influx (streaming through opened receptors down spine neck & out along dendrite!)
    //    or swirling G-protein/cAMP 2nd-messenger cascade + sweeping EPSP/IPSP depolarization wave
    const ionP = phase(3.55, 5.25);
    for (let i = 0; i < this.ions.count; i++) {
      const r = this.receptorPos[i % this.receptorPos.length];
      const k = (i / this.ions.count) * 0.45;
      const local = Math.min(1, Math.max(0, (ionP - k) / 0.55));
      if (this.kind === 'metabotropic') {
        const ang = t * 2.5 + i * 0.65;
        const rad = 0.25 + (i % 7) * 0.09 * (1 - local * 0.35);
        this.ions.pos.set([Math.cos(ang) * rad, -0.55 - local * 1.45 - (i % 5) * 0.12, Math.sin(ang) * rad], i * 3);
      } else {
        // Stream through receptor → narrow into spine neck → radiate bilaterally along parent dendrite!
        const dirSign = i % 2 === 0 ? 1 : -1;
        if (local < 0.65) {
          const u = local / 0.65;
          const pinch = 1 - u * 0.72;
          this.ions.pos.set([r.x * pinch, -0.02 - u * 3.65, r.z * pinch], i * 3);
        } else {
          const u = (local - 0.65) / 0.35;
          this.ions.pos.set([dirSign * (0.25 + u * 3.8), -3.85 + Math.sin(i * 1.7) * 0.35, Math.cos(i * 1.7) * 0.35], i * 3);
        }
      }
      this.ions.alpha[i] = t >= 3.55 && t < 5.55 ? Math.sin(local * Math.PI) * 0.96 : 0;
    }

    const post = t < 3.7 ? 0 : t < 4.35 ? (t - 3.7) / 0.65 : Math.max(0, 1 - (t - 4.35) / 1.65);
    const postWaveP = phase(3.75, 5.45);
    for (const m of this.postMats) {
      m.uniforms.uPost.value = post * (this.kind === 'inhibitory' ? 0.55 : 1.0);
      m.uniforms.uPostWaveY.value = t >= 3.75 && t < 5.6 ? -0.35 - postWaveP * 5.8 : -100;
      m.uniforms.uGlow.value.copy(this.kind === 'inhibitory' ? this.ionColor : this.ntColor).lerp(this.whiteColor, 0.42);
      m.uniforms.uTime.value = t;
    }
    this.actinMat.opacity = 0.22 + post * 0.42;

    this.nt.commit(pixelRatio);
    this.ca.commit(pixelRatio);
    this.ions.commit(pixelRatio);
  }

  public labels(): MicroLabel[] {
    return [
      { text: '시냅스 전 말단', position: new THREE.Vector3(1.72, 2.55, 0.3) },
      { text: '미토콘드리아 (크리스타)', position: new THREE.Vector3(-1.38, 2.25, 0.35) },
      { text: '시냅스 소포 · SNARE', position: new THREE.Vector3(-1.28, 1.15, 0.55) },
      { text: '재흡수 수송체', position: new THREE.Vector3(1.88, 1.05, 0.35) },
      { text: '성상교세포 (삼자 시냅스)', position: new THREE.Vector3(-2.35, 0.12, 0.0) },
      { text: 'Ca²⁺ 채널 복합체', position: new THREE.Vector3(1.58, 0.28, 0.85) },
      { text: '5량체 수용체 · PSD-95', position: new THREE.Vector3(-1.48, -0.82, 0.55) },
      { text: '시냅스 틈 (~20 nm)', position: new THREE.Vector3(1.65, -0.45, 0.85) },
      { text: '수상돌기 가시 · 액틴', position: new THREE.Vector3(1.48, -1.78, 0.45) },
    ];
  }
}

/** Lazily-built container for all six microscopic scale levels (1 cm → 1 mm → 100 µm → 1 µm → 10 nm → 2 nm). */
export class MicroWorld {
  public readonly slab: CorticalSlabModel;
  public readonly network: NeuronNetwork;
  public readonly unit: NeurovascularUnitModel;
  public readonly synapse: SynapseModel;
  public readonly nano: SynapticNanodomainModel;
  public readonly dna: DnaChromatinModel;

  constructor(onSynapseStage: (i: number) => void) {
    this.slab = new CorticalSlabModel();
    this.network = new NeuronNetwork();
    this.unit = new NeurovascularUnitModel();
    this.synapse = new SynapseModel(onSynapseStage);
    this.nano = new SynapticNanodomainModel();
    this.dna = new DnaChromatinModel();
  }

  public configure(ctx: MicroContext): void {
    this.slab.configure(ctx);
    this.network.configure(ctx);
    this.unit.configure(ctx);
    this.synapse.configure(ctx);
    this.nano.configure(ctx);
    this.dna.configure(ctx);
  }

  /** Returns interactive 3D zoom-target portal pins showing *which part* of `level` zooms into deeper scales. */
  public portals(level: number): MicroPortal[] {
    if (level === 1) {
      return [
        {
          text: '이 부조 영역 확대 → 6층 피질 기둥 (1 mm)',
          targetLevel: 2,
          position: new THREE.Vector3(2.05, 0.72, 2.66),
          diveTarget: new THREE.Vector3(2.05, 0.35, 2.65),
        },
      ];
    }
    if (level === 2) {
      const hp = this.network.heroPortalPos();
      return [
        {
          text: '이 뉴런 확대 → 단일 뉴런 · BBB (100 µm)',
          targetLevel: 3,
          position: hp.clone().add(new THREE.Vector3(0, 0.42, 0)),
          diveTarget: hp,
        },
      ];
    }
    if (level === 3) {
      return [
        {
          text: '가시 끝 확대 → 화학 시냅스 (1 µm)',
          targetLevel: 4,
          position: new THREE.Vector3(0.45, 2.52, 0.52),
          diveTarget: new THREE.Vector3(0.32, 2.25, 0.38),
        },
        {
          text: '세포핵 내부 확대 → 유전체 B-DNA (2 nm)',
          targetLevel: 6,
          position: new THREE.Vector3(-0.45, 0.25, 0.55),
          diveTarget: new THREE.Vector3(-0.45, 0.57, 0.0),
        },
      ];
    }
    if (level === 4) {
      return [
        {
          text: '시냅스 틈 확대 → 분자 나노기계 (10 nm)',
          targetLevel: 5,
          position: new THREE.Vector3(-0.15, -0.36, 0.95),
          diveTarget: new THREE.Vector3(0.0, -0.38, 0.35),
        },
      ];
    }
    if (level === 5) {
      return [
        {
          text: '기억 신호 추적 → 세포핵 B-DNA (2 nm)',
          targetLevel: 6,
          position: new THREE.Vector3(0.92, -3.28, 0.35),
          diveTarget: new THREE.Vector3(0.92, -2.18, 0.26),
        },
      ];
    }
    return [];
  }
}
