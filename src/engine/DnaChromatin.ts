import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MicroContext, MicroLabel } from './MicroWorld';

/**
 * Level 6 (~2 nm, ×50,000,000) — Genomic B-DNA Double Helix, Histone Nucleosome & Memory Gene Transcription.
 *
 * The ultimate molecular foundation inside the neuron's cell nucleus:
 *  - Left: Histone Octamer Nucleosome (~11 nm, 2× H2A/H2B/H3/H4) wrapped by 1.65 superhelical turns
 *    of chromatin DNA with glowing acetylated N-terminal histone tails (H3K27ac epigenetic opening)
 *  - Center-Right: Crystallographic Watson–Crick B-DNA Double Helix (2.0 nm diameter, 10.5 bp / 3.4 nm
 *    right-handed turn, true ~138° backbone offset producing authentic 2.2 nm Major & 1.2 nm Minor Grooves):
 *      · Negatively charged PO₄³⁻ Phosphate groups + 3'–5' Phosphodiester antiparallel ribbons (5'→3' / 3'←5')
 *      · Pentagonal 2'-Deoxyribose furanose sugar rings + C1' glycosidic bonds
 *      · 4 chemically differentiated Nitrogenous Bases encoding the canonical neural CRE motif (TGACGTCA):
 *          - Purines (fused 6+5 double rings): Adenine (A, emerald) & Guanine (G, sky-blue)
 *          - Pyrimidines (single 6-ring): Thymine (T, coral-rose + C5 methyl group) & Cytosine (C, amber-gold)
 *      · Explicit complementary Hydrogen Bonds: 2 pearl bridges for A=T, 3 pearl bridges for G≡C
 *  - Upper-Right: Phosphorylated p-CREB bZIP leucine-zipper dimer docked directly into the Major Groove
 *    + nascent glowing BDNF/Arc mRNA transcript peeling off downstream (long-term memory consolidation).
 */

type BaseCode = 'A' | 'T' | 'G' | 'C';

const COMPLEMENT: Record<BaseCode, BaseCode> = { A: 'T', T: 'A', G: 'C', C: 'G' };

// 24-bp neural promoter sequence containing the real palindromic CREB response element (TGACGTCA at indices 7..14)
const CRE_SEQUENCE: BaseCode[] = [
  'G', 'C', 'A', 'T', 'G', 'A', 'C',
  'T', 'G', 'A', 'C', 'G', 'T', 'C', 'A',
  'G', 'C', 'A', 'T', 'A', 'T', 'G', 'C', 'G',
];

function mergeClean(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (geos.length === 0) return new THREE.BufferGeometry();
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

/** Deep nuclear chromatin studio backdrop dome (NaN-safe). */
function makeBackdrop(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position / max(length(position), 1e-5);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        float t = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 col = mix(vec3(0.012, 0.016, 0.038), vec3(0.036, 0.052, 0.118), smoothstep(0.05, 0.95, t));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(72, 24, 16), mat);
  m.renderOrder = -10;
  m.frustumCulled = false;
  return m;
}

/** Appends a cylinder connecting point A to point B into `target`. */
function pushBond(target: THREE.BufferGeometry[], a: THREE.Vector3, b: THREE.Vector3, r: number, segs = 6): void {
  const diff = new THREE.Vector3().subVectors(b, a);
  const len = diff.length();
  if (len < 1e-4) return;
  const g = new THREE.CylinderGeometry(r, r, len, segs);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.normalize());
  const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  target.push(g);
}

/**
 * Builds a chemically recognizable Purine (double fused 6+5 ring: A, G) or Pyrimidine
 * (single 6-ring: T, C; with C5 methyl protrusion for Thymine) oriented from `sugarPos` toward `pairDir`.
 */
function pushNucleobase(
  target: THREE.BufferGeometry[],
  base: BaseCode,
  sugarPos: THREE.Vector3,
  pairDir: THREE.Vector3,
  helixAxis: THREE.Vector3
): THREE.Vector3 {
  const isPurine = base === 'A' || base === 'G';
  // Orthonormal frame in the base plane: u = across pair toward H-bonds, v = perpendicular in base plane, w = helixAxis
  const u = pairDir.clone().normalize();
  const w = helixAxis.clone().normalize();
  const v = new THREE.Vector3().crossVectors(w, u).normalize();
  const frame = new THREE.Matrix4().makeBasis(u, w, v);
  const q = new THREE.Quaternion().setFromRotationMatrix(frame);

  // C1' glycosidic bond from deoxyribose sugar into the nitrogenous ring
  const ringStart = sugarPos.clone().addScaledVector(u, 0.11);
  pushBond(target, sugarPos, ringStart, 0.020, 6);

  if (isPurine) {
    // 5-membered Imidazole ring proximal to sugar + fused 6-membered Pyrimidine ring toward H-bond center
    const r5 = new THREE.CylinderGeometry(0.105, 0.105, 0.036, 5);
    const p5 = sugarPos.clone().addScaledVector(u, 0.19).addScaledVector(v, 0.015);
    r5.applyMatrix4(new THREE.Matrix4().compose(p5, q, new THREE.Vector3(1.0, 1.0, 0.92)));
    target.push(r5);

    const r6 = new THREE.CylinderGeometry(0.132, 0.132, 0.038, 6);
    const p6 = sugarPos.clone().addScaledVector(u, 0.36).addScaledVector(v, -0.01);
    r6.applyMatrix4(new THREE.Matrix4().compose(p6, q, new THREE.Vector3(1.05, 1.0, 0.95)));
    target.push(r6);

    // Return H-bond donor/acceptor face position
    return sugarPos.clone().addScaledVector(u, 0.49);
  } else {
    // Single 6-membered hexagonal Pyrimidine ring
    const r6 = new THREE.CylinderGeometry(0.126, 0.126, 0.038, 6);
    const p6 = sugarPos.clone().addScaledVector(u, 0.23);
    r6.applyMatrix4(new THREE.Matrix4().compose(p6, q, new THREE.Vector3(1.0, 1.0, 0.95)));
    target.push(r6);

    if (base === 'T') {
      // Thymine hallmark: 5-Methyl (-CH3) substituent protruding into the Major Groove!
      const methyl = new THREE.SphereGeometry(0.044, 8, 7);
      const mp = p6.clone().addScaledVector(v, 0.135);
      methyl.translate(mp.x, mp.y, mp.z);
      target.push(methyl);
    }

    return sugarPos.clone().addScaledVector(u, 0.36);
  }
}

export class DnaChromatinModel {
  public readonly scene = new THREE.Scene();

  private readonly helixGroup = new THREE.Group();
  private readonly acetylBadges: THREE.Mesh[] = [];
  private readonly acetylMat: THREE.MeshPhysicalMaterial;
  private readonly hBondMat: THREE.MeshBasicMaterial;
  private readonly crebPhosphoMat: THREE.MeshBasicMaterial;
  private readonly mrnaMat: THREE.MeshPhysicalMaterial;
  private readonly ntpPoints: THREE.Points;
  private readonly ntpPos: Float32Array;
  private readonly ntpSeeds: Float32Array;
  private readonly mrnaCurve: THREE.CatmullRomCurve3;

  private readonly primary = new THREE.Color('#38bdf8');
  private readonly secondary = new THREE.Color('#e8c47a');
  private elapsed = 0;

  constructor() {
    this.scene.add(makeBackdrop());
    this.scene.fog = new THREE.FogExp2('#040712', 0.019);

    // High-clarity molecular studio lighting
    this.scene.add(new THREE.HemisphereLight('#e6f0ff', '#131c34', 0.92));
    const key = new THREE.DirectionalLight('#fff8ef', 1.45);
    key.position.set(4.8, 7.5, 6.6);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#67e8f9', 0.88);
    rim.position.set(-6.2, 3.2, -4.8);
    this.scene.add(rim);
    const fill = new THREE.DirectionalLight('#fde68a', 0.44);
    fill.position.set(1.5, -5.5, 3.8);
    this.scene.add(fill);

    /* =================================================================
       1. LEFT: HISTONE OCTAMER NUCLEOSOME (11 nm, 147 bp Superhelix)
       ================================================================= */
    const nucGroup = new THREE.Group();
    nucGroup.position.set(-3.08, -0.18, -0.05);
    nucGroup.rotation.set(0.32, 0.36, -0.18);

    // 8 Histone Subunits: 2 tiers × 4 quadrants (H3, H4, H2A, H2B × 2)
    const histoneAGeos: THREE.BufferGeometry[] = []; // H3/H4 tetramer (violet-indigo)
    const histoneBGeos: THREE.BufferGeometry[] = []; // H2A/H2B dimers (warm rose-plum)
    for (let tier = 0; tier < 2; tier++) {
      const yOff = tier === 0 ? 0.19 : -0.19;
      for (let q = 0; q < 4; q++) {
        const a0 = q * (Math.PI / 2) + tier * 0.32 + 0.06;
        const wedge = new THREE.CylinderGeometry(0.54, 0.54, 0.34, 12, 1, false, a0, Math.PI * 0.44);
        wedge.translate(0, yOff, 0);
        if (q % 2 === 0) histoneAGeos.push(wedge);
        else histoneBGeos.push(wedge);
      }
    }
    nucGroup.add(
      new THREE.Mesh(
        mergeClean(histoneAGeos),
        new THREE.MeshPhysicalMaterial({
          color: '#a78bfa',
          emissive: '#5b21b6',
          emissiveIntensity: 0.28,
          roughness: 0.32,
          clearcoat: 0.55,
        })
      )
    );
    nucGroup.add(
      new THREE.Mesh(
        mergeClean(histoneBGeos),
        new THREE.MeshPhysicalMaterial({
          color: '#f472b6',
          emissive: '#9d174d',
          emissiveIntensity: 0.26,
          roughness: 0.34,
          clearcoat: 0.55,
        })
      )
    );

    // 1.65 Turns of Superhelical Chromatin DNA coiled tightly around the Histone Octamer
    const coilPtsA: THREE.Vector3[] = [];
    const coilPtsB: THREE.Vector3[] = [];
    const coilRungGeos: THREE.BufferGeometry[] = [];
    const coilSteps = 54;
    for (let i = 0; i <= coilSteps; i++) {
      const u = i / coilSteps;
      const ang = u * Math.PI * 2 * 1.65 + 0.35;
      const yC = 0.36 - u * 0.76;
      const rC = 0.68;
      const center = new THREE.Vector3(Math.cos(ang) * rC, yC, Math.sin(ang) * rC);
      const radOut = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
      const localTwist = u * 36.0;
      const off = radOut
        .clone()
        .multiplyScalar(Math.cos(localTwist) * 0.085)
        .add(new THREE.Vector3(0, Math.sin(localTwist) * 0.085, 0));
      const pA = center.clone().add(off);
      const pB = center.clone().sub(off);
      coilPtsA.push(pA);
      coilPtsB.push(pB);
      if (i % 2 === 0) pushBond(coilRungGeos, pA, pB, 0.018, 5);
    }
    const coilCurveA = new THREE.CatmullRomCurve3(coilPtsA);
    const coilCurveB = new THREE.CatmullRomCurve3(coilPtsB);
    nucGroup.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(coilCurveA, 64, 0.032, 7, false),
        new THREE.MeshPhysicalMaterial({ color: '#38bdf8', roughness: 0.3, clearcoat: 0.6 })
      ),
      new THREE.Mesh(
        new THREE.TubeGeometry(coilCurveB, 64, 0.032, 7, false),
        new THREE.MeshPhysicalMaterial({ color: '#2dd4bf', roughness: 0.3, clearcoat: 0.6 })
      ),
      new THREE.Mesh(
        mergeClean(coilRungGeos),
        new THREE.MeshStandardMaterial({ color: '#fde68a', roughness: 0.4 })
      )
    );

    // Protruding Histone N-terminal Tails + Golden Epigenetic Acetyl Badges (H3K27ac / H4K16ac)
    const tailGeos: THREE.BufferGeometry[] = [];
    this.acetylMat = new THREE.MeshPhysicalMaterial({
      color: '#fde047',
      emissive: '#eab308',
      emissiveIntensity: 0.65,
      roughness: 0.2,
      clearcoat: 0.8,
    });
    const tailAngles = [0.4, 1.5, 2.6, 3.8, 4.9, 5.8];
    tailAngles.forEach((ta, idx) => {
      const ySign = idx % 2 === 0 ? 1 : -1;
      const p0 = new THREE.Vector3(Math.cos(ta) * 0.46, ySign * 0.34, Math.sin(ta) * 0.46);
      const p1 = new THREE.Vector3(Math.cos(ta + 0.2) * 0.78, ySign * 0.62, Math.sin(ta + 0.2) * 0.78);
      const p2 = new THREE.Vector3(Math.cos(ta + 0.35) * 1.04, ySign * 0.84, Math.sin(ta + 0.35) * 1.04);
      tailGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([p0, p1, p2]), 12, 0.018, 6, false));

      const badge = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), this.acetylMat);
      badge.position.copy(p2);
      this.acetylBadges.push(badge);
      nucGroup.add(badge);
    });
    nucGroup.add(
      new THREE.Mesh(
        mergeClean(tailGeos),
        new THREE.MeshStandardMaterial({ color: '#ddd6fe', roughness: 0.4 })
      )
    );
    this.scene.add(nucGroup);

    /* =================================================================
       2. HERO CRYSTALLOGRAPHIC B-DNA DOUBLE HELIX (2.0 nm, 24 Base Pairs)
       ================================================================= */
    const bpCount = CRE_SEQUENCE.length; // 24 bp (~2.3 helical turns)
    const xStart = -1.95;
    const bpRise = 0.232; // axial rise per bp (0.34 nm scaled)
    const helixR = 0.68;  // backbone radius (1.0 nm -> 2.0 nm diameter!)
    const twistPerBp = (Math.PI * 2) / 10.5; // 34.2857° right-handed B-DNA twist
    const grooveOffset = 2.41; // ~138° asymmetric strand offset -> true 2.2 nm Major & 1.2 nm Minor Grooves!

    const strand1Pts: THREE.Vector3[] = [new THREE.Vector3(-2.55, -0.46, 0.24)]; // linker from nucleosome
    const strand2Pts: THREE.Vector3[] = [new THREE.Vector3(-2.52, -0.64, 0.14)];

    const phosphateGeos: THREE.BufferGeometry[] = [];
    const sugarGeos: THREE.BufferGeometry[] = [];
    const baseGeos: Record<BaseCode, THREE.BufferGeometry[]> = { A: [], T: [], G: [], C: [] };
    const hBondGeos: THREE.BufferGeometry[] = [];
    const polarityGeos1: THREE.BufferGeometry[] = [];
    const polarityGeos2: THREE.BufferGeometry[] = [];

    const helixAxis = new THREE.Vector3(1, 0, 0);

    for (let i = 0; i < bpCount; i++) {
      const x = xStart + i * bpRise;
      const yCenter = 0.08 + 0.06 * Math.sin(i * 0.25);
      const theta1 = -0.55 + i * twistPerBp;
      const theta2 = theta1 + grooveOffset; // 138° -> authentic Major & Minor Grooves!

      const p1 = new THREE.Vector3(x, yCenter + Math.cos(theta1) * helixR, Math.sin(theta1) * helixR);
      const p2 = new THREE.Vector3(x, yCenter + Math.cos(theta2) * helixR, Math.sin(theta2) * helixR);
      strand1Pts.push(p1);
      strand2Pts.push(p2);

      // (a) Phosphate Groups (PO₄³⁻): central phosphorus + tetrahedral oxygen cluster
      for (const p of [p1, p2]) {
        const phos = new THREE.IcosahedronGeometry(0.072, 1);
        phos.translate(p.x, p.y, p.z);
        phosphateGeos.push(phos);
      }

      // (b) Pentagonal 2'-Deoxyribose Furanose Sugar Rings tucked inside each Phosphate
      const centerPt = new THREE.Vector3(x, yCenter, 0);
      const s1 = p1.clone().lerp(centerPt, 0.24);
      const s2 = p2.clone().lerp(centerPt, 0.24);

      for (const [p, s, ang] of [
        [p1, s1, theta1],
        [p2, s2, theta2],
      ] as const) {
        pushBond(sugarGeos, p, s, 0.022, 6); // C5'/C3' phosphodiester-sugar link
        const pentagon = new THREE.CylinderGeometry(0.082, 0.082, 0.028, 5);
        pentagon.rotateZ(Math.PI * 0.5);
        pentagon.rotateX(ang);
        pentagon.translate(s.x, s.y, s.z);
        sugarGeos.push(pentagon);
      }

      // (c) Nitrogenous Base Pair (Purine double-ring paired with Pyrimidine single-ring)
      const b1 = CRE_SEQUENCE[i];
      const b2 = COMPLEMENT[b1];
      const chord12 = new THREE.Vector3().subVectors(s2, s1);
      const chord21 = chord12.clone().negate();

      const face1 = pushNucleobase(baseGeos[b1], b1, s1, chord12, helixAxis);
      const face2 = pushNucleobase(baseGeos[b2], b2, s2, chord21, helixAxis);

      // (d) Explicit Hydrogen Bonds: 2 bridges for A=T, 3 bridges for G≡C!
      const hCount = b1 === 'G' || b1 === 'C' ? 3 : 2;
      const planePerp = new THREE.Vector3().crossVectors(helixAxis, chord12).normalize();
      for (let h = 0; h < hCount; h++) {
        const shift = (h - (hCount - 1) * 0.5) * 0.068;
        const hStart = face1.clone().addScaledVector(planePerp, shift);
        const hEnd = face2.clone().addScaledVector(planePerp, shift);
        // Dotted hydrogen-bond triplet along each H-bond bridge
        for (const frac of [0.25, 0.5, 0.75]) {
          const dot = new THREE.SphereGeometry(0.019, 7, 6);
          const dp = hStart.clone().lerp(hEnd, frac);
          dot.translate(dp.x, dp.y, dp.z);
          hBondGeos.push(dot);
        }
      }

      // Antiparallel 5'→3' directional arrowheads along both sugar-phosphate backbones
      if (i > 1 && i < bpCount - 1 && i % 5 === 2) {
        const prev1 = strand1Pts[strand1Pts.length - 2];
        const dir1 = p1.clone().sub(prev1).normalize(); // 5' -> 3' (+X)
        const cone1 = new THREE.ConeGeometry(0.072, 0.16, 10);
        const q1 = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir1);
        cone1.applyMatrix4(new THREE.Matrix4().compose(p1.clone().lerp(prev1, 0.5), q1, new THREE.Vector3(1, 1, 1)));
        polarityGeos1.push(cone1);

        const prev2 = strand2Pts[strand2Pts.length - 2];
        const dir2 = prev2.clone().sub(p2).normalize(); // Antiparallel 5' -> 3' (-X)!
        const cone2 = new THREE.ConeGeometry(0.072, 0.16, 10);
        const q2 = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir2);
        cone2.applyMatrix4(new THREE.Matrix4().compose(p2.clone().lerp(prev2, 0.5), q2, new THREE.Vector3(1, 1, 1)));
        polarityGeos2.push(cone2);
      }
    }

    // Phosphodiester Backbone Ribbons (Strand 1: 5'→3' Sky-Blue, Strand 2: 3'←5' Emerald-Teal)
    const curve1 = new THREE.CatmullRomCurve3(strand1Pts);
    const curve2 = new THREE.CatmullRomCurve3(strand2Pts);
    const s1Mat = new THREE.MeshPhysicalMaterial({
      color: '#38bdf8',
      emissive: '#0369a1',
      emissiveIntensity: 0.25,
      roughness: 0.28,
      clearcoat: 0.75,
    });
    const s2Mat = new THREE.MeshPhysicalMaterial({
      color: '#2dd4bf',
      emissive: '#0f766e',
      emissiveIntensity: 0.25,
      roughness: 0.28,
      clearcoat: 0.75,
    });
    this.helixGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(curve1, 120, 0.036, 8, false), s1Mat),
      new THREE.Mesh(new THREE.TubeGeometry(curve2, 120, 0.036, 8, false), s2Mat),
      new THREE.Mesh(mergeClean(polarityGeos1), s1Mat),
      new THREE.Mesh(mergeClean(polarityGeos2), s2Mat)
    );

    // PO₄³⁻ Phosphate Groups (warm golden-orange negatively charged outer spheres)
    this.helixGroup.add(
      new THREE.Mesh(
        mergeClean(phosphateGeos),
        new THREE.MeshPhysicalMaterial({
          color: '#f59e0b',
          emissive: '#b45309',
          emissiveIntensity: 0.32,
          roughness: 0.26,
          clearcoat: 0.7,
        })
      )
    );

    // Pentagonal 2'-Deoxyribose Sugar Rings (pearl-ivory pentagons)
    this.helixGroup.add(
      new THREE.Mesh(
        mergeClean(sugarGeos),
        new THREE.MeshPhysicalMaterial({
          color: '#e2e8f0',
          emissive: '#475569',
          emissiveIntensity: 0.18,
          roughness: 0.32,
          clearcoat: 0.5,
        })
      )
    );

    // 4 Color-Coded Nitrogenous Bases (A: Emerald, T: Coral-Rose, G: Azure, C: Amber-Gold)
    const baseColors: Record<BaseCode, [string, string]> = {
      A: ['#34d399', '#065f46'], // Adenine (Purine 2-ring)
      T: ['#fb7185', '#9f1239'], // Thymine (Pyrimidine 1-ring + methyl)
      G: ['#60a5fa', '#1e40af'], // Guanine (Purine 2-ring)
      C: ['#fbbf24', '#92400e'], // Cytosine (Pyrimidine 1-ring)
    };
    for (const code of ['A', 'T', 'G', 'C'] as BaseCode[]) {
      const [col, em] = baseColors[code];
      this.helixGroup.add(
        new THREE.Mesh(
          mergeClean(baseGeos[code]),
          new THREE.MeshPhysicalMaterial({
            color: col,
            emissive: em,
            emissiveIntensity: 0.3,
            roughness: 0.28,
            clearcoat: 0.65,
          })
        )
      );
    }

    // Hydrogen Bonds (2 bridges for A=T, 3 bridges for G≡C)
    this.hBondMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.92,
    });
    this.helixGroup.add(new THREE.Mesh(mergeClean(hBondGeos), this.hBondMat));

    this.scene.add(this.helixGroup);

    /* =================================================================
       3. p-CREB bZIP TRANSCRIPTION FACTOR IN MAJOR GROOVE & mRNA TRANSCRIPT
       ================================================================= */
    // Docked right into the wide Major Groove around the CRE palindrome (X ≈ +0.42)
    const crebGeos: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 24; k++) {
        const u = k / 24;
        // Upper coiled-coil leucine zipper stem -> lower basic scissor arms gripping Major Groove!
        const y = THREE.MathUtils.lerp(1.75, 0.32, u);
        const spread = u < 0.55 ? 0.11 : 0.11 + (u - 0.55) * 0.85;
        const twist = (1 - u) * Math.PI * 2.2 + (side > 0 ? 0 : Math.PI);
        const x = 0.42 + Math.cos(twist) * spread * (u > 0.55 ? side * 0.65 + 0.5 : 1.0);
        const z = 0.08 + Math.sin(twist) * spread;
        pts.push(new THREE.Vector3(x, y, z));
      }
      crebGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, 0.055, 8, false));
    }
    this.scene.add(
      new THREE.Mesh(
        mergeClean(crebGeos),
        new THREE.MeshPhysicalMaterial({
          color: '#c084fc',
          emissive: '#6b21a8',
          emissiveIntensity: 0.32,
          roughness: 0.26,
          clearcoat: 0.75,
        })
      )
    );

    // Ser133 Phosphorylation Badges on p-CREB (activated by synaptic CaMKII / ERK-MAPK cascade!)
    this.crebPhosphoMat = new THREE.MeshBasicMaterial({ color: '#fde047' });
    const pBadgeL = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 10), this.crebPhosphoMat);
    pBadgeL.position.set(0.28, 1.62, 0.14);
    const pBadgeR = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 10), this.crebPhosphoMat);
    pBadgeR.position.set(0.56, 1.62, -0.02);
    this.scene.add(pBadgeL, pBadgeR);

    // Nascent Plasticity mRNA Transcript (BDNF / Arc) peeling off downstream (X: +1.75 -> +3.55)
    this.mrnaCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.68, 0.25, 0.12),
      new THREE.Vector3(2.15, 0.78, 0.26),
      new THREE.Vector3(2.75, 1.24, 0.18),
      new THREE.Vector3(3.45, 1.56, 0.32),
    ]);
    const mrnaGeos: THREE.BufferGeometry[] = [new THREE.TubeGeometry(this.mrnaCurve, 32, 0.036, 8, false)];
    for (let r = 1; r <= 11; r++) {
      const u = r / 12;
      const pt = this.mrnaCurve.getPointAt(u);
      const riboBase = pt.clone().add(new THREE.Vector3(0.04, -0.15, 0.06 * Math.sin(r * 1.4)));
      pushBond(mrnaGeos, pt, riboBase, 0.018, 5);
    }
    this.mrnaMat = new THREE.MeshPhysicalMaterial({
      color: '#fb7185',
      emissive: '#e11d48',
      emissiveIntensity: 0.48,
      roughness: 0.26,
      clearcoat: 0.7,
    });
    this.scene.add(new THREE.Mesh(mergeClean(mrnaGeos), this.mrnaMat));

    // Streaming ribonucleotide / epigenetic nuclear signaling particles
    const ntpCount = 44;
    this.ntpPos = new Float32Array(ntpCount * 3);
    this.ntpSeeds = new Float32Array(ntpCount * 3);
    for (let i = 0; i < ntpCount; i++) {
      this.ntpSeeds[i * 3] = i / ntpCount;
      this.ntpSeeds[i * 3 + 1] = Math.sin(i * 12.9898) * 0.5 + 0.5;
      this.ntpSeeds[i * 3 + 2] = Math.cos(i * 78.233) * 0.5 + 0.5;
    }
    const ntpGeo = new THREE.BufferGeometry();
    ntpGeo.setAttribute('position', new THREE.BufferAttribute(this.ntpPos, 3));
    this.ntpPoints = new THREE.Points(
      ntpGeo,
      new THREE.PointsMaterial({
        color: '#fde047',
        size: 0.085,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.ntpPoints.frustumCulled = false;
    this.scene.add(this.ntpPoints);
  }

  public configure(ctx: MicroContext): void {
    this.primary.set(ctx.primary);
    this.secondary.set(ctx.secondary);
  }

  private readonly tmpPt = new THREE.Vector3();

  public update(dt: number, motionScale: number, _pixelRatio: number): void {
    const effDt = dt * (0.3 + 0.7 * motionScale);
    this.elapsed += effDt;

    // Gentle living torsional breathing of the B-DNA helix
    this.helixGroup.rotation.x = Math.sin(this.elapsed * 0.75) * 0.10;

    // Epigenetic Histone Tail Acetylation pulse & p-CREB activation glow
    const epiWave = 0.5 + 0.5 * Math.sin(this.elapsed * 2.4);
    this.acetylMat.emissiveIntensity = 0.45 + 0.55 * epiWave;
    this.acetylBadges.forEach((b, i) => {
      b.scale.setScalar(0.92 + 0.25 * Math.sin(this.elapsed * 2.6 + i));
    });

    this.hBondMat.opacity = 0.76 + 0.22 * Math.sin(this.elapsed * 3.1);
    this.crebPhosphoMat.color.set('#fde047').lerp(new THREE.Color('#ffffff'), epiWave * 0.55);
    this.mrnaMat.emissiveIntensity = 0.36 + 0.38 * (0.5 + 0.5 * Math.sin(this.elapsed * 2.8 - 0.8));

    // Streaming ribonucleotides gliding along the nascent mRNA transcript & nuclear halo
    const count = this.ntpSeeds.length / 3;
    for (let i = 0; i < count; i++) {
      const ph = this.ntpSeeds[i * 3];
      const s1 = this.ntpSeeds[i * 3 + 1];
      const s2 = this.ntpSeeds[i * 3 + 2];
      if (i < 18) {
        const u = (ph + this.elapsed * 0.32) % 1.0;
        this.mrnaCurve.getPointAt(u, this.tmpPt);
        this.ntpPos[i * 3] = this.tmpPt.x + (s1 - 0.5) * 0.12;
        this.ntpPos[i * 3 + 1] = this.tmpPt.y + (s2 - 0.5) * 0.12;
        this.ntpPos[i * 3 + 2] = this.tmpPt.z;
      } else {
        this.ntpPos[i * 3] = (s1 - 0.5) * 8.5;
        this.ntpPos[i * 3 + 1] = (s2 - 0.5) * 4.8 + Math.sin(this.elapsed * 0.8 + i) * 0.18;
        this.ntpPos[i * 3 + 2] = (ph - 0.5) * 3.6;
      }
    }
    (this.ntpPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  public labels(): MicroLabel[] {
    return [
      { text: '히스톤 8량체 뉴클레오좀 (11 nm)', position: new THREE.Vector3(-2.45, 1.48, 0.35) },
      { text: '히스톤 꼬리 아세틸화 (후성유전 개방)', position: new THREE.Vector3(-2.42, -1.68, 0.35) },
      { text: "인산(PO₄³⁻) · 디옥시리보스 골격 (5'↔3' 역평행)", position: new THREE.Vector3(-0.55, 0.96, 0.48) },
      { text: 'A=T 염기쌍 (2중 수소결합)', position: new THREE.Vector3(-1.18, -0.24, 0.76) },
      { text: 'G≡C 염기쌍 (3중 수소결합)', position: new THREE.Vector3(0.68, 0.24, 0.76) },
      { text: '주홈 (Major Groove · 2.2 nm)', position: new THREE.Vector3(-0.42, -1.22, 0.45) },
      { text: '부홈 (Minor Groove · 1.2 nm)', position: new THREE.Vector3(1.58, -1.22, 0.45) },
      { text: '전사인자 p-CREB (주홈 서열 결합)', position: new THREE.Vector3(0.48, 2.02, 0.25) },
      { text: '기억 유전자 mRNA 전사 (BDNF · Arc)', position: new THREE.Vector3(1.98, 1.48, 0.32) },
    ];
  }
}
