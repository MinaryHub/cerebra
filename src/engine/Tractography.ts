import * as THREE from 'three';

/**
 * DTI-style white-matter tractography.
 *
 * Several hundred streamlines are traced along the cores of the major fibre bundles
 * (corpus callosum, corona radiata, arcuate/SLF, IFOF, ILF, uncinate, cingulum, fornix,
 * optic radiation, cerebellar peduncles), each jittered smoothly around its bundle so the
 * bundle reads as a fanning sheaf. Segments are coloured with the standard diffusion-MRI
 * direction encoding — red = left↔right, green = anterior↔posterior, blue = superior↔inferior —
 * and a shader sends a soft pulse of light flowing along every fibre.
 */

type V3 = [number, number, number];

interface Bundle {
  /** Core path control points (brain space). */
  core: V3[];
  /** Number of streamlines. */
  count: number;
  /** Jitter radius around the core (brain units). */
  spread: number;
  /** Extra spread applied only at the two ends (fan-out into cortex). */
  fan?: number;
  mirror?: boolean;
}

const SAMPLES = 40;
/** Streamline multiplier over the per-bundle counts (≈1,300 fibres in total). */
const DENSITY = 2.2;

function bundles(): Bundle[] {
  const list: Bundle[] = [];
  // Corpus callosum: commissural arcs from genu to splenium, fanning into both hemispheres
  for (let k = 0; k < 14; k++) {
    const s = k / 13;
    const zc = -0.78 + s * 1.64; // splenium → genu along the callosal body
    const arch = 0.42 - Math.abs(zc - 0.04) * 0.18;
    const zEnd = zc * 1.7;
    const yEnd = 0.95 - Math.abs(zc) * 0.35;
    list.push({
      core: [
        [-1.0, yEnd, zEnd],
        [-0.45, arch + 0.12, zc * 1.2],
        [0, arch, zc],
        [0.45, arch + 0.12, zc * 1.2],
        [1.0, yEnd, zEnd],
      ],
      count: 10,
      spread: 0.06,
      fan: 0.22,
    });
  }
  // Corona radiata / corticospinal: brainstem → internal capsule → fan over the convexity
  for (let k = 0; k < 7; k++) {
    const s = k / 6;
    const zTop = -0.9 + s * 1.8;
    list.push({
      core: [
        [0.1, -1.45, -0.42],
        [0.22, -0.75, -0.2],
        [0.32, -0.15, zTop * 0.15],
        [0.55, 0.55, zTop * 0.6],
        [0.62 + 0.25 * Math.cos(s * Math.PI), 1.08, zTop],
      ],
      count: 10,
      spread: 0.05,
      fan: 0.18,
      mirror: true,
    });
  }
  const pair = (core: V3[], count: number, spread: number, fan?: number) =>
    list.push({ core, count, spread, fan, mirror: true });
  // Arcuate fasciculus / SLF: Broca → arching over the Sylvian fissure → Wernicke / temporal
  pair([[0.82, 0.3, 1.15], [0.98, 0.52, 0.45], [1.04, 0.5, -0.25], [1.06, 0.1, -0.7], [1.08, -0.35, -0.35]], 30, 0.07, 0.12);
  // Inferior fronto-occipital fasciculus: frontal → temporal stem → occipital
  pair([[0.55, -0.05, 1.55], [0.7, -0.2, 0.75], [0.78, -0.24, 0.1], [0.68, -0.12, -0.9], [0.45, 0.0, -1.85]], 25, 0.06, 0.12);
  // Inferior longitudinal fasciculus: temporal pole → occipital
  pair([[1.02, -0.52, 0.55], [1.06, -0.45, -0.2], [0.9, -0.3, -1.0], [0.6, -0.08, -1.8]], 20, 0.06, 0.1);
  // Uncinate fasciculus: orbitofrontal hook into the temporal pole
  pair([[0.45, -0.32, 1.35], [0.62, -0.42, 0.85], [0.82, -0.5, 0.55], [0.98, -0.56, 0.62]], 15, 0.045, 0.06);
  // Cingulum: above the corpus callosum, curving down into the parahippocampal gyrus
  pair([[0.14, 0.15, 1.15], [0.14, 0.62, 0.5], [0.15, 0.66, -0.35], [0.2, 0.25, -0.95], [0.42, -0.42, -0.35]], 18, 0.04, 0.05);
  // Fornix: hippocampus → arching crus/body → columns to the mammillary region
  pair([[0.52, -0.42, -0.32], [0.3, 0.12, -0.5], [0.1, 0.3, -0.2], [0.05, 0.12, 0.25], [0.04, -0.3, 0.2]], 10, 0.025, 0.02);
  // Optic radiation with Meyer's loop: LGN → temporal loop → V1
  pair([[0.3, 0.0, -0.18], [0.7, -0.22, -0.2], [0.78, -0.12, -0.8], [0.55, -0.02, -1.5], [0.36, -0.02, -1.92]], 15, 0.045, 0.1);
  // Cerebellar peduncles: brainstem → cerebellar hemispheres
  pair([[0.12, -1.05, -0.42], [0.32, -1.02, -0.75], [0.62, -1.02, -1.15], [0.82, -1.08, -1.35]], 15, 0.06, 0.16);
  return list;
}

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export class Tractography {
  public readonly object: THREE.LineSegments;
  public readonly material: THREE.ShaderMaterial;

  constructor(splitUniform: { value: number }) {
    const rand = seeded(20251201);
    const positions: number[] = [];
    const colors: number[] = [];
    const ts: number[] = [];
    const phases: number[] = [];
    const shifts: number[] = [];

    const tmp = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const rnd = () => new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1);

    for (const b of bundles()) {
      const sides = b.mirror ? [1, -1] : [1];
      for (const side of sides) {
        const core = new THREE.CatmullRomCurve3(b.core.map(([x, y, z]) => new THREE.Vector3(x * side, y, z)));
        const n = Math.round(b.count * DENSITY);
        for (let f = 0; f < n; f++) {
          // Smoothly varying offset: blend of three random vectors along the fibre, plus end fan-out
          const o0 = rnd().multiplyScalar(b.spread);
          const o1 = rnd().multiplyScalar(b.spread);
          const o2 = rnd().multiplyScalar(b.spread);
          const fanA = rnd().multiplyScalar(b.fan ?? 0);
          const fanB = rnd().multiplyScalar(b.fan ?? 0);
          const phase = rand();
          const pts: THREE.Vector3[] = [];
          for (let i = 0; i < SAMPLES; i++) {
            const t = i / (SAMPLES - 1);
            core.getPointAt(t, tmp);
            const w0 = (1 - t) * (1 - t);
            const w1 = 2 * t * (1 - t);
            const w2 = t * t;
            tmp.addScaledVector(o0, w0).addScaledVector(o1, w1).addScaledVector(o2, w2);
            const endA = Math.max(0, 1 - t / 0.25);
            const endB = Math.max(0, (t - 0.75) / 0.25);
            tmp.addScaledVector(fanA, endA * endA).addScaledVector(fanB, endB * endB);
            pts.push(tmp.clone());
          }
          for (let i = 0; i < SAMPLES - 1; i++) {
            const a = pts[i];
            const c = pts[i + 1];
            tan.subVectors(c, a).normalize();
            // DTI direction colour: |x| → red, |z| (anterior–posterior) → green, |y| → blue
            const r = Math.abs(tan.x);
            const g = Math.abs(tan.z);
            const bl = Math.abs(tan.y);
            const m = Math.max(r, g, bl) || 1;
            for (const [p, t] of [
              [a, i / (SAMPLES - 1)],
              [c, (i + 1) / (SAMPLES - 1)],
            ] as const) {
              positions.push(p.x, p.y, p.z);
              colors.push(0.15 + 0.85 * (r / m), 0.15 + 0.85 * (g / m), 0.2 + 0.8 * (bl / m));
              ts.push(t);
              phases.push(phase);
              // Right-hemisphere points ride along with the split-open right hemisphere
              shifts.push(THREE.MathUtils.smoothstep(p.x, 0.08, 0.35));
            }
          }
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute('aT', new THREE.Float32BufferAttribute(ts, 1));
    geo.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1));
    geo.setAttribute('aShift', new THREE.Float32BufferAttribute(shifts, 1));

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 1 },
        uSplit: splitUniform,
      },
      vertexShader: /* glsl */ `
        attribute float aT;
        attribute float aPhase;
        attribute float aShift;
        uniform float uSplit;
        varying vec3 vColor;
        varying float vT;
        varying float vPhase;
        void main() {
          vColor = color;
          vT = aT;
          vPhase = aPhase;
          vec3 p = position;
          p.x += uSplit * aShift;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uIntensity;
        varying vec3 vColor;
        varying float vT;
        varying float vPhase;
        void main() {
          // A soft pulse of light travels along every fibre at its own phase (no pow(0.0, ...) NaN risk)
          float ph = fract(vT * 1.3 - uTime * 0.16 + vPhase);
          float ph2 = ph * ph;
          float flow = ph2 * ph2 * ph2;
          float ends = smoothstep(0.0, 0.08, vT) * smoothstep(1.0, 0.92, vT);
          // Kept modest: hundreds of fibres converge in the internal capsule and additive
          // blending would otherwise saturate to white there and wash out the direction colours
          vec3 col = vColor * (0.68 + 1.15 * flow);
          float alpha = uIntensity * ends * (0.17 + 0.34 * flow);
          gl_FragColor = vec4(col * alpha, alpha);
        }
      `,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.object = new THREE.LineSegments(geo, this.material);
    this.object.name = 'Tractography';
    this.object.frustumCulled = false;
  }

  public setIntensity(k: number): void {
    this.material.uniforms.uIntensity.value = k;
  }

  public update(time: number): void {
    this.material.uniforms.uTime.value = time;
  }
}
