import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Microscopic levels below the whole-brain view ("powers of ten"):
 *
 *  level 1 — NeuronNetwork: a ~1 mm cortical column. Layered pyramidal neurons and inhibitory
 *            interneurons with branching dendritic trees and axons. It is a small working
 *            network: action potentials run along axons, excite (or inhibit) their targets at
 *            synaptic boutons, and targets fire in turn.
 *  level 2 — SynapseModel: a single ~1 µm chemical synapse replaying one transmission:
 *            action potential → Ca²⁺ influx → vesicle fusion → diffusion & receptor binding →
 *            postsynaptic ion flow / second messengers → reuptake & vesicle recycling.
 *
 * Both are ordinary three.js scenes rendered by BrainScene's composer in place of the brain.
 */

export type NtKind = 'excitatory' | 'inhibitory' | 'metabotropic';

export interface MicroContext {
  /** Region shown (for the column's character / colours). */
  regionName: string;
  primary: string;
  secondary: string;
  /** Neurotransmitter colour, its postsynaptic ion / messenger colour and receptor kind. */
  ntColor: string;
  ionColor: string;
  ntKind: NtKind;
}

export interface MicroLabel {
  text: string;
  position: THREE.Vector3;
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
  g.addColorStop(0.3, 'rgba(255,255,255,0.5)');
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
        gl_PointSize = uSize * uPixelRatio * (300.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.05, d) * vAlpha;
        if (a < 0.003) discard;
        gl_FragColor = vec4(vColor * a, a);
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

/** Dark, softly lit backdrop sphere with drifting extracellular haze colour. */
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

/* =====================================================================
   Level 1 — Cortical microcircuit
   ===================================================================== */

interface Connection {
  curve: THREE.CatmullRomCurve3;
  target: number;
  bouton: number;
}

interface Neuron {
  pos: THREE.Vector3;
  kind: 'pyr' | 'int';
  act: number; // visual glow, decays
  v: number; // integrated input
  refractory: number;
  outs: Connection[];
  sites: THREE.Vector3[]; // dendritic points available for incoming synapses
}

interface Pulse {
  conn: Connection;
  source: number;
  t: number;
  sprite: THREE.Sprite;
}

const MAX_NEURONS = 64;

export class NeuronNetwork {
  public readonly scene = new THREE.Scene();
  private readonly neurons: Neuron[] = [];
  private readonly dendriteMat: THREE.ShaderMaterial;
  private readonly axonMat: THREE.ShaderMaterial;
  private readonly somas: THREE.InstancedMesh;
  private readonly halos: THREE.Sprite[] = [];
  private readonly boutons: THREE.InstancedMesh;
  private boutonFlash: Float32Array;
  private readonly pulsePool: THREE.Sprite[] = [];
  private readonly pulses: Pulse[] = [];
  private readonly haze: ParticleSet;
  private readonly primary = new THREE.Color();
  private readonly secondary = new THREE.Color();
  private volley = 0;
  private readonly tmpColor = new THREE.Color();
  private readonly rand = seeded(424242);

  constructor() {
    this.scene.add(backdrop('#0b1630', '#03050b'));
    this.scene.fog = new THREE.FogExp2('#050912', 0.035);
    const glow = glowTexture();
    const rand = this.rand;

    // --- Neurons: layered pyramidal cells (L2/3, L5, L6) + interneurons in a column ---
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
        this.neurons.push(this.newNeuron(new THREE.Vector3(x, y0 + rand() * (y1 - y0), z), 'pyr'));
      }
    }
    for (let i = 0; i < 14; i++) {
      const [x, z] = disk();
      this.neurons.push(this.newNeuron(new THREE.Vector3(x, -3.5 + rand() * 7, z), 'int'));
    }

    // --- Dendritic trees (merged into one geometry, per-vertex neuron index for glow) ---
    const dendriteGeos: THREE.BufferGeometry[] = [];
    this.neurons.forEach((nrn, idx) => {
      if (nrn.kind === 'pyr') {
        // Apical dendrite climbs toward the pia and branches into a tuft
        const apicalLen = Math.max(1.2, (5.2 - nrn.pos.y) * 0.42);
        this.growTree(nrn, idx, nrn.pos.clone(), new THREE.Vector3(0, 1, 0), apicalLen, 0.075, 3, dendriteGeos);
        for (let b = 0; b < 5; b++) {
          const a = (b / 5) * Math.PI * 2 + rand();
          const dir = new THREE.Vector3(Math.cos(a), -0.25 - rand() * 0.4, Math.sin(a));
          this.growTree(nrn, idx, nrn.pos.clone(), dir, 1.0 + rand() * 0.4, 0.045, 2, dendriteGeos);
        }
      } else {
        for (let b = 0; b < 6; b++) {
          const dir = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1);
          this.growTree(nrn, idx, nrn.pos.clone(), dir, 0.8 + rand() * 0.3, 0.035, 2, dendriteGeos);
        }
      }
    });
    this.dendriteMat = this.neuriteMaterial(1.0);
    const dendrites = new THREE.Mesh(mergeGeometries(dendriteGeos), this.dendriteMat);
    dendrites.frustumCulled = false;
    this.scene.add(dendrites);

    // --- Axons & synaptic connections ---
    const axonGeos: THREE.BufferGeometry[] = [];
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
        // Pyramidal → dendritic sites; interneurons synapse perisomatically (onto the soma)
        const end =
          nrn.kind === 'pyr'
            ? tgt.sites[Math.floor(rand() * tgt.sites.length)].clone()
            : tgt.pos.clone().add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.45));
        const start = nrn.pos.clone().add(new THREE.Vector3(0, -0.25, 0));
        const drop = nrn.pos.clone().add(new THREE.Vector3(0, nrn.kind === 'pyr' ? -1.0 : -0.4, 0));
        const mid = drop.clone().lerp(end, 0.5).add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.9));
        const curve = new THREE.CatmullRomCurve3([start, drop, mid, end]);
        const g = new THREE.TubeGeometry(curve, 28, 0.016, 4, false);
        this.tagGeometry(g, idx, 28, 4);
        axonGeos.push(g);
        nrn.outs.push({ curve, target: t, bouton: boutonCount++ });
      }
    });
    this.axonMat = this.neuriteMaterial(0.55);
    const axons = new THREE.Mesh(mergeGeometries(axonGeos), this.axonMat);
    axons.frustumCulled = false;
    this.scene.add(axons);

    // --- Somata (instanced) + glow halos ---
    this.somas = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.2, 2),
      new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      this.neurons.length
    );
    const m = new THREE.Matrix4();
    this.neurons.forEach((nrn, i) => {
      // Pyramidal somata are teardrop/cone-like; interneurons round
      const s = nrn.kind === 'pyr' ? new THREE.Vector3(1.0, 1.45, 1.0) : new THREE.Vector3(0.85, 0.85, 0.85);
      m.compose(nrn.pos, new THREE.Quaternion(), s);
      this.somas.setMatrixAt(i, m);
      this.somas.setColorAt(i, new THREE.Color('#ffffff'));
      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.3 })
      );
      halo.position.copy(nrn.pos);
      halo.scale.setScalar(0.9);
      this.scene.add(halo);
      this.halos.push(halo);
    });
    this.scene.add(this.somas);

    // --- Synaptic boutons at every connection end ---
    this.boutons = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.055, 10, 8),
      new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      boutonCount
    );
    this.boutonFlash = new Float32Array(boutonCount);
    this.neurons.forEach((nrn) =>
      nrn.outs.forEach((c) => {
        m.makeTranslation(c.curve.getPointAt(1));
        this.boutons.setMatrixAt(c.bouton, m);
        this.boutons.setColorAt(c.bouton, new THREE.Color('#ffffff'));
      })
    );
    this.scene.add(this.boutons);

    // --- Action-potential sprites (pooled) ---
    for (let i = 0; i < 160; i++) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      sp.scale.setScalar(0.32);
      sp.visible = false;
      this.scene.add(sp);
      this.pulsePool.push(sp);
    }

    // --- Extracellular haze ---
    this.haze = new ParticleSet(700, 0.22);
    for (let i = 0; i < this.haze.count; i++) {
      this.haze.pos.set([(rand() - 0.5) * 16, (rand() - 0.5) * 12, (rand() - 0.5) * 16], i * 3);
      this.haze.alpha[i] = 0.08 + rand() * 0.18;
    }
    this.haze.setAllColor(new THREE.Color('#9fb8e8'));
    this.scene.add(this.haze.points);
  }

  private newNeuron(pos: THREE.Vector3, kind: 'pyr' | 'int'): Neuron {
    return { pos, kind, act: 0, v: 0, refractory: this.rand() * 2, outs: [], sites: [] };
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

  /** Recursive dendritic branching with gentle wander and tapering radius. */
  private growTree(
    nrn: Neuron,
    idx: number,
    start: THREE.Vector3,
    dir: THREE.Vector3,
    len: number,
    radius: number,
    depth: number,
    out: THREE.BufferGeometry[],
    level = 0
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
    if (depth <= 1) return;
    for (let c = 0; c < 2; c++) {
      const axis = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
      const nd = d.clone().applyAxisAngle(axis, 0.45 + rand() * 0.35);
      this.growTree(nrn, idx, p.clone(), nd, len * 0.68, radius * 0.62, depth - 1, out, level + 1);
    }
  }

  /** Luminous neurite shader: glows with its neuron's activity, fades toward the tips. */
  private neuriteMaterial(strength: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: {
        uAct: { value: new Float32Array(MAX_NEURONS) },
        uKind: { value: new Float32Array(MAX_NEURONS) },
        uColA: { value: new THREE.Color('#38bdf8') },
        uColB: { value: new THREE.Color('#a78bfa') },
        uStrength: { value: strength },
      },
      vertexShader: /* glsl */ `
        attribute float aNeuron;
        attribute float aT;
        uniform float uAct[${MAX_NEURONS}];
        uniform float uKind[${MAX_NEURONS}];
        varying float vAct;
        varying float vKind;
        varying float vT;
        varying float vFres;
        void main() {
          int i = int(aNeuron + 0.5);
          vAct = uAct[i];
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
        varying float vKind;
        varying float vT;
        varying float vFres;
        void main() {
          vec3 base = mix(uColA, uColB, vKind);
          float taper = 1.0 - vT * 0.55;
          vec3 col = base * (0.28 + 0.9 * vFres) * taper + mix(base, vec3(1.0), 0.5) * vAct * 1.6;
          float a = uStrength * clamp((0.32 + 0.6 * vFres) * taper + vAct * 0.8, 0.0, 1.0);
          gl_FragColor = vec4(col * a, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  }

  public configure(ctx: MicroContext): void {
    this.primary.set(ctx.primary);
    this.secondary.set(ctx.secondary);
    for (const mat of [this.dendriteMat, this.axonMat]) {
      mat.uniforms.uColA.value.copy(this.primary);
      mat.uniforms.uColB.value.set('#b49cff');
      const kinds = mat.uniforms.uKind.value as Float32Array;
      this.neurons.forEach((n, i) => (kinds[i] = n.kind === 'int' ? 1 : 0));
    }
    this.pulsePool.forEach((sp) => (sp.material as THREE.SpriteMaterial).color.copy(this.primary).lerp(new THREE.Color('#ffffff'), 0.55));
  }

  private fire(i: number): void {
    const n = this.neurons[i];
    n.act = 1;
    n.v = 0;
    n.refractory = 0.9;
    for (const conn of n.outs) {
      const sprite = this.pulsePool.find((s) => !s.visible);
      if (!sprite) break;
      sprite.visible = true;
      this.pulses.push({ conn, source: i, t: 0, sprite });
    }
  }

  public update(dt: number, motion: number, pixelRatio: number): void {
    const rand = this.rand;
    // Spontaneous activity plus a periodic volley into the upper layers (a travelling wave)
    this.volley -= dt;
    if (this.volley <= 0) {
      this.volley = 2.4;
      for (let k = 0; k < 4; k++) {
        const i = Math.floor(rand() * 18);
        if (this.neurons[i].refractory <= 0) this.fire(i);
      }
    }
    this.neurons.forEach((n, i) => {
      n.act *= Math.exp(-dt * 2.6);
      n.v *= Math.exp(-dt * 1.8);
      n.refractory -= dt;
      const rate = n.kind === 'pyr' ? 0.1 : 0.16;
      if (n.refractory <= 0 && rand() < rate * dt) this.fire(i);
    });

    // Action potentials travelling along axons; arrival = synaptic transmission
    for (let k = this.pulses.length - 1; k >= 0; k--) {
      const p = this.pulses[k];
      p.t += dt / 0.75;
      if (p.t >= 1) {
        p.sprite.visible = false;
        this.pulses.splice(k, 1);
        this.boutonFlash[p.conn.bouton] = 1;
        const src = this.neurons[p.source];
        const tgt = this.neurons[p.conn.target];
        // Excitatory pyramidal input depolarises; interneuron (GABA) input hyperpolarises
        tgt.v += src.kind === 'pyr' ? 0.42 : -0.6;
        tgt.act = Math.max(tgt.act, src.kind === 'pyr' ? 0.25 : 0.1);
        if (tgt.v > 0.8 && tgt.refractory <= 0) this.fire(p.conn.target);
        continue;
      }
      p.conn.curve.getPointAt(p.t, p.sprite.position);
      p.sprite.scale.setScalar(0.26 + 0.1 * Math.sin(p.t * Math.PI));
    }

    // Push activity to the GPU
    const acts = this.dendriteMat.uniforms.uAct.value as Float32Array;
    this.neurons.forEach((n, i) => (acts[i] = n.act));
    (this.axonMat.uniforms.uAct.value as Float32Array).set(acts);
    const base = new THREE.Color();
    this.neurons.forEach((n, i) => {
      base.copy(n.kind === 'pyr' ? this.primary : this.tmpColor.set('#b49cff'));
      this.somas.setColorAt(i, base.clone().multiplyScalar(0.55 + 1.6 * n.act).lerp(new THREE.Color('#ffffff'), n.act * 0.5));
      const halo = this.halos[i];
      (halo.material as THREE.SpriteMaterial).color.copy(base);
      (halo.material as THREE.SpriteMaterial).opacity = 0.22 + 0.75 * n.act;
      halo.scale.setScalar(0.8 + 1.4 * n.act);
    });
    this.somas.instanceColor!.needsUpdate = true;
    for (let b = 0; b < this.boutonFlash.length; b++) {
      this.boutonFlash[b] *= Math.exp(-dt * 4);
      this.boutons.setColorAt(b, this.tmpColor.copy(this.secondary).multiplyScalar(0.5 + 2.2 * this.boutonFlash[b]));
    }
    this.boutons.instanceColor!.needsUpdate = true;

    // Drifting haze
    for (let i = 0; i < this.haze.count; i++) {
      this.haze.pos[i * 3 + 1] += dt * 0.05 * motion;
      if (this.haze.pos[i * 3 + 1] > 6) this.haze.pos[i * 3 + 1] = -6;
    }
    this.haze.commit(pixelRatio);
  }

  public labels(): MicroLabel[] {
    const pyr = this.neurons.find((n) => n.kind === 'pyr' && n.pos.y > 2)!;
    const int = this.neurons.find((n) => n.kind === 'int')!;
    const axon = this.neurons[20].outs[0].curve.getPointAt(0.45);
    const site = pyr.sites[0];
    return [
      { text: '피라미드 뉴런 (흥분성)', position: pyr.pos.clone() },
      { text: '사이 뉴런 (억제성)', position: int.pos.clone() },
      { text: '축삭', position: axon },
      { text: '수상돌기', position: site.clone() },
    ];
  }
}

/* =====================================================================
   Level 2 — Chemical synapse
   ===================================================================== */

function membraneMaterial(color: string, opacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uGlow: { value: new THREE.Color('#ffffff') },
      uWaveY: { value: -100 },
      uPost: { value: 0 },
      uOpacity: { value: opacity },
    },
    vertexShader: /* glsl */ `
      varying float vFres;
      varying float vY;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vY = wp.y;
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
      uniform float uPost;
      uniform float uOpacity;
      varying float vFres;
      varying float vY;
      void main() {
        // Depolarisation band travelling down the membrane (action potential) and a whole-
        // compartment glow for the postsynaptic potential (use squaring, never pow(negative, 2.0)!)
        float wd = (vY - uWaveY) / 0.6;
        float wave = exp(-(wd * wd));
        vec3 col = uColor * (0.35 + 0.95 * vFres) + uGlow * (wave * 1.4 + uPost * 0.9);
        float a = uOpacity * (0.18 + 0.82 * vFres) + wave * 0.35 + uPost * 0.25;
        gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export class SynapseModel {
  public readonly scene = new THREE.Scene();
  private time = 0;
  private stage = -1;
  private readonly preMats: THREE.ShaderMaterial[] = [];
  private readonly postMats: THREE.ShaderMaterial[] = [];
  private readonly vesicles: THREE.InstancedMesh;
  private readonly vesicleHome: THREE.Vector3[] = [];
  private readonly docked: number[] = [];
  private readonly receptors: THREE.InstancedMesh;
  private readonly receptorPos: THREE.Vector3[] = [];
  private readonly receptorGlow: Float32Array;
  private readonly channels: THREE.InstancedMesh;
  private readonly channelPos: THREE.Vector3[] = [];
  private readonly transporterPos: THREE.Vector3[] = [];
  private readonly nt: ParticleSet;
  private readonly ntTarget: Int32Array;
  private readonly ca: ParticleSet;
  private readonly ions: ParticleSet;
  private readonly ntColor = new THREE.Color();
  private readonly ionColor = new THREE.Color();
  private kind: NtKind = 'excitatory';
  private readonly rand = seeded(777);
  private readonly m4 = new THREE.Matrix4();
  private readonly onStage: (i: number) => void;

  constructor(onStage: (i: number) => void) {
    this.onStage = onStage;
    this.scene.add(backdrop('#0d1f2c', '#03070b'));
    this.scene.fog = new THREE.FogExp2('#040a10', 0.04);
    const rand = this.rand;

    // Presynaptic axon terminal (bouton) with its axon shaft
    const preMat = membraneMaterial('#7fb8ff', 0.5);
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
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0.6, 8, -0.4), new THREE.Vector3(0.2, 5, 0), new THREE.Vector3(0, 2.6, 0)]), 40, 0.42, 16, false),
      preMat
    );
    this.scene.add(shaft);

    // Mitochondria (energy for vesicle recycling)
    const mito = new THREE.MeshPhysicalMaterial({ color: '#f0a35c', emissive: '#7a3d12', emissiveIntensity: 0.5, transparent: true, opacity: 0.55, roughness: 0.5 });
    for (const [x, y, z, r] of [
      [-0.7, 1.9, 0.2, 0.6],
      [0.6, 2.1, -0.5, -0.4],
    ]) {
      const mm = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.75, 6, 12), mito);
      mm.position.set(x, y, z);
      mm.rotation.z = r;
      this.scene.add(mm);
    }

    // Synaptic vesicles: a reserve pool and a few docked at the active zone
    this.vesicles = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.115, 16, 12),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
      40
    );
    for (let i = 0; i < 40; i++) {
      let p: THREE.Vector3;
      if (i < 6) {
        const a = (i / 6) * Math.PI * 2;
        p = new THREE.Vector3(Math.cos(a) * 0.45, 0.62, Math.sin(a) * 0.45);
        this.docked.push(i);
      } else {
        do {
          p = new THREE.Vector3((rand() - 0.5) * 2.4, 0.8 + rand() * 1.4, (rand() - 0.5) * 2.4);
        } while (p.length() > 2.6 || Math.hypot(p.x, p.z) > 1.25);
      }
      this.vesicleHome.push(p);
    }
    this.scene.add(this.vesicles);

    // Voltage-gated Ca²⁺ channels on the active zone
    this.channels = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.07, 0.07, 0.22, 10),
      new THREE.MeshBasicMaterial({ color: '#facc15', transparent: true, opacity: 0.9 }),
      6
    );
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      const p = new THREE.Vector3(Math.cos(a) * 0.95, 0.42, Math.sin(a) * 0.95);
      this.channelPos.push(p);
      this.m4.makeTranslation(p);
      this.channels.setMatrixAt(i, this.m4);
    }
    this.scene.add(this.channels);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      this.transporterPos.push(new THREE.Vector3(Math.cos(a) * 1.45, 0.75, Math.sin(a) * 1.45));
    }

    // Postsynaptic dendritic spine (head + neck) on a dendrite shaft
    const postMat = membraneMaterial('#7cf0c8', 0.45);
    this.postMats.push(postMat);
    const head = new THREE.SphereGeometry(1.35, 64, 40);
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
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.45, 1.6, 24, 1, true), postMat);
    neck.position.set(0, -2.4, 0);
    this.scene.add(neck);
    const dendrite = new THREE.Mesh(new THREE.CapsuleGeometry(1.0, 9, 8, 32), postMat);
    dendrite.rotation.z = Math.PI / 2;
    dendrite.position.set(0, -4.0, 0);
    this.scene.add(dendrite);

    // Postsynaptic density + receptors protruding into the cleft
    const psd = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 0.95, 0.05, 40),
      new THREE.MeshBasicMaterial({ color: '#1b4d3e', transparent: true, opacity: 0.8 })
    );
    psd.position.set(0, -0.33, 0);
    this.scene.add(psd);
    this.receptors = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.06, 0.08, 0.22, 10),
      new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      28
    );
    this.receptorGlow = new Float32Array(28);
    for (let i = 0; i < 28; i++) {
      const a = i * 2.399963; // golden-angle spiral
      const r = Math.sqrt((i + 0.5) / 28) * 0.88;
      const p = new THREE.Vector3(Math.cos(a) * r, -0.2, Math.sin(a) * r);
      this.receptorPos.push(p);
      this.m4.makeTranslation(p);
      this.receptors.setMatrixAt(i, this.m4);
    }
    this.scene.add(this.receptors);

    // Particles: neurotransmitter molecules, Ca²⁺, postsynaptic ions / messengers
    this.nt = new ParticleSet(360, 0.24);
    this.ntTarget = new Int32Array(360);
    this.ca = new ParticleSet(48, 0.17);
    this.ions = new ParticleSet(90, 0.16);
    this.ca.setAllColor(new THREE.Color('#fde047'));
    this.scene.add(this.nt.points, this.ca.points, this.ions.points);

    this.scene.add(new THREE.AmbientLight('#9fb8e8', 0.6));
    const key = new THREE.PointLight('#ffffff', 30, 30);
    key.position.set(4, 6, 6);
    this.scene.add(key);
  }

  public configure(ctx: MicroContext): void {
    this.ntColor.set(ctx.ntColor);
    this.ionColor.set(ctx.ionColor);
    this.kind = ctx.ntKind;
    this.nt.setAllColor(this.ntColor);
    this.ions.setAllColor(this.ionColor);
    for (const m of [...this.preMats, ...this.postMats]) m.uniforms.uGlow.value.copy(this.ntColor).lerp(new THREE.Color('#ffffff'), 0.4);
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

    // 1. Action potential: depolarisation band sweeps down the axon into the terminal
    const ap = phase(0, 1.0);
    for (const m of this.preMats) m.uniforms.uWaveY.value = t < 1.2 ? 8 - ap * 8.4 : -100;

    // 2. Ca²⁺ enters through the channels from the cleft side
    const caP = phase(1.0, 2.3);
    for (let i = 0; i < this.ca.count; i++) {
      const ch = this.channelPos[i % this.channelPos.length];
      const k = (i / this.ca.count) * 0.4;
      const local = Math.min(1, Math.max(0, (caP - k) / 0.6));
      const ang = i * 1.7;
      this.ca.pos.set([ch.x + Math.cos(ang) * 0.08 * local, 0.05 + local * 0.9, ch.z + Math.sin(ang) * 0.08 * local], i * 3);
      this.ca.alpha[i] = t >= 1.0 && t < 2.6 ? Math.sin(local * Math.PI) * 0.9 : 0;
    }

    // 3. Vesicles: docked ones fuse at the active zone and spill their contents
    const fuse = phase(1.8, 2.4);
    const recycle = phase(5.6, 6.8);
    for (let i = 0; i < this.vesicleHome.length; i++) {
      const home = this.vesicleHome[i];
      const isDocked = this.docked.includes(i);
      let y = home.y + Math.sin(t * 1.3 + i) * 0.02;
      let sx = 1;
      let sy = 1;
      let visible = 1;
      if (isDocked) {
        if (t >= 1.8 && t < 5.6) {
          y = home.y - fuse * 0.34;
          sx = 1 + fuse * 0.5;
          sy = 1 - fuse * 0.7;
          visible = 1 - phase(2.2, 2.6);
        } else if (t >= 5.6) {
          visible = recycle;
          sx = sy = 0.3 + 0.7 * recycle;
        }
      }
      this.m4.compose(
        new THREE.Vector3(home.x, y, home.z),
        new THREE.Quaternion(),
        new THREE.Vector3(sx * visible + 0.0001, sy * visible + 0.0001, sx * visible + 0.0001)
      );
      this.vesicles.setMatrixAt(i, this.m4);
      this.vesicles.setColorAt(i, new THREE.Color().copy(this.ntColor).multiplyScalar(0.75).lerp(new THREE.Color('#ffffff'), 0.12));
    }
    this.vesicles.instanceMatrix.needsUpdate = true;
    this.vesicles.instanceColor!.needsUpdate = true;

    // 4. Neurotransmitter: released, diffuses across the cleft, binds receptors,
    //    then is taken back up by transporters or broken down
    if (wrapped || (t >= 1.8 && prev < 1.8)) {
      for (let i = 0; i < this.nt.count; i++) {
        const v = this.vesicleHome[this.docked[i % this.docked.length]];
        this.nt.pos.set([v.x + (rand() - 0.5) * 0.1, 0.3, v.z + (rand() - 0.5) * 0.1], i * 3);
        this.nt.vel.set([(rand() - 0.5) * 1.4, -0.6 - rand() * 0.8, (rand() - 0.5) * 1.4], i * 3);
        this.ntTarget[i] = rand() < 0.45 ? Math.floor(rand() * this.receptorPos.length) : -1;
        this.nt.alpha[i] = 0;
      }
    }
    this.receptorGlow.fill(0);
    for (let i = 0; i < this.nt.count; i++) {
      const j = i * 3;
      if (t < 2.0) {
        this.nt.alpha[i] = 0;
        continue;
      }
      const target = this.ntTarget[i];
      if (t < 5.0) {
        // Brownian diffusion within the cleft, drift toward assigned receptors
        this.nt.pos[j] += this.nt.vel[j] * dt + (rand() - 0.5) * 0.04;
        this.nt.pos[j + 1] += this.nt.vel[j + 1] * dt + (rand() - 0.5) * 0.03;
        this.nt.pos[j + 2] += this.nt.vel[j + 2] * dt + (rand() - 0.5) * 0.04;
        this.nt.vel[j] *= 0.9;
        this.nt.vel[j + 1] *= 0.9;
        this.nt.vel[j + 2] *= 0.9;
        this.nt.pos[j + 1] = Math.min(0.32, Math.max(-0.12, this.nt.pos[j + 1]));
        if (target >= 0 && t > 2.6) {
          const r = this.receptorPos[target];
          const k = Math.min(1, dt * 4);
          this.nt.pos[j] += (r.x - this.nt.pos[j]) * k;
          this.nt.pos[j + 1] += (r.y + 0.12 - this.nt.pos[j + 1]) * k;
          this.nt.pos[j + 2] += (r.z - this.nt.pos[j + 2]) * k;
          if (Math.hypot(r.x - this.nt.pos[j], r.z - this.nt.pos[j + 2]) < 0.08) this.receptorGlow[target] += 1;
        }
        this.nt.alpha[i] = Math.min(1, (t - 2.0) * 3);
      } else {
        // Reuptake into presynaptic transporters (most) or enzymatic breakdown (the rest)
        const tr = this.transporterPos[i % this.transporterPos.length];
        const back = phase(5.0, 6.4);
        if (i % 5 === 0) {
          this.nt.alpha[i] = 1 - back * 1.5;
        } else {
          const k = Math.min(1, dt * 1.6);
          this.nt.pos[j] += (tr.x - this.nt.pos[j]) * k;
          this.nt.pos[j + 1] += (tr.y - this.nt.pos[j + 1]) * k;
          this.nt.pos[j + 2] += (tr.z - this.nt.pos[j + 2]) * k;
          this.nt.alpha[i] = 1 - back;
        }
      }
      this.nt.alpha[i] = Math.max(0, this.nt.alpha[i]);
    }

    // Receptors light up while bound
    for (let i = 0; i < this.receptorPos.length; i++) {
      const g = Math.min(1, this.receptorGlow[i] / 3) * (t < 5.2 ? 1 : 0);
      this.receptors.setColorAt(i, new THREE.Color('#3b6f60').lerp(this.ntColor, 0.3).multiplyScalar(0.6).lerp(new THREE.Color('#ffffff').multiplyScalar(1.5), g * 0.7));
    }
    this.receptors.instanceColor!.needsUpdate = true;

    // 5. Postsynaptic response: ions stream in through open receptors (ionotropic) or
    //    second messengers swirl inside the spine (metabotropic); the spine glows
    const ionP = phase(3.6, 5.0);
    for (let i = 0; i < this.ions.count; i++) {
      const r = this.receptorPos[i % this.receptorPos.length];
      const k = (i / this.ions.count) * 0.5;
      const local = Math.min(1, Math.max(0, (ionP - k) / 0.5));
      if (this.kind === 'metabotropic') {
        const ang = t * 2.2 + i * 0.7;
        const rad = 0.3 + (i % 7) * 0.08;
        this.ions.pos.set([Math.cos(ang) * rad, -0.6 - local * 0.9 - (i % 5) * 0.1, Math.sin(ang) * rad], i * 3);
      } else {
        this.ions.pos.set([r.x * (1 - local * 0.4), 0.05 - local * 1.4, r.z * (1 - local * 0.4)], i * 3);
      }
      this.ions.alpha[i] = t >= 3.6 && t < 5.4 ? Math.sin(local * Math.PI) * 0.95 : 0;
    }
    const post = t < 3.8 ? 0 : t < 4.4 ? (t - 3.8) / 0.6 : Math.max(0, 1 - (t - 4.4) / 1.6);
    for (const m of this.postMats) {
      m.uniforms.uPost.value = post * (this.kind === 'inhibitory' ? 0.55 : 1);
      m.uniforms.uGlow.value.copy(this.kind === 'inhibitory' ? this.ionColor : this.ntColor).lerp(new THREE.Color('#ffffff'), 0.4);
    }

    this.nt.commit(pixelRatio);
    this.ca.commit(pixelRatio);
    this.ions.commit(pixelRatio);
  }

  public labels(): MicroLabel[] {
    return [
      { text: '시냅스 전 말단', position: new THREE.Vector3(1.55, 2.4, 0.6) },
      { text: '시냅스 소포', position: this.vesicleHome[10].clone() },
      { text: '미토콘드리아', position: new THREE.Vector3(-0.7, 1.9, 0.2) },
      { text: '시냅스 틈 (~20 nm)', position: new THREE.Vector3(1.25, 0.06, 0.9) },
      { text: '수용체', position: this.receptorPos[20].clone() },
      { text: '수상돌기 가시', position: new THREE.Vector3(1.3, -1.4, 0.6) },
      { text: 'Ca²⁺ 채널', position: this.channelPos[0].clone() },
    ];
  }
}

/** Lazily-built container for both micro levels. */
export class MicroWorld {
  public readonly network: NeuronNetwork;
  public readonly synapse: SynapseModel;

  constructor(onSynapseStage: (i: number) => void) {
    this.network = new NeuronNetwork();
    this.synapse = new SynapseModel(onSynapseStage);
  }

  public configure(ctx: MicroContext): void {
    this.network.configure(ctx);
    this.synapse.configure(ctx);
  }
}
