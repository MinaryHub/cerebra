import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MicroContext, MicroLabel } from './MicroWorld';

/**
 * Level 3 (~100 µm) — Single Neuron, CNS Glia, Nodes of Ranvier & Blood-Brain Barrier Unit.
 *
 * Bridges the 1,000× gap between the 1 mm 6-layer cortical column (Level 2) and the 1 µm
 * single chemical synapse (Level 4):
 *  - Central translucent Pyramidal Neuron (~20 µm soma) revealing intracellular organelles:
 *      · Double-membrane Nucleus & glowing Nucleolus
 *      · Perinuclear Nissl bodies (rough ER cisternae), Golgi ribbons & Mitochondria
 *      · Region-adaptive morphology (M1 Giant Betz cell, V1 Gennari horizontal afferents, Hippocampus CA)
 *  - Apical & Basal Dendritic Arbors studded with ~88 sculpted mushroom/thin Dendritic Spines,
 *    incoming presynaptic collaterals, and a highlighted Hero Tripartite Spine ("→ 1 µm 시냅스")
 *  - Axon Hillock & Axon Initial Segment (AIS) Na⁺ ignition zone → Myelinated Axon with multi-lip
 *    paranodal sheaths and exposed Nodes of Ranvier replaying live Saltatory Conduction
 *  - All 3 major CNS Glial Cell lineages in functional 3D contact:
 *      · Protoplasmic Astrocyte bridging tripartite spines to perivascular BBB endfeet (with live Ca²⁺ wave)
 *      · Oligodendrocyte extending cytoplasmic arms directly wrapping 6 myelin internodes
 *      · Ramified Microglia gently scanning the synaptic parenchyma
 *  - Semi-cutaway Cerebral Capillary (~8 µm lumen) showing the Blood-Brain Barrier (BBB) triad
 *    (Endothelial tight-junction lattice + Pericyte contractile claws + Astrocyte endfeet) and
 *    single-file biconcave Erythrocytes (RBCs) accelerating during neurovascular coupling.
 */

const UNIT_CYCLE = 4.6; // seconds per integrated physiological firing + neurovascular cycle

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Safely merges BufferGeometries retaining position, normal, and optional aParam attribute. */
function mergeClean(geos: THREE.BufferGeometry[], keepParam = false): THREE.BufferGeometry {
  const norm = geos.map((g) => {
    const out = g.index ? g.toNonIndexed() : g.clone();
    if (keepParam && !out.attributes.aParam) {
      const n = (out.attributes.position as THREE.BufferAttribute).count;
      out.setAttribute('aParam', new THREE.BufferAttribute(new Float32Array(n), 1));
    }
    for (const k of Object.keys(out.attributes)) {
      if (k !== 'position' && k !== 'normal' && !(keepParam && k === 'aParam')) {
        out.deleteAttribute(k);
      }
    }
    g.dispose();
    return out;
  });
  const merged = mergeGeometries(norm, false);
  for (const g of norm) g.dispose();
  return merged ?? new THREE.BufferGeometry();
}

/** Tags a TubeGeometry with normalized [t0..t1] longitudinal parameter in `aParam`. */
function tagTubeParam(g: THREE.BufferGeometry, tubular: number, radial: number, t0: number, t1: number): THREE.BufferGeometry {
  const count = (g.attributes.position as THREE.BufferAttribute).count;
  const arr = new Float32Array(count);
  const ring = radial + 1;
  for (let i = 0; i <= tubular; i++) {
    const val = t0 + (t1 - t0) * (i / tubular);
    arr.fill(val, i * ring, Math.min(count, (i + 1) * ring));
  }
  g.setAttribute('aParam', new THREE.BufferAttribute(arr, 1));
  return g;
}

/** Deep tissue observatory backdrop dome (NaN-safe). */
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
        vec3 col = mix(vec3(0.012, 0.020, 0.038), vec3(0.038, 0.068, 0.125), smoothstep(0.08, 0.92, t));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(76, 28, 16), mat);
  m.renderOrder = -10;
  m.frustumCulled = false;
  return m;
}

/** Sculpted high-resolution translucent Pyramidal Soma with fluted basal skirt and apical neck. */
function buildHeroSomaGeometry(): THREE.BufferGeometry {
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.095, -0.68), // axon hillock junction
    new THREE.Vector2(0.18, -0.52),
    new THREE.Vector2(0.42, -0.34),
    new THREE.Vector2(0.64, -0.14),  // broad pyramidal basal skirt
    new THREE.Vector2(0.66, 0.06),
    new THREE.Vector2(0.54, 0.28),
    new THREE.Vector2(0.38, 0.52),
    new THREE.Vector2(0.24, 0.78),
    new THREE.Vector2(0.15, 1.04),   // apical trunk transition
  ];
  const geo = new THREE.LatheGeometry(profile, 32);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const skirtWeight = Math.max(0, 1.0 - Math.abs(y + 0.05) * 1.45);
    const flute = 1.0 + 0.11 * Math.cos(a * 3.0 + 0.4) * skirtWeight;
    pos.setXYZ(i, x * flute, y, z * flute);
  }
  geo.computeVertexNormals();
  return geo;
}

/** True physiological biconcave disc geometry for Red Blood Cells (Erythrocytes). */
function buildErythrocyteGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 18;
  // Upper half profile from center (r=0) to outer rim (r=1) and back to bottom center
  for (let i = 0; i <= steps; i++) {
    const u = i / steps; // 0..1
    const r = Math.sin(u * Math.PI);
    // Evans & Fung physiological biconcave thickness formula
    const r2 = r * r;
    const halfThick = 0.5 * Math.sqrt(Math.max(0, 1.0 - r2)) * (0.15 + 0.52 * r2 - 0.24 * r2 * r2);
    const sign = u <= 0.5 ? 1 : -1;
    pts.push(new THREE.Vector2(Math.max(0.002, r * 0.34), sign * halfThick * 0.78));
  }
  const geo = new THREE.LatheGeometry(pts, 22);
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted mushroom dendritic spine geometry (slender neck + bulbous postsynaptic head). */
function buildSpineGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.016, 0.0),
    new THREE.Vector2(0.018, 0.08),
    new THREE.Vector2(0.022, 0.14),
    new THREE.Vector2(0.064, 0.19),
    new THREE.Vector2(0.068, 0.24),
    new THREE.Vector2(0.038, 0.275),
    new THREE.Vector2(0.002, 0.285),
  ];
  const g = new THREE.LatheGeometry(pts, 12);
  g.computeVertexNormals();
  return g;
}

/** Multi-lamellar myelin internode sheath with paranoid end-loops suggesting concentric wraps. */
function buildMyelinInternodeGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.056, -0.50),
    new THREE.Vector2(0.095, -0.47),
    new THREE.Vector2(0.125, -0.42),
    new THREE.Vector2(0.138, -0.34),
    new THREE.Vector2(0.142, 0.0),
    new THREE.Vector2(0.138, 0.34),
    new THREE.Vector2(0.125, 0.42),
    new THREE.Vector2(0.095, 0.47),
    new THREE.Vector2(0.056, 0.50),
  ];
  const g = new THREE.LatheGeometry(pts, 20);
  g.computeVertexNormals();
  return g;
}

/** Translucent Fresnel biological membrane shader supporting traveling wave along `aParam`. */
function makeWaveMembraneMaterial(baseHex: string, opacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBase: { value: new THREE.Color(baseHex) },
      uGlow: { value: new THREE.Color('#ffffff') },
      uOpacity: { value: opacity },
      uFlash: { value: 0 },
      uWavePos: { value: -5.0 },
      uWaveWidth: { value: 0.22 },
      uWaveAmp: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aParam;
      varying float vParam;
      varying float vFres;
      varying float vLit;
      void main() {
        vParam = aParam;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalMatrix * normal;
        n = n / max(length(n), 1e-5);
        vec3 vDir = -mv.xyz / max(length(mv.xyz), 1e-5);
        vFres = pow(max(1.0 - abs(dot(n, vDir)), 1e-4), 1.65);
        vLit = 0.45 + 0.55 * max(dot(n, normalize(vec3(0.45, 0.72, 0.52))), 0.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uBase;
      uniform vec3 uGlow;
      uniform float uOpacity;
      uniform float uFlash;
      uniform float uWavePos;
      uniform float uWaveWidth;
      uniform float uWaveAmp;
      varying float vParam;
      varying float vFres;
      varying float vLit;
      void main() {
        float d = (vParam - uWavePos) / max(uWaveWidth, 0.02);
        float wave = exp(-(d * d)) * uWaveAmp;
        float excite = clamp(uFlash + wave, 0.0, 1.5);
        vec3 col = uBase * (0.35 + 0.55 * vLit + 0.95 * vFres) + mix(uBase, uGlow, 0.65) * excite * 0.95;
        float a = clamp(uOpacity * (0.28 + 0.72 * vFres) + excite * 0.34, 0.0, 0.96);
        gl_FragColor = vec4(col, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export class NeurovascularUnitModel {
  public readonly scene = new THREE.Scene();

  private readonly somaGroup = new THREE.Group();
  private readonly somaMat: THREE.ShaderMaterial;
  private readonly dendriteMat: THREE.ShaderMaterial;
  private readonly aisMat: THREE.MeshBasicMaterial;
  private readonly astroMat: THREE.ShaderMaterial;
  private readonly ranvierMat: THREE.MeshBasicMaterial;
  private readonly ranvierMeshes: THREE.Mesh[] = [];
  private readonly nodePositions: THREE.Vector3[] = [];
  private readonly axonCurve: THREE.CatmullRomCurve3;
  private readonly apPulse: THREE.Mesh;
  private readonly afferentCurves: THREE.CatmullRomCurve3[] = [];
  private readonly afferentPulses: THREE.Mesh[] = [];
  private readonly targetBeacon: THREE.Mesh;
  private readonly spineMesh: THREE.InstancedMesh;
  private readonly myelinMesh: THREE.InstancedMesh;
  private readonly myelinBaseMatrices: THREE.Matrix4[] = [];
  private readonly capillaryWallMat: THREE.ShaderMaterial;
  private readonly rbcMesh: THREE.InstancedMesh;
  private readonly rbcCurve: THREE.CatmullRomCurve3;
  private readonly rbcPhases: Float32Array;
  private readonly microgliaGroup = new THREE.Group();
  private readonly dustPoints: THREE.Points;

  private readonly primary = new THREE.Color('#38bdf8');
  private readonly secondary = new THREE.Color('#e8c47a');
  private readonly ntColor = new THREE.Color('#38bdf8');
  private regionId = '';
  private elapsed = 0;
  private rbcTravel = 0;

  private readonly tmpPt = new THREE.Vector3();
  private readonly tmpTan = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpQ2 = new THREE.Quaternion();
  private readonly tmpS = new THREE.Vector3(1, 1, 1);
  private readonly tmpM = new THREE.Matrix4();

  constructor() {
    const rand = seeded(100100);
    this.scene.add(makeBackdrop());
    this.scene.fog = new THREE.FogExp2('#050913', 0.022);

    // Balanced 3-point biomedical studio lighting
    this.scene.add(new THREE.HemisphereLight('#e8f2ff', '#101b30', 0.85));
    const key = new THREE.DirectionalLight('#fff5eb', 1.38);
    key.position.set(5.2, 7.4, 6.2);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#67e8f9', 0.85);
    rim.position.set(-6.0, 2.8, -4.8);
    this.scene.add(rim);
    const warmFill = new THREE.DirectionalLight('#fecdd3', 0.45);
    warmFill.position.set(3.5, -4.5, 3.0);
    this.scene.add(warmFill);

    const somaPos = new THREE.Vector3(-0.45, 0.55, 0.0);

    /* =================================================================
       1. HERO PYRAMIDAL NEURON SOMA & INTRACELLULAR ORGANELLES
       ================================================================= */
    this.somaGroup.position.copy(somaPos);
    const somaGeo = buildHeroSomaGeometry();
    const sCount = (somaGeo.attributes.position as THREE.BufferAttribute).count;
    const sParam = new Float32Array(sCount);
    const sPosAttr = somaGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sCount; i++) {
      sParam[i] = THREE.MathUtils.clamp((sPosAttr.getY(i) + 0.68) / 1.72, 0, 1) * 0.18;
    }
    somaGeo.setAttribute('aParam', new THREE.BufferAttribute(sParam, 1));

    this.somaMat = makeWaveMembraneMaterial('#38bdf8', 0.52);
    const somaMesh = new THREE.Mesh(somaGeo, this.somaMat);
    somaMesh.renderOrder = 7;
    this.somaGroup.add(somaMesh);

    // Nucleus (double-layered nuclear envelope) & glowing Nucleolus inside the soma
    const nucleusMat = new THREE.MeshPhysicalMaterial({
      color: '#93c5fd',
      emissive: '#1d4ed8',
      emissiveIntensity: 0.35,
      roughness: 0.25,
      clearcoat: 0.6,
      transparent: true,
      opacity: 0.68,
    });
    const nucleus = new THREE.Mesh(new THREE.SphereGeometry(0.31, 24, 18), nucleusMat);
    nucleus.position.set(0, 0.02, 0);
    nucleus.renderOrder = 4;
    this.somaGroup.add(nucleus);

    const nucleolus = new THREE.Mesh(
      new THREE.SphereGeometry(0.115, 16, 12),
      new THREE.MeshBasicMaterial({ color: '#fef08a' })
    );
    nucleolus.position.set(0.07, 0.05, 0.06);
    nucleolus.renderOrder = 3;
    this.somaGroup.add(nucleolus);

    // Pulsing violet-gold chromatin portal ring inside the nucleus (bridge to Level 6: 2 nm Genomic B-DNA!)
    this.nucleusBeacon = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.015, 10, 32),
      new THREE.MeshBasicMaterial({
        color: '#c084fc',
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.nucleusBeacon.position.set(0, 0.02, 0);
    this.nucleusBeacon.renderOrder = 8;
    this.somaGroup.add(this.nucleusBeacon);

    // Nissl Bodies (Rough ER perinuclear cisternae shells) & Apical Golgi Ribbon Stack
    const erGeos: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 5; k++) {
      const r = 0.37 + (k % 2) * 0.07;
      const arc = new THREE.TorusGeometry(r, 0.024, 8, 22, Math.PI * 0.72);
      arc.rotateX(0.5 + k * 0.45);
      arc.rotateY(k * 1.25);
      arc.translate(0, -0.04 + (k - 2) * 0.08, 0);
      erGeos.push(arc);
    }
    const erMesh = new THREE.Mesh(
      mergeClean(erGeos),
      new THREE.MeshStandardMaterial({
        color: '#c4b5fd',
        emissive: '#6d28d9',
        emissiveIntensity: 0.35,
        roughness: 0.4,
      })
    );
    erMesh.renderOrder = 5;
    this.somaGroup.add(erMesh);

    // Golgi Apparatus stack at the base of the apical dendrite
    const golgiGeos: THREE.BufferGeometry[] = [];
    for (let g = 0; g < 4; g++) {
      const arch = new THREE.TorusGeometry(0.16 + g * 0.032, 0.018, 7, 16, Math.PI * 0.85);
      arch.rotateX(Math.PI * 0.42);
      arch.translate(0.04, 0.42 + g * 0.055, 0.08);
      golgiGeos.push(arch);
    }
    const golgiMesh = new THREE.Mesh(
      mergeClean(golgiGeos),
      new THREE.MeshStandardMaterial({
        color: '#fcd34d',
        emissive: '#d97706',
        emissiveIntensity: 0.4,
        roughness: 0.32,
      })
    );
    golgiMesh.renderOrder = 5;
    this.somaGroup.add(golgiMesh);

    this.scene.add(this.somaGroup);

    /* =================================================================
       2. APICAL & BASAL DENDRITIC ARBORS + SCULPTED DENDRITIC SPINES
       ================================================================= */
    const dendGeos: THREE.BufferGeometry[] = [];
    const spineSites: { pos: THREE.Vector3; dir: THREE.Vector3; scale: number }[] = [];

    const addDendriteBranch = (
      pts: THREE.Vector3[],
      rStart: number,
      rEnd: number,
      t0: number,
      t1: number,
      harvestSpines: boolean
    ) => {
      const curve = new THREE.CatmullRomCurve3(pts);
      const segs = 22;
      const radial = 7;
      const g = new THREE.TubeGeometry(curve, segs, 1.0, radial, false);
      // Taper radius smoothly from rStart to rEnd
      const pos = g.attributes.position as THREE.BufferAttribute;
      const ring = radial + 1;
      const center = new THREE.Vector3();
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        curve.getPointAt(u, center);
        const rad = THREE.MathUtils.lerp(rStart, rEnd, u);
        for (let j = 0; j < ring; j++) {
          const idx = i * ring + j;
          pos.setXYZ(
            idx,
            center.x + (pos.getX(idx) - center.x) * rad,
            center.y + (pos.getY(idx) - center.y) * rad,
            center.z + (pos.getZ(idx) - center.z) * rad
          );
        }
      }
      g.computeVertexNormals();
      tagTubeParam(g, segs, radial, t0, t1);
      dendGeos.push(g);

      if (harvestSpines) {
        const nSp = Math.max(4, Math.floor(curve.getLength() * 3.8));
        for (let s = 1; s <= nSp; s++) {
          const u = 0.14 + (s / (nSp + 1)) * 0.8;
          const pt = curve.getPointAt(u);
          const tan = curve.getTangentAt(u);
          const perp = new THREE.Vector3(rand() - 0.5, (rand() - 0.5) * 0.6, rand() - 0.5).cross(tan);
          if (perp.lengthSq() > 1e-3) {
            perp.normalize();
            const rad = THREE.MathUtils.lerp(rStart, rEnd, u);
            spineSites.push({
              pos: pt.clone().addScaledVector(perp, rad * 0.85),
              dir: perp,
              scale: 0.78 + rand() * 0.45,
            });
          }
        }
      }
      return curve;
    };

    // Main Apical Trunk ascending toward Layer I
    addDendriteBranch(
      [
        new THREE.Vector3(-0.45, 1.48, 0.0),
        new THREE.Vector3(-0.42, 2.25, 0.05),
        new THREE.Vector3(-0.48, 3.08, -0.04),
        new THREE.Vector3(-0.44, 3.78, 0.02),
      ],
      0.145,
      0.068,
      0.16,
      0.75,
      true
    );

    // Hero right-oblique apical dendrite carrying our highlighted 1 µm Target Tripartite Spine!
    const heroBranch = addDendriteBranch(
      [
        new THREE.Vector3(-0.43, 1.98, 0.04),
        new THREE.Vector3(0.12, 2.24, 0.28),
        new THREE.Vector3(0.75, 2.55, 0.46),
        new THREE.Vector3(1.38, 2.92, 0.54),
      ],
      0.088,
      0.032,
      0.30,
      0.85,
      true
    );

    // Left oblique & Apical Tuft branches
    addDendriteBranch(
      [
        new THREE.Vector3(-0.46, 2.45, 0.0),
        new THREE.Vector3(-1.12, 2.82, 0.25),
        new THREE.Vector3(-1.78, 3.25, 0.38),
      ],
      0.076,
      0.028,
      0.42,
      0.88,
      true
    );
    addDendriteBranch(
      [
        new THREE.Vector3(-0.44, 3.74, 0.02),
        new THREE.Vector3(0.22, 4.25, 0.22),
        new THREE.Vector3(0.88, 4.62, 0.32),
      ],
      0.065,
      0.024,
      0.74,
      1.0,
      true
    );
    addDendriteBranch(
      [
        new THREE.Vector3(-0.44, 3.74, 0.02),
        new THREE.Vector3(-1.08, 4.22, -0.18),
        new THREE.Vector3(-1.75, 4.58, -0.32),
      ],
      0.065,
      0.024,
      0.74,
      1.0,
      true
    );

    // 5 Basal Dendrites radiating from the pyramidal skirt
    const basalAngles = [0.28, 1.38, 2.45, 3.65, 5.15];
    for (const ang of basalAngles) {
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);
      addDendriteBranch(
        [
          new THREE.Vector3(-0.45 + dx * 0.48, 0.36, dz * 0.48),
          new THREE.Vector3(-0.45 + dx * 1.15, 0.14, dz * 1.05),
          new THREE.Vector3(-0.45 + dx * 1.82, -0.16, dz * 1.55),
          new THREE.Vector3(-0.45 + dx * 2.35, -0.38, dz * 1.92),
        ],
        0.078,
        0.024,
        0.18,
        0.85,
        true
      );
    }

    this.dendriteMat = makeWaveMembraneMaterial('#38bdf8', 0.62);
    const dendMesh = new THREE.Mesh(mergeClean(dendGeos, true), this.dendriteMat);
    dendMesh.renderOrder = 6;
    this.scene.add(dendMesh);

    // Instanced sculpted Mushroom Dendritic Spines
    const spineCount = Math.min(88, spineSites.length);
    this.spineMesh = new THREE.InstancedMesh(
      buildSpineGeometry(),
      new THREE.MeshPhysicalMaterial({
        color: '#7dd3fc',
        emissive: '#0284c7',
        emissiveIntensity: 0.35,
        roughness: 0.28,
        transparent: true,
        opacity: 0.85,
      }),
      spineCount
    );
    for (let i = 0; i < spineCount; i++) {
      const st = spineSites[i];
      this.tmpQ.setFromUnitVectors(this.tmpUp, st.dir);
      this.tmpS.setScalar(st.scale);
      this.tmpM.compose(st.pos, this.tmpQ, this.tmpS);
      this.spineMesh.setMatrixAt(i, this.tmpM);
    }
    this.spineMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.spineMesh);

    // Highlighted Hero Tripartite Spine Synapse (bridge to Level 4: 1 µm Synapse!)
    const heroAnchor = heroBranch.getPointAt(0.46);
    const heroSpineDir = new THREE.Vector3(0.18, 0.86, 0.46).normalize();
    const heroSpineTip = heroAnchor.clone().addScaledVector(heroSpineDir, 0.38);

    const heroSpine = new THREE.Mesh(
      buildSpineGeometry(),
      new THREE.MeshPhysicalMaterial({
        color: '#67e8f9',
        emissive: '#06b6d4',
        emissiveIntensity: 0.55,
        roughness: 0.2,
        clearcoat: 0.7,
      })
    );
    heroSpine.position.copy(heroAnchor);
    heroSpine.quaternion.setFromUnitVectors(this.tmpUp, heroSpineDir);
    heroSpine.scale.setScalar(1.45);
    this.scene.add(heroSpine);

    // Presynaptic Bouton & Incoming Afferent Collaterals
    const heroBoutonPos = heroSpineTip.clone().addScaledVector(heroSpineDir, 0.14);
    const boutonMat = new THREE.MeshPhysicalMaterial({
      color: '#fcd34d',
      emissive: '#d97706',
      emissiveIntensity: 0.48,
      roughness: 0.26,
      transparent: true,
      opacity: 0.88,
    });
    const heroBouton = new THREE.Mesh(new THREE.SphereGeometry(0.135, 18, 14), boutonMat);
    heroBouton.position.copy(heroBoutonPos);
    this.scene.add(heroBouton);

    // Pulsing golden portal beacon around the Hero 1 µm Synapse
    this.targetBeacon = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.016, 10, 32),
      new THREE.MeshBasicMaterial({
        color: '#fde047',
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.targetBeacon.position.copy(heroSpineTip);
    this.scene.add(this.targetBeacon);

    // 3 Incoming Presynaptic Afferent Axons delivering EPSPs
    const affDefs: THREE.Vector3[][] = [
      [
        new THREE.Vector3(-2.8, 3.85, 0.65),
        new THREE.Vector3(-1.4, 3.12, 0.58),
        new THREE.Vector3(-0.3, 2.72, 0.48),
        heroBoutonPos.clone(),
      ],
      [
        new THREE.Vector3(-3.4, 1.55, -0.45),
        new THREE.Vector3(-2.3, 1.15, -0.15),
        new THREE.Vector3(-1.35, 0.72, 0.42),
      ],
      [
        new THREE.Vector3(1.1, 4.75, -0.6),
        new THREE.Vector3(0.45, 3.92, -0.25),
        new THREE.Vector3(-0.35, 3.22, -0.02),
      ],
    ];
    const affGeos: THREE.BufferGeometry[] = [];
    for (const pts of affDefs) {
      const c = new THREE.CatmullRomCurve3(pts);
      this.afferentCurves.push(c);
      affGeos.push(new THREE.TubeGeometry(c, 22, 0.022, 6, false));
      const pulse = new THREE.Mesh(
        new THREE.SphereGeometry(0.068, 10, 8),
        new THREE.MeshBasicMaterial({
          color: '#fef08a',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      this.afferentPulses.push(pulse);
      this.scene.add(pulse);
    }
    this.scene.add(
      new THREE.Mesh(
        mergeClean(affGeos),
        new THREE.MeshBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.34 })
      )
    );

    /* =================================================================
       3. AXON INITIAL SEGMENT (AIS), MYELIN INTERNODES & NODES OF RANVIER
       ================================================================= */
    const axonPts = [
      new THREE.Vector3(-0.45, -0.12, 0.0),  // hillock exit
      new THREE.Vector3(-0.46, -0.76, 0.05), // end of AIS
      new THREE.Vector3(-0.62, -1.48, 0.18),
      new THREE.Vector3(-0.98, -2.25, 0.32),
      new THREE.Vector3(-1.52, -2.98, 0.38),
      new THREE.Vector3(-2.22, -3.65, 0.26),
      new THREE.Vector3(-3.05, -4.25, 0.08),
    ];
    this.axonCurve = new THREE.CatmullRomCurve3(axonPts);
    const axonCore = new THREE.Mesh(
      new THREE.TubeGeometry(this.axonCurve, 56, 0.052, 10, false),
      new THREE.MeshPhysicalMaterial({
        color: '#bae6fd',
        emissive: '#0284c7',
        emissiveIntensity: 0.32,
        roughness: 0.3,
      })
    );
    this.scene.add(axonCore);

    // AIS (Axon Initial Segment): dense Nav1.6 sodium channel collar where AP ignites!
    const aisCurve = new THREE.CatmullRomCurve3([
      this.axonCurve.getPointAt(0.03),
      this.axonCurve.getPointAt(0.08),
      this.axonCurve.getPointAt(0.135),
    ]);
    this.aisMat = new THREE.MeshBasicMaterial({
      color: '#fbbf24',
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const aisCollar = new THREE.Mesh(new THREE.TubeGeometry(aisCurve, 14, 0.088, 12, false), this.aisMat);
    this.scene.add(aisCollar);

    // 5 Multi-Lamellar Myelin Internodes + 4 Nodes of Ranvier along hero axon + 1 neighbor internode
    const internodeSpans: [number, number][] = [
      [0.17, 0.31],
      [0.34, 0.48],
      [0.51, 0.65],
      [0.68, 0.82],
      [0.85, 0.98],
    ];
    const myelinSites: { pos: THREE.Vector3; tan: THREE.Vector3; len: number }[] = [];
    for (let s = 0; s < internodeSpans.length; s++) {
      const [u0, u1] = internodeSpans[s];
      const p0 = this.axonCurve.getPointAt(u0);
      const p1 = this.axonCurve.getPointAt(u1);
      const pMid = this.axonCurve.getPointAt((u0 + u1) * 0.5);
      const segVec = p1.clone().sub(p0);
      myelinSites.push({ pos: pMid, tan: segVec.clone().normalize(), len: segVec.length() });

      if (s < internodeSpans.length - 1) {
        const uNode = (u1 + internodeSpans[s + 1][0]) * 0.5;
        this.nodePositions.push(this.axonCurve.getPointAt(uNode));
      }
    }

    // Secondary passing myelinated axon to demonstrate multi-axon oligodendrocyte myelination
    const neighborAxon = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-3.35, -0.45, -0.95),
      new THREE.Vector3(-3.05, -1.65, -0.82),
      new THREE.Vector3(-2.85, -2.95, -0.72),
    ]);
    this.scene.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(neighborAxon, 22, 0.042, 8, false),
        new THREE.MeshStandardMaterial({ color: '#93c5fd', roughness: 0.4 })
      )
    );
    const nbMid = neighborAxon.getPointAt(0.5);
    const nbTan = neighborAxon.getTangentAt(0.5);
    myelinSites.push({ pos: nbMid, tan: nbTan, len: 0.95 });

    this.myelinMesh = new THREE.InstancedMesh(
      buildMyelinInternodeGeometry(),
      new THREE.MeshPhysicalMaterial({
        color: '#e0f2fe',
        emissive: '#38bdf8',
        emissiveIntensity: 0.16,
        roughness: 0.22,
        clearcoat: 0.85,
        transparent: true,
        opacity: 0.64,
        depthWrite: false,
      }),
      myelinSites.length
    );
    myelinSites.forEach((ms, idx) => {
      this.tmpQ.setFromUnitVectors(this.tmpUp, ms.tan);
      this.tmpS.set(1.0, ms.len, 1.0);
      const mat = new THREE.Matrix4().compose(ms.pos, this.tmpQ, this.tmpS);
      this.myelinBaseMatrices.push(mat);
      this.myelinMesh.setMatrixAt(idx, mat);
    });
    this.myelinMesh.instanceMatrix.needsUpdate = true;
    this.myelinMesh.renderOrder = 8;
    this.scene.add(this.myelinMesh);

    // Exposed Nodes of Ranvier (individual glowing Na⁺ channel collars so each hops sequentially!)
    this.ranvierMat = new THREE.MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const nodeGeo = new THREE.TorusGeometry(0.082, 0.025, 10, 20);
    for (let n = 0; n < this.nodePositions.length; n++) {
      const np = this.nodePositions[n];
      // Approximate tangent along axon
      const uApprox = 0.325 + n * 0.17;
      const tan = this.axonCurve.getTangentAt(Math.min(0.95, uApprox));
      const nm = new THREE.Mesh(nodeGeo, this.ranvierMat.clone());
      nm.position.copy(np);
      nm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tan);
      this.ranvierMeshes.push(nm);
      this.scene.add(nm);
    }

    // Saltatory Action-Potential spark sphere racing down the axon
    this.apPulse = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 14, 12),
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.apPulse.renderOrder = 12;
    this.scene.add(this.apPulse);

    /* =================================================================
       4. OLIGODENDROCYTE (Myelinating CNS Glial Cell wrapping internodes)
       ================================================================= */
    const oligoPos = new THREE.Vector3(-2.28, -1.72, -0.32);
    const oligoGeos: THREE.BufferGeometry[] = [];
    const oligoSoma = new THREE.SphereGeometry(0.38, 22, 16);
    oligoSoma.scale(1.12, 0.92, 0.98);
    oligoSoma.translate(oligoPos.x, oligoPos.y, oligoPos.z);
    oligoGeos.push(oligoSoma);

    for (const ms of myelinSites) {
      const midArm = oligoPos.clone().lerp(ms.pos, 0.52);
      midArm.y += 0.18;
      midArm.z += (rand() - 0.5) * 0.25;
      const armCurve = new THREE.CatmullRomCurve3([oligoPos.clone(), midArm, ms.pos.clone()]);
      oligoGeos.push(new THREE.TubeGeometry(armCurve, 18, 0.036, 7, false));
    }
    const oligoMesh = new THREE.Mesh(
      mergeClean(oligoGeos),
      new THREE.MeshPhysicalMaterial({
        color: '#c4b5fd',
        emissive: '#7c3aed',
        emissiveIntensity: 0.24,
        roughness: 0.3,
        clearcoat: 0.65,
        transparent: true,
        opacity: 0.72,
      })
    );
    oligoMesh.renderOrder = 6;
    this.scene.add(oligoMesh);

    const oligoNucleus = new THREE.Mesh(
      new THREE.SphereGeometry(0.17, 14, 12),
      new THREE.MeshBasicMaterial({ color: '#ede9fe', transparent: true, opacity: 0.8 })
    );
    oligoNucleus.position.copy(oligoPos);
    this.scene.add(oligoNucleus);

    /* =================================================================
       5. PROTOPLASMIC ASTROCYTE (Tripartite Synapse -> Perivascular Endfeet)
       ================================================================= */
    const astroPos = new THREE.Vector3(1.32, 1.05, 0.14);
    const astroGeos: THREE.BufferGeometry[] = [];

    // Star-shaped astrocyte soma tagged at aParam = 0.45
    const astroSoma = new THREE.IcosahedronGeometry(0.42, 3);
    const aPos = astroSoma.attributes.position as THREE.BufferAttribute;
    const aParamArr = new Float32Array(aPos.count).fill(0.45);
    for (let i = 0; i < aPos.count; i++) {
      const vx = aPos.getX(i);
      const vy = aPos.getY(i);
      const vz = aPos.getZ(i);
      const star = 1.0 + 0.16 * Math.sin(vx * 7.0) * Math.cos(vy * 7.0);
      aPos.setXYZ(i, vx * star + astroPos.x, vy * star + astroPos.y, vz * star + astroPos.z);
    }
    astroSoma.computeVertexNormals();
    astroSoma.setAttribute('aParam', new THREE.BufferAttribute(aParamArr, 1));
    astroGeos.push(astroSoma);

    // Perisynaptic processes (aParam: 0.0 -> 0.45) cradling Hero 1 µm Spine & neighboring dendrites
    const synArms: THREE.Vector3[][] = [
      [heroSpineTip.clone().add(new THREE.Vector3(0.12, -0.06, -0.08)), new THREE.Vector3(0.95, 1.68, 0.25), astroPos.clone()],
      [new THREE.Vector3(0.18, 2.35, 0.32), new THREE.Vector3(0.82, 1.82, 0.22), astroPos.clone()],
      [new THREE.Vector3(0.35, 0.35, 0.55), new THREE.Vector3(0.88, 0.68, 0.35), astroPos.clone()],
      [new THREE.Vector3(1.15, 2.38, -0.25), new THREE.Vector3(1.25, 1.72, -0.05), astroPos.clone()],
    ];
    for (const pts of synArms) {
      const c = new THREE.CatmullRomCurve3(pts);
      astroGeos.push(tagTubeParam(new THREE.TubeGeometry(c, 18, 0.044, 7, false), 18, 7, 0.0, 0.45));
    }
    // Delicate perisynaptic cradle cup around the Hero 1 µm Tripartite Spine
    const cradle = new THREE.SphereGeometry(0.19, 14, 10, 0, Math.PI * 1.15, 0.2, Math.PI * 0.7);
    cradle.rotateY(-0.8);
    cradle.translate(heroSpineTip.x + 0.04, heroSpineTip.y - 0.02, heroSpineTip.z - 0.04);
    const crCount = (cradle.attributes.position as THREE.BufferAttribute).count;
    cradle.setAttribute('aParam', new THREE.BufferAttribute(new Float32Array(crCount).fill(0.02), 1));
    astroGeos.push(cradle);

    // Perivascular processes & cuff-like Endfeet (aParam: 0.45 -> 1.0) clasping the BBB Capillary!
    const endfootY = [2.05, 0.85, -0.32];
    endfootY.forEach((ey, idx) => {
      const targetX = 2.74 + idx * 0.04;
      const targetZ = -0.10 + idx * 0.03;
      const arm = new THREE.CatmullRomCurve3([
        astroPos.clone(),
        new THREE.Vector3(2.05, (astroPos.y + ey) * 0.5 + 0.12, 0.08),
        new THREE.Vector3(targetX, ey, targetZ),
      ]);
      astroGeos.push(tagTubeParam(new THREE.TubeGeometry(arm, 18, 0.064, 8, false), 18, 8, 0.45, 0.95));

      // Curved cuff-like perivascular endfoot pad hugging capillary outer wall
      const cuff = new THREE.CylinderGeometry(0.55, 0.55, 0.44, 18, 1, true, -Math.PI * 0.85, Math.PI * 0.92);
      cuff.translate(3.22, ey, -0.12);
      const cCnt = (cuff.attributes.position as THREE.BufferAttribute).count;
      cuff.setAttribute('aParam', new THREE.BufferAttribute(new Float32Array(cCnt).fill(0.98), 1));
      astroGeos.push(cuff);
    });

    this.astroMat = makeWaveMembraneMaterial('#2dd4bf', 0.56);
    this.astroMat.uniforms.uGlow.value.set('#fde047');
    const astroMesh = new THREE.Mesh(mergeClean(astroGeos, true), this.astroMat);
    astroMesh.renderOrder = 7;
    this.scene.add(astroMesh);

    const astroNucleus = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 14, 12),
      new THREE.MeshBasicMaterial({ color: '#99f6e4', transparent: true, opacity: 0.78 })
    );
    astroNucleus.position.copy(astroPos);
    this.scene.add(astroNucleus);

    /* =================================================================
       6. BLOOD-BRAIN BARRIER (BBB) CUTAWAY CAPILLARY, PERICYTE & RBCs
       ================================================================= */
    const capPts = [
      new THREE.Vector3(3.32, 4.45, -0.22),
      new THREE.Vector3(3.24, 2.25, -0.14),
      new THREE.Vector3(3.20, 0.25, -0.10),
      new THREE.Vector3(3.25, -1.95, -0.14),
      new THREE.Vector3(3.36, -4.35, -0.24),
    ];
    this.rbcCurve = new THREE.CatmullRomCurve3(capPts);

    // Semi-cutaway Endothelial Tube with procedural Tight Junction (Claudin/Occludin) cellular seams!
    const capWallGeo = new THREE.CylinderGeometry(0.48, 0.48, 8.8, 32, 44, true, Math.PI * 0.34, Math.PI * 1.42);
    const cwPos = capWallGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cwPos.count; i++) {
      const y = cwPos.getY(i);
      const u = THREE.MathUtils.clamp((4.4 - y) / 8.8, 0, 1);
      const cPt = this.rbcCurve.getPointAt(u);
      cwPos.setXYZ(i, cwPos.getX(i) + cPt.x, y, cwPos.getZ(i) + cPt.z);
    }
    capWallGeo.computeVertexNormals();

    this.capillaryWallMat = new THREE.ShaderMaterial({
      uniforms: {
        uPulse: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vPos;
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          vPos = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vView = -mv.xyz / max(length(mv.xyz), 1e-5);
          vNormal = normalMatrix * normal;
          vNormal = vNormal / max(length(vNormal), 1e-5);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uPulse;
        varying vec3 vPos;
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          vec3 N = vNormal / max(length(vNormal), 1e-5);
          if (!gl_FrontFacing) N = -N;
          float lit = 0.42 + 0.58 * max(dot(N, normalize(vec3(0.4, 0.7, 0.6))), 0.0);
          float fres = pow(max(1.0 - abs(dot(N, vView)), 1e-4), 1.6);

          // Procedural endothelial cell mosaic & glowing BBB Tight Junction seams
          float ang = atan(vPos.z + 0.12, vPos.x - 3.22);
          float seamA = abs(sin(vPos.y * 2.3 + sin(ang * 2.0) * 0.7));
          float seamB = abs(sin(ang * 3.0 + cos(vPos.y * 1.6) * 0.8));
          float tightJunction = (1.0 - smoothstep(0.0, 0.075, seamA)) + (1.0 - smoothstep(0.0, 0.085, seamB));
          tightJunction = clamp(tightJunction, 0.0, 1.0);

          vec3 endoCol = mix(vec3(0.44, 0.11, 0.16), vec3(0.76, 0.24, 0.30), lit);
          vec3 tjCol = mix(vec3(0.96, 0.72, 0.58), vec3(1.0, 0.92, 0.75), uPulse);
          vec3 col = mix(endoCol, tjCol, tightJunction * (0.42 + 0.35 * uPulse)) + vec3(0.85, 0.38, 0.42) * fres * 0.45;
          gl_FragColor = vec4(col, 0.86);
        }
      `,
      transparent: true,
      side: THREE.DoubleSide,
    });
    const capWall = new THREE.Mesh(capWallGeo, this.capillaryWallMat);
    capWall.renderOrder = 3;
    this.scene.add(capWall);

    // Translucent outer Basement Membrane glass cylinder completing the anterior cutaway window
    const bmGeo = new THREE.CylinderGeometry(0.515, 0.515, 8.8, 28, 24, true);
    const bmPos = bmGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < bmPos.count; i++) {
      const y = bmPos.getY(i);
      const u = THREE.MathUtils.clamp((4.4 - y) / 8.8, 0, 1);
      const cPt = this.rbcCurve.getPointAt(u);
      bmPos.setXYZ(i, bmPos.getX(i) + cPt.x, y, bmPos.getZ(i) + cPt.z);
    }
    bmGeo.computeVertexNormals();
    const bmMesh = new THREE.Mesh(
      bmGeo,
      new THREE.MeshPhysicalMaterial({
        color: '#fda4af',
        roughness: 0.18,
        clearcoat: 0.9,
        transparent: true,
        opacity: 0.13,
        depthWrite: false,
      })
    );
    bmMesh.renderOrder = 9;
    this.scene.add(bmMesh);

    // Pericyte (contractile mural cell hugging the BBB capillary wall with circumferential claws)
    const pericyteGeos: THREE.BufferGeometry[] = [];
    const periBody = new THREE.CapsuleGeometry(0.14, 0.62, 6, 12);
    periBody.rotateZ(0.08);
    periBody.translate(2.74, -1.35, 0.18);
    pericyteGeos.push(periBody);

    for (const cy of [-0.95, -1.35, -1.75, -2.15]) {
      const claw = new THREE.TorusGeometry(0.51, 0.036, 7, 18, Math.PI * 1.05);
      claw.rotateX(Math.PI / 2);
      claw.rotateY(0.55);
      claw.translate(3.23, cy, -0.13);
      pericyteGeos.push(claw);
    }
    const pericyteMesh = new THREE.Mesh(
      mergeClean(pericyteGeos),
      new THREE.MeshPhysicalMaterial({
        color: '#fb923c',
        emissive: '#9a3412',
        emissiveIntensity: 0.25,
        roughness: 0.38,
        clearcoat: 0.45,
      })
    );
    pericyteMesh.renderOrder = 6;
    this.scene.add(pericyteMesh);

    // Single-file Biconcave Red Blood Cells (Erythrocytes) flowing inside the capillary lumen!
    const rbcCount = 9;
    this.rbcPhases = new Float32Array(rbcCount);
    for (let i = 0; i < rbcCount; i++) this.rbcPhases[i] = i / rbcCount;
    this.rbcMesh = new THREE.InstancedMesh(
      buildErythrocyteGeometry(),
      new THREE.MeshPhysicalMaterial({
        color: '#dc2626',
        emissive: '#7f1d1d',
        emissiveIntensity: 0.32,
        roughness: 0.28,
        metalness: 0.04,
        clearcoat: 0.72,
        clearcoatRoughness: 0.2,
      }),
      rbcCount
    );
    this.rbcMesh.renderOrder = 5;
    this.scene.add(this.rbcMesh);

    /* =================================================================
       7. RAMIFIED MICROGLIA (Resident CNS Immune Surveillance Cell)
       ================================================================= */
    const microPos = new THREE.Vector3(-2.35, 1.95, 0.28);
    this.microgliaGroup.position.copy(microPos);
    const mgGeos: THREE.BufferGeometry[] = [];
    const mgSoma = new THREE.SphereGeometry(0.22, 16, 12);
    mgSoma.scale(1.25, 0.85, 0.9);
    mgGeos.push(mgSoma);

    const mgDirs = [
      new THREE.Vector3(0.85, 0.45, 0.2),
      new THREE.Vector3(-0.78, 0.58, -0.15),
      new THREE.Vector3(0.55, -0.72, 0.28),
      new THREE.Vector3(-0.72, -0.52, 0.32),
      new THREE.Vector3(0.12, 0.92, -0.25),
    ];
    for (const d of mgDirs) {
      const dir = d.clone().normalize();
      const p1 = dir.clone().multiplyScalar(0.52);
      const p2 = dir.clone().multiplyScalar(0.95).add(new THREE.Vector3(0.08, -0.06, 0.05));
      const trunk = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), p1, p2]);
      mgGeos.push(new THREE.TubeGeometry(trunk, 12, 0.024, 6, false));
      // Fine forked surveillance tips
      for (const sgn of [-1, 1]) {
        const forkDir = dir.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), sgn * 0.58);
        const fork = new THREE.CatmullRomCurve3([p1.clone(), p1.clone().addScaledVector(forkDir, 0.48)]);
        mgGeos.push(new THREE.TubeGeometry(fork, 6, 0.014, 5, false));
      }
    }
    const mgMesh = new THREE.Mesh(
      mergeClean(mgGeos),
      new THREE.MeshPhysicalMaterial({
        color: '#f472b6',
        emissive: '#be185d',
        emissiveIntensity: 0.28,
        roughness: 0.35,
        transparent: true,
        opacity: 0.82,
      })
    );
    this.microgliaGroup.add(mgMesh);
    this.scene.add(this.microgliaGroup);

    /* =================================================================
       8. INTRACELLULAR MITOCHONDRIA & EXTRACELLULAR INTERSTITIAL HAZE
       ================================================================= */
    const mitoSites: [THREE.Vector3, THREE.Vector3][] = [
      [new THREE.Vector3(-0.18, 0.32, 0.22), new THREE.Vector3(0.2, 1, 0.1)],
      [new THREE.Vector3(-0.72, 0.42, 0.15), new THREE.Vector3(-0.3, 1, 0.2)],
      [new THREE.Vector3(-0.42, 1.32, 0.02), new THREE.Vector3(0.05, 1, 0.05)],
      [new THREE.Vector3(-0.44, 2.35, 0.04), new THREE.Vector3(0.0, 1, 0.05)],
      [new THREE.Vector3(0.22, 2.28, 0.28), new THREE.Vector3(0.8, 0.45, 0.3)],
      [new THREE.Vector3(-0.46, -0.38, 0.02), new THREE.Vector3(0, -1, 0.08)],
      [new THREE.Vector3(-0.82, -1.88, 0.26), new THREE.Vector3(-0.45, -1, 0.18)],
      [new THREE.Vector3(1.38, 1.15, 0.22), new THREE.Vector3(0.8, 0.3, 0.2)],
      [new THREE.Vector3(2.15, 1.48, 0.08), new THREE.Vector3(0.9, 0.35, -0.1)],
    ];
    const mitoMesh = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(0.036, 0.13, 5, 10),
      new THREE.MeshStandardMaterial({
        color: '#fb923c',
        emissive: '#ea580c',
        emissiveIntensity: 0.48,
        roughness: 0.35,
      }),
      mitoSites.length
    );
    mitoSites.forEach(([mp, md], idx) => {
      this.tmpQ.setFromUnitVectors(this.tmpUp, md.clone().normalize());
      this.tmpS.setScalar(1.0);
      this.tmpM.compose(mp, this.tmpQ, this.tmpS);
      mitoMesh.setMatrixAt(idx, this.tmpM);
    });
    mitoMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(mitoMesh);

    // Subtle interstitial fluid (ISF) ions & extracellular matrix shimmer
    const dustCount = 260;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (rand() - 0.5) * 10.5;
      dustPos[i * 3 + 1] = (rand() - 0.5) * 9.5;
      dustPos[i * 3 + 2] = (rand() - 0.5) * 6.5;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    this.dustPoints = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({
        color: '#93c5fd',
        size: 0.045,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.scene.add(this.dustPoints);
  }

  public configure(ctx: MicroContext): void {
    this.regionId = ctx.regionId ?? '';
    this.primary.set(ctx.primary);
    this.secondary.set(ctx.secondary);
    this.ntColor.set(ctx.ntColor);

    this.somaMat.uniforms.uBase.value.copy(this.primary);
    this.somaMat.uniforms.uGlow.value.copy(this.secondary).lerp(new THREE.Color('#ffffff'), 0.45);
    this.dendriteMat.uniforms.uBase.value.copy(this.primary);
    this.dendriteMat.uniforms.uGlow.value.copy(this.secondary).lerp(new THREE.Color('#ffffff'), 0.45);

    const spMat = this.spineMesh.material as THREE.MeshPhysicalMaterial;
    spMat.color.copy(this.primary).lerp(new THREE.Color('#ffffff'), 0.35);
    spMat.emissive.copy(this.primary);

    // Region-adaptive single-neuron histology:
    //  - M1: Giant Betz pyramidal soma (1.26× broader soma + 1.24× thicker corticospinal myelin wraps)
    //  - Hippocampus: Elongated CA pyramidal cell profile
    const isM1 = this.regionId === 'm1';
    const isHippo = this.regionId === 'hippocampus';
    this.somaGroup.scale.set(
      isM1 ? 1.26 : isHippo ? 0.96 : 1.0,
      isM1 ? 1.18 : isHippo ? 1.14 : 1.0,
      isM1 ? 1.26 : 1.0
    );

    const myelinThickness = isM1 ? 1.26 : 1.0;
    this.myelinBaseMatrices.forEach((base, idx) => {
      this.tmpM.copy(base);
      if (idx < 5) {
        this.tmpM.scale(new THREE.Vector3(myelinThickness, 1.0, myelinThickness));
      }
      this.myelinMesh.setMatrixAt(idx, this.tmpM);
    });
    this.myelinMesh.instanceMatrix.needsUpdate = true;
  }

  public update(dt: number, motionScale: number, _pixelRatio: number): void {
    const effDt = dt * (0.3 + 0.7 * motionScale);
    this.elapsed += effDt;
    const t = this.elapsed % UNIT_CYCLE;

    // 1. Afferent Presynaptic Volley (t = 0.0 .. 0.95 s) -> Dendritic EPSP integration
    const affActive = t < 0.95;
    const affU = THREE.MathUtils.clamp(t / 0.92, 0, 1);
    for (let i = 0; i < this.afferentCurves.length; i++) {
      const pm = this.afferentPulses[i];
      const mat = pm.material as THREE.MeshBasicMaterial;
      if (affActive) {
        const localU = THREE.MathUtils.clamp((t - i * 0.12) / 0.78, 0, 1);
        this.afferentCurves[i].getPointAt(localU, pm.position);
        mat.opacity = Math.sin(localU * Math.PI) * 0.95;
      } else {
        mat.opacity = 0;
      }
    }

    // 2. AIS Ignition (t = 0.88 .. 1.35 s) & Somatic Depolarization Flash
    const aisFire = t >= 0.85 && t <= 1.45 ? Math.sin(((t - 0.85) / 0.6) * Math.PI) : 0;
    this.aisMat.opacity = 0.42 + aisFire * 0.58;
    this.aisMat.color.set('#fbbf24').lerp(new THREE.Color('#ffffff'), aisFire * 0.75);
    this.somaMat.uniforms.uFlash.value = aisFire * 0.85 + (affActive ? affU * 0.22 : 0);

    // 3. Upward Backpropagating Action Potential (bAP) across Apical & Basal Dendrites (t = 0.95 .. 2.15 s)
    if (t >= 0.95 && t <= 2.25) {
      const bapU = (t - 0.95) / 1.15;
      this.dendriteMat.uniforms.uWavePos.value = bapU;
      this.dendriteMat.uniforms.uWaveAmp.value = 1.15 * (1.0 - 0.35 * Math.min(1, bapU));
    } else {
      this.dendriteMat.uniforms.uWavePos.value = -5.0;
      this.dendriteMat.uniforms.uWaveAmp.value = 0.0;
    }

    // 4. Saltatory Conduction down Myelinated Axon & Sequential Node-of-Ranvier Flashes (t = 1.0 .. 1.95 s)
    const apMat = this.apPulse.material as THREE.MeshBasicMaterial;
    if (t >= 0.98 && t <= 1.95) {
      const raw = (t - 0.98) / 0.92;
      // Step-like saltatory velocity profile: fast glide under myelin, brief dwell at each Node of Ranvier
      const saltatoryU = THREE.MathUtils.clamp(0.12 + raw * 0.88 + 0.022 * Math.sin(raw * Math.PI * 8.0), 0.1, 0.99);
      this.axonCurve.getPointAt(saltatoryU, this.apPulse.position);
      apMat.opacity = Math.sin(Math.min(1, raw) * Math.PI) * 0.98;
      this.apPulse.scale.setScalar(0.85 + 0.45 * Math.abs(Math.cos(raw * Math.PI * 4.0)));
    } else {
      apMat.opacity = 0;
    }

    for (let n = 0; n < this.ranvierMeshes.length; n++) {
      const nodePeak = 1.16 + n * 0.18;
      const distT = (t - nodePeak) / 0.14;
      const flash = Math.exp(-(distT * distT));
      const nm = this.ranvierMeshes[n];
      const nMat = nm.material as THREE.MeshBasicMaterial;
      nMat.opacity = 0.48 + flash * 0.52;
      nMat.color.set('#fde047').lerp(new THREE.Color('#ffffff'), flash * 0.8);
      nm.scale.setScalar(1.0 + flash * 0.42);
    }

    // 5. Astrocyte Ca²⁺ Wave from Tripartite Spine -> Soma -> Perivascular BBB Endfeet (t = 1.45 .. 3.45 s)
    if (t >= 1.45 && t <= 3.55) {
      const caU = (t - 1.45) / 1.95;
      this.astroMat.uniforms.uWavePos.value = caU;
      this.astroMat.uniforms.uWaveWidth.value = 0.26;
      this.astroMat.uniforms.uWaveAmp.value = Math.sin(Math.min(1, caU) * Math.PI) * 1.1;
    } else {
      this.astroMat.uniforms.uWavePos.value = -5.0;
      this.astroMat.uniforms.uWaveAmp.value = 0.0;
    }

    // 6. Neurovascular Coupling: BBB Tight-Junction Shimmer & Single-File Erythrocyte Acceleration (t = 2.5 .. 4.4 s)
    const nvcSurge = t >= 2.45 && t <= 4.45 ? Math.sin(((t - 2.45) / 2.0) * Math.PI) : 0;
    this.capillaryWallMat.uniforms.uPulse.value = nvcSurge;

    this.rbcTravel = (this.rbcTravel + effDt * (0.11 + nvcSurge * 0.12)) % 1.0;
    for (let i = 0; i < this.rbcPhases.length; i++) {
      const u = (this.rbcPhases[i] + this.rbcTravel) % 1.0;
      this.rbcCurve.getPointAt(u, this.tmpPt);
      this.rbcCurve.getTangentAt(u, this.tmpTan);
      this.tmpQ.setFromUnitVectors(this.tmpUp, this.tmpTan);
      // Slight natural parachute/tilt orientation inside microcapillary lumen
      this.tmpQ2.setFromAxisAngle(
        new THREE.Vector3(1, 0, 0.4).normalize(),
        0.52 + 0.18 * Math.sin(this.elapsed * 1.8 + i * 1.3)
      );
      this.tmpQ.multiply(this.tmpQ2);
      this.tmpS.setScalar(0.96);
      this.tmpM.compose(this.tmpPt, this.tmpQ, this.tmpS);
      this.rbcMesh.setMatrixAt(i, this.tmpM);
    }
    this.rbcMesh.instanceMatrix.needsUpdate = true;
    (this.rbcMesh.material as THREE.MeshPhysicalMaterial).emissiveIntensity = 0.28 + nvcSurge * 0.26;

    // 7. Hero 1 µm Synapse Target Beacon, Nuclear DNA Beacon & Gentle Microglia Surveillance Motion
    const beaconPulse = 0.5 + 0.5 * Math.sin(this.elapsed * 3.4);
    this.targetBeacon.scale.setScalar(0.92 + 0.24 * beaconPulse);
    this.targetBeacon.rotation.y = this.elapsed * 0.9;
    this.targetBeacon.rotation.x = 0.4 + 0.2 * Math.sin(this.elapsed * 1.2);
    (this.targetBeacon.material as THREE.MeshBasicMaterial).opacity = 0.45 + 0.4 * beaconPulse;

    this.nucleusBeacon.rotation.z = this.elapsed * 1.1;
    this.nucleusBeacon.rotation.x = 0.5 + 0.25 * Math.cos(this.elapsed * 1.3);
    (this.nucleusBeacon.material as THREE.MeshBasicMaterial).opacity = 0.42 + 0.42 * (1 - beaconPulse);

    this.microgliaGroup.rotation.z = 0.04 * Math.sin(this.elapsed * 0.95);
    this.microgliaGroup.rotation.y = 0.05 * Math.cos(this.elapsed * 0.75);
  }

  private readonly nucleusBeacon: THREE.Mesh;

  public labels(): MicroLabel[] {
    const somaText =
      this.regionId === 'm1'
        ? '거대 Betz 세포체 · 니슬소체 (M1)'
        : this.regionId === 'hippocampus'
          ? '해마 CA 피라미드 세포체 · 니슬소체'
          : '피라미드 세포체 · 니슬소체';
    return [
      { text: somaText, position: new THREE.Vector3(-1.05, 0.95, 0.45) },
      { text: '축삭기시부 (AIS · 발화 시작점)', position: new THREE.Vector3(-0.48, -0.58, 0.35) },
      { text: '희소돌기아교세포 (수초 형성)', position: new THREE.Vector3(-2.35, -1.62, 0.15) },
      { text: '수초 · 랑비에 결절 (도약전도)', position: new THREE.Vector3(-1.35, -2.85, 0.48) },
      { text: '성상교세포 · 혈관종족 (Ca²⁺ 파동)', position: new THREE.Vector3(1.48, 1.38, 0.35) },
      { text: '혈액뇌장벽 모세혈관 · 적혈구 (BBB)', position: new THREE.Vector3(3.25, 0.55, 0.35) },
      { text: '미세아교세포 (면역 감시)', position: new THREE.Vector3(-2.38, 2.38, 0.35) },
    ];
  }
}
