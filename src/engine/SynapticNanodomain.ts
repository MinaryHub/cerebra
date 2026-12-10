import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MicroContext, MicroLabel, NtKind } from './MicroWorld';

/**
 * Level 5 (~10 nm) — Molecular Nanomachinery of the Synaptic Active Zone & Postsynaptic Density.
 *
 * The deepest magnification level (×10,000,000 relative to the 10 cm whole brain), resolving
 * individual macromolecular protein complexes across the ~20 nm synaptic cleft:
 *  - Individual dual-leaflet Phospholipid Bilayer molecules (polar headgroups + twin acyl tails)
 *    forming the presynaptic active zone, postsynaptic membrane, and cutaway 40 nm synaptic vesicle
 *  - Rotary V-ATPase Proton Pump & VGLUT vesicular transporter loading neurotransmitters
 *  - 4-Helix SNARE Complex (Synaptobrevin, Syntaxin-1, SNAP-25 ×2) + Synaptotagmin-1 C2A/C2B Ca²⁺
 *    sensor executing live N→C zippering and lipid fusion-pore opening
 *  - Voltage-gated Ca_v2.1 channel tethered ~15 nm from the vesicle via RIM / Munc13 scaffold
 *  - Trans-synaptic Neurexin–Neuroligin adhesion bridges locking the 20 nm cleft in alignment
 *  - Multi-subunit Postsynaptic Receptors (cryo-EM ATD/LBD clamshells + TMD pore):
 *      · Excitatory: Tetrameric AMPA (fast Na⁺) + Coincidence-detector NMDA with live voltage-driven
 *        Mg²⁺ pore-unblocking and Ca²⁺ influx
 *      · Inhibitory: Pentameric GABA_A Cl⁻ channel anchored on Gephyrin
 *      · Metabotropic: 7-TM GPCR with dissociating intracellular Gα·Gβγ heterotrimer
 *  - Postsynaptic Density lattice (PSD-95 PDZ pillars, GKAP/Shank/Homer cross-links, double-helical
 *    F-Actin filament) and the 12-subunit ring-shaped CaMKII Holoenzyme blooming upon Ca²⁺ activation
 *    (Thr286 autophosphorylation — the molecular physical substrate of LTP & memory).
 */

const NANO_CYCLE = 5.6; // seconds per molecular fusion -> Mg2+ unblock -> CaMKII LTP cycle

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Safely merges BufferGeometries retaining position and normal attributes. */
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

/** Cryo-EM dark molecular studio backdrop dome (NaN-safe). */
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
        vec3 col = mix(vec3(0.010, 0.018, 0.036), vec3(0.032, 0.058, 0.112), smoothstep(0.05, 0.95, t));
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

/**
 * Single Phospholipid Molecule Geometry:
 * Polar phosphate/choline headgroup at (0, 0, 0) + two hydrophobic fatty-acid acyl tails
 * (one straight saturated sn-1 tail, one slightly cis-kinked unsaturated sn-2 tail) extending along -Y.
 */
function buildPhospholipidGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const head = new THREE.SphereGeometry(0.058, 9, 7);
  parts.push(head);

  const tail1 = new THREE.CylinderGeometry(0.015, 0.013, 0.17, 5);
  tail1.translate(-0.022, -0.105, 0);
  parts.push(tail1);

  const tail2Upper = new THREE.CylinderGeometry(0.015, 0.014, 0.085, 5);
  tail2Upper.translate(0.022, -0.062, 0);
  parts.push(tail2Upper);

  const tail2Lower = new THREE.CylinderGeometry(0.014, 0.012, 0.09, 5);
  tail2Lower.rotateZ(0.28);
  tail2Lower.translate(0.035, -0.142, 0.008);
  parts.push(tail2Lower);

  return mergeClean(parts);
}

/** Builds an alpha-helical ribbon tube along Y from y0 to y1 around (cx, cz). */
function buildHelixRibbon(
  cx: number,
  cz: number,
  y0: number,
  y1: number,
  helicalRadius: number,
  tubeRadius: number,
  turns: number,
  phaseOffset: number
): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const steps = 32;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const ang = phaseOffset + u * turns * Math.PI * 2;
    const y = THREE.MathUtils.lerp(y0, y1, u);
    pts.push(new THREE.Vector3(cx + Math.cos(ang) * helicalRadius, y, cz + Math.sin(ang) * helicalRadius));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, tubeRadius, 7, false);
}

/** Builds a cryo-EM style tetrameric glutamate receptor (ATD + LBD clamshells + TMD 4-helix pore). */
function buildTetramericReceptorGeometry(tallATD: boolean): THREE.BufferGeometry {
  const geos: THREE.BufferGeometry[] = [];
  for (let s = 0; s < 4; s++) {
    const ang = (s / 4) * Math.PI * 2 + Math.PI * 0.25;
    const rx = Math.cos(ang);
    const rz = Math.sin(ang);

    // Transmembrane pore helix domain (TMD) sitting inside the postsynaptic lipid bilayer
    const tmd = new THREE.CapsuleGeometry(0.082, 0.28, 5, 10);
    tmd.rotateZ(rx * 0.08);
    tmd.translate(rx * 0.145, -0.02, rz * 0.145);
    geos.push(tmd);

    // Ligand-Binding Clamshell Domain (LBD upper D1 + lower D2 lobes facing the cleft)
    const lbdLower = new THREE.SphereGeometry(0.105, 12, 10);
    lbdLower.scale(1.1, 0.78, 0.95);
    lbdLower.translate(rx * 0.175, 0.24, rz * 0.175);
    geos.push(lbdLower);

    const lbdUpper = new THREE.SphereGeometry(0.11, 12, 10);
    lbdUpper.scale(1.15, 0.82, 0.95);
    lbdUpper.translate(rx * 0.20, 0.39, rz * 0.20);
    geos.push(lbdUpper);

    // Amino-Terminal Domain (ATD) dimer-of-dimers crown rising into the 20 nm cleft
    const atdY = tallATD ? 0.64 : 0.58;
    const atdSpread = s % 2 === 0 ? 0.22 : 0.16;
    const atd = new THREE.CapsuleGeometry(0.095, tallATD ? 0.18 : 0.13, 5, 10);
    atd.rotateZ(-rx * 0.18);
    atd.translate(rx * atdSpread, atdY, rz * atdSpread);
    geos.push(atd);
  }
  return mergeClean(geos);
}

/** Glowing round molecular ion / neurotransmitter particle material (NaN-safe). */
function makeMoleculePointsMaterial(baseSize: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSize: { value: baseSize },
      uPixelRatio: { value: 1 },
    },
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
        gl_PointSize = clamp(uSize * uPixelRatio * (160.0 / max(-mv.z, 0.6)), 2.0, 36.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float sphere = smoothstep(0.49, 0.06, d);
        float spec = smoothstep(0.24, 0.0, length(gl_PointCoord - vec2(0.38, 0.36)));
        float a = sphere * vAlpha;
        if (a < 0.004) discard;
        vec3 col = mix(vColor, vec3(1.0), spec * 0.58);
        gl_FragColor = vec4(col * a, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

interface LipidSite {
  x: number;
  yBase: number;
  z: number;
  flip: boolean;
  yaw: number;
}

export class SynapticNanodomainModel {
  public readonly scene = new THREE.Scene();

  private readonly preBilayer: THREE.InstancedMesh;
  private readonly preSites: LipidSite[] = [];
  private readonly postBilayer: THREE.InstancedMesh;
  private readonly postSites: LipidSite[] = [];

  private readonly vesicleGroup = new THREE.Group();
  private readonly vAtpaseRotor: THREE.Mesh;
  private readonly snareGroup = new THREE.Group();
  private readonly sytMat: THREE.MeshPhysicalMaterial;

  private readonly ampaGroup = new THREE.Group();
  private readonly ampaMat: THREE.MeshPhysicalMaterial;
  private readonly nmdaGroup = new THREE.Group();
  private readonly nmdaMat: THREE.MeshPhysicalMaterial;
  private readonly mgIonMesh: THREE.Mesh;
  private readonly gAlphaMesh: THREE.Mesh;

  private readonly camkiiHub: THREE.Mesh;
  private readonly camkiiPetals: THREE.Mesh[] = [];
  private readonly camkiiPetalMat: THREE.MeshPhysicalMaterial;

  private readonly particlePoints: THREE.Points;
  private readonly particlePos: Float32Array;
  private readonly particleAlpha: Float32Array;
  private readonly particleColor: Float32Array;
  private readonly particleSeeds: Float32Array;
  private readonly ntCount = 96;
  private readonly caPreCount = 26;
  private readonly postIonCount = 46;

  private readonly primary = new THREE.Color('#38bdf8');
  private readonly secondary = new THREE.Color('#e8c47a');
  private readonly ntColor = new THREE.Color('#38bdf8');
  private readonly ionColor = new THREE.Color('#fde047');
  private ntKind: NtKind = 'excitatory';
  private ntName = '글루탐산';
  private elapsed = 0;

  private readonly tmpM = new THREE.Matrix4();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpE = new THREE.Euler();
  private readonly tmpP = new THREE.Vector3();
  private readonly tmpS = new THREE.Vector3(1, 1, 1);
  private readonly tmpC = new THREE.Color();

  constructor() {
    const rand = seeded(101010);
    this.scene.add(makeBackdrop());
    this.scene.fog = new THREE.FogExp2('#040812', 0.02);

    // Structural-biology cryo-EM lighting: crisp overhead key, cyan molecular rim, warm cytoplasmic fill
    this.scene.add(new THREE.HemisphereLight('#e2eeff', '#121d33', 0.9));
    const key = new THREE.DirectionalLight('#fff7ed', 1.42);
    key.position.set(4.5, 7.2, 6.4);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#67e8f9', 0.88);
    rim.position.set(-5.8, 2.5, -4.5);
    this.scene.add(rim);
    const bottomFill = new THREE.DirectionalLight('#fde68a', 0.45);
    bottomFill.position.set(1.2, -5.5, 3.5);
    this.scene.add(bottomFill);

    const lipidGeo = buildPhospholipidGeometry();

    /* =================================================================
       1. PRESYNAPTIC & POSTSYNAPTIC PHOSPHOLIPID BILAYERS (20 nm Cleft)
       ================================================================= */
    const preY = 0.86;
    const postY = -0.82;
    const spacingX = 0.175;
    const spacingZ = 0.185;

    for (let ix = -21; ix <= 21; ix++) {
      for (let iz = -4; iz <= 4; iz++) {
        const x = ix * spacingX + (iz % 2) * 0.08;
        const z = iz * spacingZ;
        // Leave transmembrane pore clearance for Ca_v2.1 channel at (+1.58, +0.08)
        const dCav = Math.hypot(x - 1.58, z - 0.08);
        if (dCav > 0.34) {
          this.preSites.push({ x, yBase: preY + 0.175, z, flip: false, yaw: rand() * Math.PI * 2 });
          this.preSites.push({ x, yBase: preY - 0.175, z, flip: true, yaw: rand() * Math.PI * 2 });
        }

        // Leave transmembrane pore clearance for AMPA (-0.95, +0.08) and NMDA (+0.92, +0.08)
        const dAmpa = Math.hypot(x + 0.95, z - 0.08);
        const dNmda = Math.hypot(x - 0.92, z - 0.08);
        if (dAmpa > 0.32 && dNmda > 0.32) {
          this.postSites.push({ x, yBase: postY + 0.175, z, flip: false, yaw: rand() * Math.PI * 2 });
          this.postSites.push({ x, yBase: postY - 0.175, z, flip: true, yaw: rand() * Math.PI * 2 });
        }
      }
    }

    const preLipidMat = new THREE.MeshStandardMaterial({
      color: '#7dd3fc',
      roughness: 0.38,
      metalness: 0.05,
    });
    this.preBilayer = new THREE.InstancedMesh(lipidGeo, preLipidMat, this.preSites.length);
    const outerCol = new THREE.Color('#93c5fd');
    const innerCol = new THREE.Color('#64748b');
    this.preSites.forEach((s, i) => {
      this.tmpE.set(s.flip ? Math.PI : 0, s.yaw, 0);
      this.tmpQ.setFromEuler(this.tmpE);
      this.tmpP.set(s.x, s.yBase, s.z);
      this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS);
      this.preBilayer.setMatrixAt(i, this.tmpM);
      this.preBilayer.setColorAt(i, s.flip ? outerCol : innerCol);
    });
    this.preBilayer.instanceMatrix.needsUpdate = true;
    this.preBilayer.instanceColor!.needsUpdate = true;
    this.scene.add(this.preBilayer);

    const postLipidMat = new THREE.MeshStandardMaterial({
      color: '#5eead4',
      roughness: 0.38,
      metalness: 0.05,
    });
    this.postBilayer = new THREE.InstancedMesh(lipidGeo, postLipidMat, this.postSites.length);
    const postOuterCol = new THREE.Color('#5eead4');
    const postInnerCol = new THREE.Color('#475569');
    this.postSites.forEach((s, i) => {
      this.tmpE.set(s.flip ? Math.PI : 0, s.yaw, 0);
      this.tmpQ.setFromEuler(this.tmpE);
      this.tmpP.set(s.x, s.yBase, s.z);
      this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS);
      this.postBilayer.setMatrixAt(i, this.tmpM);
      this.postBilayer.setColorAt(i, s.flip ? postInnerCol : postOuterCol);
    });
    this.postBilayer.instanceMatrix.needsUpdate = true;
    this.postBilayer.instanceColor!.needsUpdate = true;
    this.scene.add(this.postBilayer);

    /* =================================================================
       2. CUTAWAY 40 nm SYNAPTIC VESICLE, V-ATPase PUMP & VGLUT
       ================================================================= */
    this.vesicleGroup.position.set(-0.62, 2.38, 0.0);
    const vesRadius = 1.05;
    const vesLipids: { pos: THREE.Vector3; dir: THREE.Vector3; outer: boolean }[] = [];

    // Cutaway spherical lipid bilayer (keep z <= 0.26 so front hemisphere is sliced cleanly open!)
    const rings = 14;
    for (let r = 1; r < rings; r++) {
      const phi = (r / rings) * Math.PI;
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);
      const circum = Math.max(6, Math.floor(28 * sinP));
      for (let c = 0; c < circum; c++) {
        const theta = (c / circum) * Math.PI * 2;
        const nx = sinP * Math.cos(theta);
        const ny = cosP;
        const nz = sinP * Math.sin(theta);
        if (nz > 0.24) continue; // front cryo-ET cutaway plane
        const dir = new THREE.Vector3(nx, ny, nz).normalize();
        vesLipids.push({ pos: dir.clone().multiplyScalar(vesRadius + 0.14), dir, outer: true });
        if (c % 2 === 0) {
          vesLipids.push({ pos: dir.clone().multiplyScalar(vesRadius - 0.14), dir: dir.clone().negate(), outer: false });
        }
      }
    }
    const vesBilayer = new THREE.InstancedMesh(
      lipidGeo,
      new THREE.MeshStandardMaterial({ color: '#bae6fd', roughness: 0.35 }),
      vesLipids.length
    );
    const up = new THREE.Vector3(0, 1, 0);
    vesLipids.forEach((vl, i) => {
      this.tmpQ.setFromUnitVectors(up, vl.dir);
      this.tmpM.compose(vl.pos, this.tmpQ, this.tmpS);
      vesBilayer.setMatrixAt(i, this.tmpM);
      vesBilayer.setColorAt(i, vl.outer ? new THREE.Color('#7dd3fc') : new THREE.Color('#38bdf8'));
    });
    vesBilayer.instanceMatrix.needsUpdate = true;
    vesBilayer.instanceColor!.needsUpdate = true;
    this.vesicleGroup.add(vesBilayer);

    // Translucent inner vesicle lumen dome
    const lumenDome = new THREE.Mesh(
      new THREE.SphereGeometry(vesRadius - 0.18, 24, 18, Math.PI * 0.85, Math.PI * 1.3),
      new THREE.MeshPhysicalMaterial({
        color: '#38bdf8',
        emissive: '#0284c7',
        emissiveIntensity: 0.25,
        roughness: 0.2,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.vesicleGroup.add(lumenDome);

    // V-ATPase Rotary Proton Pump & VGLUT Antiporter mounted on upper-left vesicle membrane
    const pumpDir = new THREE.Vector3(-0.78, 0.62, 0.05).normalize();
    const pumpRoot = new THREE.Group();
    pumpRoot.position.copy(pumpDir.clone().multiplyScalar(vesRadius + 0.02));
    pumpRoot.quaternion.setFromUnitVectors(up, pumpDir);

    // Membrane-embedded V0 ring + VGLUT barrel
    const v0Mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.15, 0.28, 14),
      new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.35 })
    );
    pumpRoot.add(v0Mesh);

    const vglutMesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.12, 0.18, 5, 12),
      new THREE.MeshStandardMaterial({ color: '#fb7185', emissive: '#be123c', emissiveIntensity: 0.25, roughness: 0.35 })
    );
    vglutMesh.position.set(0.32, -0.05, 0.08);
    pumpRoot.add(vglutMesh);

    // Rotary hexameric V1 catalytic crown + central gamma rotor stalk
    const rotorGeos: THREE.BufferGeometry[] = [];
    const stalk = new THREE.CylinderGeometry(0.045, 0.045, 0.36, 8);
    stalk.translate(0, 0.24, 0);
    rotorGeos.push(stalk);
    for (let h = 0; h < 6; h++) {
      const a = (h / 6) * Math.PI * 2;
      const sub = new THREE.CapsuleGeometry(0.075, 0.14, 5, 8);
      sub.translate(Math.cos(a) * 0.14, 0.44, Math.sin(a) * 0.14);
      rotorGeos.push(sub);
    }
    this.vAtpaseRotor = new THREE.Mesh(
      mergeClean(rotorGeos),
      new THREE.MeshPhysicalMaterial({
        color: '#fde047',
        emissive: '#ca8a04',
        emissiveIntensity: 0.32,
        roughness: 0.28,
        clearcoat: 0.5,
      })
    );
    pumpRoot.add(this.vAtpaseRotor);
    this.vesicleGroup.add(pumpRoot);
    this.scene.add(this.vesicleGroup);

    /* =================================================================
       3. 4-HELIX SNARE COMPLEX & SYNAPTOTAGMIN-1 Ca²⁺ SENSOR
       ================================================================= */
    this.snareGroup.position.set(-0.62, 1.18, 0.18);
    const snareHelices: [string, number][] = [
      ['#f43f5e', 0.0],               // Synaptobrevin / VAMP2 (v-SNARE)
      ['#fbbf24', Math.PI * 0.5],     // Syntaxin-1A (t-SNARE)
      ['#2dd4bf', Math.PI],           // SNAP-25 SN1 helix
      ['#34d399', Math.PI * 1.5],     // SNAP-25 SN2 helix
    ];
    for (const [hex, ph] of snareHelices) {
      const hGeo = buildHelixRibbon(0, 0, -0.26, 0.32, 0.085, 0.034, 1.45, ph);
      hGeo.rotateZ(0.42); // angled horizontally/obliquely like real trans-SNARE pin
      const hm = new THREE.Mesh(
        hGeo,
        new THREE.MeshPhysicalMaterial({
          color: hex,
          emissive: hex,
          emissiveIntensity: 0.22,
          roughness: 0.28,
          clearcoat: 0.65,
        })
      );
      this.snareGroup.add(hm);
    }

    // Synaptotagmin-1 C2A & C2B Ca²⁺-sensing tandem barrels clasped onto the SNARE bundle
    const sytGeos: THREE.BufferGeometry[] = [];
    const c2a = new THREE.CylinderGeometry(0.085, 0.095, 0.22, 10);
    c2a.rotateX(0.35);
    c2a.translate(0.24, 0.04, 0.08);
    const c2b = new THREE.CylinderGeometry(0.09, 0.085, 0.22, 10);
    c2b.rotateZ(-0.4);
    c2b.translate(0.34, -0.10, -0.04);
    sytGeos.push(c2a, c2b);
    this.sytMat = new THREE.MeshPhysicalMaterial({
      color: '#a78bfa',
      emissive: '#6d28d9',
      emissiveIntensity: 0.3,
      roughness: 0.26,
      clearcoat: 0.7,
    });
    this.snareGroup.add(new THREE.Mesh(mergeClean(sytGeos), this.sytMat));
    this.scene.add(this.snareGroup);

    /* =================================================================
       4. PRESYNAPTIC Ca_v2.1 CHANNEL & RIM / MUNC13 ACTIVE-ZONE TETHER
       ================================================================= */
    const cavGeos: THREE.BufferGeometry[] = [];
    for (let d = 0; d < 4; d++) {
      const a = (d / 4) * Math.PI * 2 + 0.4;
      const dom = new THREE.CapsuleGeometry(0.11, 0.34, 5, 10);
      dom.translate(1.58 + Math.cos(a) * 0.155, 0.88, 0.08 + Math.sin(a) * 0.155);
      cavGeos.push(dom);
    }
    // Cytoplasmic Ca_v beta subunit
    const cavBeta = new THREE.SphereGeometry(0.14, 12, 10);
    cavBeta.translate(1.58, 1.32, 0.14);
    cavGeos.push(cavBeta);

    this.scene.add(
      new THREE.Mesh(
        mergeClean(cavGeos),
        new THREE.MeshPhysicalMaterial({
          color: '#38bdf8',
          emissive: '#0369a1',
          emissiveIntensity: 0.35,
          roughness: 0.26,
          clearcoat: 0.75,
        })
      )
    );

    // RIM / Munc13 molecular tether linking Ca_v2.1 channel directly to the docked vesicle (~15 nm nanodomain)
    const rimTether = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.52, 1.32, 0.12),
      new THREE.Vector3(0.85, 1.56, 0.10),
      new THREE.Vector3(0.15, 1.48, 0.12),
      new THREE.Vector3(-0.35, 1.32, 0.16),
    ]);
    this.scene.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(rimTether, 24, 0.028, 7, false),
        new THREE.MeshStandardMaterial({ color: '#f59e0b', emissive: '#b45309', emissiveIntensity: 0.3, roughness: 0.4 })
      )
    );

    /* =================================================================
       5. TRANS-SYNAPTIC NEUREXIN–NEUROLIGIN ADHESION BRIDGES (20 nm)
       ================================================================= */
    const adhGeos: THREE.BufferGeometry[] = [];
    for (const ax of [-2.85, 2.88]) {
      // Presynaptic beta-Neurexin stalk + LNS clasping domain
      const nrxStalk = new THREE.CylinderGeometry(0.032, 0.032, 0.72, 8);
      nrxStalk.translate(ax, 0.46, 0.0);
      const nrxLns = new THREE.SphereGeometry(0.13, 12, 10);
      nrxLns.scale(1.15, 0.85, 0.9);
      nrxLns.translate(ax, 0.10, 0.0);

      // Postsynaptic Neuroligin-1 dimeric ectodomain + stalk
      const nlgHeadL = new THREE.SphereGeometry(0.135, 12, 10);
      nlgHeadL.scale(0.95, 1.15, 0.9);
      nlgHeadL.translate(ax - 0.06, -0.10, 0.0);
      const nlgHeadR = new THREE.SphereGeometry(0.135, 12, 10);
      nlgHeadR.scale(0.95, 1.15, 0.9);
      nlgHeadR.translate(ax + 0.06, -0.10, 0.0);
      const nlgStalk = new THREE.CylinderGeometry(0.036, 0.036, 0.65, 8);
      nlgStalk.translate(ax, -0.48, 0.0);

      adhGeos.push(nrxStalk, nrxLns, nlgHeadL, nlgHeadR, nlgStalk);
    }
    this.scene.add(
      new THREE.Mesh(
        mergeClean(adhGeos),
        new THREE.MeshPhysicalMaterial({
          color: '#cbd5e1',
          emissive: '#475569',
          emissiveIntensity: 0.22,
          roughness: 0.32,
          clearcoat: 0.55,
        })
      )
    );

    /* =================================================================
       6. POSTSYNAPTIC RECEPTORS: AMPA TETRAMER & Mg²⁺-GATED NMDA TETRAMER
       ================================================================= */
    // Receptor A (-0.95, -0.82, 0.08): Fast Ligand-Gated AMPA (or GABA_A) Channel
    this.ampaGroup.position.set(-0.95, -0.82, 0.08);
    this.ampaMat = new THREE.MeshPhysicalMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 0.32,
      roughness: 0.24,
      clearcoat: 0.8,
    });
    this.ampaGroup.add(new THREE.Mesh(buildTetramericReceptorGeometry(false), this.ampaMat));
    this.scene.add(this.ampaGroup);

    // Receptor B (+0.92, -0.82, 0.08): Coincidence-Detector NMDA Receptor (or GPCR)
    this.nmdaGroup.position.set(0.92, -0.82, 0.08);
    this.nmdaMat = new THREE.MeshPhysicalMaterial({
      color: '#a78bfa',
      emissive: '#6d28d9',
      emissiveIntensity: 0.32,
      roughness: 0.24,
      clearcoat: 0.8,
    });
    this.nmdaGroup.add(new THREE.Mesh(buildTetramericReceptorGeometry(true), this.nmdaMat));
    this.scene.add(this.nmdaGroup);

    // Glowing Emerald Mg²⁺ Ion Plug inside the NMDA Pore Vestibule!
    this.mgIonMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.115, 16, 14),
      new THREE.MeshPhysicalMaterial({
        color: '#34d399',
        emissive: '#10b981',
        emissiveIntensity: 0.85,
        roughness: 0.15,
        clearcoat: 0.9,
      })
    );
    this.mgIonMesh.position.set(0.92, -0.74, 0.08);
    this.scene.add(this.mgIonMesh);

    // Intracellular Gα Subunit (visible & active in metabotropic GPCR mode)
    this.gAlphaMesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.10, 0.16, 5, 10),
      new THREE.MeshPhysicalMaterial({
        color: '#f472b6',
        emissive: '#db2777',
        emissiveIntensity: 0.45,
        roughness: 0.25,
      })
    );
    this.gAlphaMesh.rotation.z = Math.PI / 2;
    this.gAlphaMesh.position.set(1.12, -1.16, 0.12);
    this.gAlphaMesh.visible = false;
    this.scene.add(this.gAlphaMesh);

    /* =================================================================
       7. POSTSYNAPTIC DENSITY (PSD-95 · SHANK · F-ACTIN) & CaMKII 12-MER
       ================================================================= */
    const psdGeos: THREE.BufferGeometry[] = [];
    // Vertical PSD-95 PDZ1-3 pillars anchoring AMPA (via TARP/Stargazin) & NMDA C-tails
    const pillarXs = [-1.18, -0.72, 0.68, 1.16];
    for (const px of pillarXs) {
      const shaft = new THREE.CylinderGeometry(0.032, 0.032, 0.88, 8);
      shaft.translate(px, -1.48, 0.06);
      psdGeos.push(shaft);
      for (const py of [-1.22, -1.52, -1.82]) {
        const pdz = new THREE.SphereGeometry(0.072, 10, 8);
        pdz.translate(px, py, 0.06);
        psdGeos.push(pdz);
      }
    }
    // Horizontal GKAP / Shank / Homer cross-linking scaffold lattice
    const shankBar1 = new THREE.CylinderGeometry(0.035, 0.035, 3.4, 8);
    shankBar1.rotateZ(Math.PI / 2);
    shankBar1.translate(0.0, -1.92, 0.06);
    const shankBar2 = new THREE.CylinderGeometry(0.028, 0.028, 3.8, 8);
    shankBar2.rotateZ(Math.PI / 2);
    shankBar2.translate(0.0, -2.42, 0.02);
    psdGeos.push(shankBar1, shankBar2);

    for (const lx of [-1.45, -0.25, 0.35, 1.55]) {
      const link = new THREE.CylinderGeometry(0.024, 0.024, 0.95, 7);
      link.rotateZ(0.22);
      link.translate(lx, -2.42, 0.04);
      psdGeos.push(link);
    }

    this.scene.add(
      new THREE.Mesh(
        mergeClean(psdGeos),
        new THREE.MeshPhysicalMaterial({
          color: '#fb923c',
          emissive: '#9a3412',
          emissiveIntensity: 0.25,
          roughness: 0.36,
          clearcoat: 0.45,
        })
      )
    );

    // Double-Helical Globular F-Actin Microfilament sweeping across the spine head base (Y ≈ -3.02)
    const actinGeos: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 34; k++) {
      const x = -3.4 + k * 0.205;
      for (const strand of [0, Math.PI]) {
        const ang = k * 0.55 + strand;
        const gActin = new THREE.SphereGeometry(0.095, 10, 8);
        gActin.translate(x, -3.02 + Math.sin(ang) * 0.11, Math.cos(ang) * 0.11);
        actinGeos.push(gActin);
      }
    }
    this.scene.add(
      new THREE.Mesh(
        mergeClean(actinGeos),
        new THREE.MeshPhysicalMaterial({
          color: '#f472b6',
          emissive: '#9d174d',
          emissiveIntensity: 0.24,
          roughness: 0.35,
          clearcoat: 0.5,
        })
      )
    );

    // Dodecameric CaMKII Memory Holoenzyme (central hexameric hub + 12 blooming catalytic kinase petals!)
    const camkiiPos = new THREE.Vector3(0.92, -2.18, 0.26);
    this.camkiiHub = new THREE.Mesh(
      new THREE.TorusGeometry(0.16, 0.058, 10, 20),
      new THREE.MeshPhysicalMaterial({
        color: '#fbbf24',
        emissive: '#b45309',
        emissiveIntensity: 0.35,
        roughness: 0.28,
      })
    );
    this.camkiiHub.position.copy(camkiiPos);
    this.scene.add(this.camkiiHub);

    this.camkiiPetalMat = new THREE.MeshPhysicalMaterial({
      color: '#fcd34d',
      emissive: '#d97706',
      emissiveIntensity: 0.32,
      roughness: 0.24,
      clearcoat: 0.75,
    });
    const petalGeo = new THREE.SphereGeometry(0.088, 12, 10);
    petalGeo.scale(1.25, 0.9, 0.85);
    for (let p = 0; p < 12; p++) {
      const pm = new THREE.Mesh(petalGeo, this.camkiiPetalMat);
      this.camkiiPetals.push(pm);
      this.scene.add(pm);
    }

    /* =================================================================
       8. DYNAMIC MOLECULAR & IONIC PARTICLE STREAMS (NT, Ca²⁺, Na⁺/Cl⁻)
       ================================================================= */
    const totalParticles = this.ntCount + this.caPreCount + this.postIonCount;
    this.particlePos = new Float32Array(totalParticles * 3);
    this.particleAlpha = new Float32Array(totalParticles);
    this.particleColor = new Float32Array(totalParticles * 3);
    this.particleSeeds = new Float32Array(totalParticles * 4);
    for (let i = 0; i < totalParticles; i++) {
      this.particleSeeds[i * 4] = rand();
      this.particleSeeds[i * 4 + 1] = rand();
      this.particleSeeds[i * 4 + 2] = rand();
      this.particleSeeds[i * 4 + 3] = rand();
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePos, 3));
    pGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.particleAlpha, 1));
    pGeo.setAttribute('aColor', new THREE.BufferAttribute(this.particleColor, 3));
    this.particlePoints = new THREE.Points(pGeo, makeMoleculePointsMaterial(0.42));
    this.particlePoints.frustumCulled = false;
    this.particlePoints.renderOrder = 12;
    this.scene.add(this.particlePoints);

    this.syncParticleColors();
  }

  private syncParticleColors(): void {
    const preCaCol = new THREE.Color('#7dd3fc');
    const nmdaCaCol = new THREE.Color('#fde047');
    for (let i = 0; i < this.ntCount; i++) {
      this.particleColor.set([this.ntColor.r, this.ntColor.g, this.ntColor.b], i * 3);
    }
    const off1 = this.ntCount;
    for (let i = 0; i < this.caPreCount; i++) {
      this.particleColor.set([preCaCol.r, preCaCol.g, preCaCol.b], (off1 + i) * 3);
    }
    const off2 = off1 + this.caPreCount;
    for (let i = 0; i < this.postIonCount; i++) {
      const c = i % 2 === 0 ? this.ionColor : nmdaCaCol;
      this.particleColor.set([c.r, c.g, c.b], (off2 + i) * 3);
    }
    (this.particlePoints.geometry.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
  }

  public configure(ctx: MicroContext): void {
    this.primary.set(ctx.primary);
    this.secondary.set(ctx.secondary);
    this.ntColor.set(ctx.ntColor);
    this.ionColor.set(ctx.ionColor);
    this.ntKind = ctx.ntKind;
    this.ntName = ctx.ntName ?? '글루탐산';

    this.ampaMat.color.copy(this.ntColor).lerp(new THREE.Color('#ffffff'), 0.22);
    this.ampaMat.emissive.copy(this.ntColor);

    if (this.ntKind === 'inhibitory') {
      this.nmdaMat.color.set('#818cf8');
      this.nmdaMat.emissive.set('#4338ca');
      this.mgIonMesh.visible = false;
      this.gAlphaMesh.visible = false;
    } else if (this.ntKind === 'metabotropic') {
      this.nmdaMat.color.set('#f472b6');
      this.nmdaMat.emissive.set('#be185d');
      this.mgIonMesh.visible = false;
      this.gAlphaMesh.visible = true;
    } else {
      this.nmdaMat.color.set('#a78bfa');
      this.nmdaMat.emissive.set('#6d28d9');
      this.mgIonMesh.visible = true;
      this.gAlphaMesh.visible = false;
    }

    this.syncParticleColors();
  }

  public update(dt: number, motionScale: number, pixelRatio: number): void {
    const effDt = dt * (0.3 + 0.7 * motionScale);
    this.elapsed += effDt;
    const t = this.elapsed % NANO_CYCLE;

    // Rotary V-ATPase proton pump continuously spins to acidify & load the synaptic vesicle
    this.vAtpaseRotor.rotation.y = this.elapsed * 3.2;

    // Phase 1 (0.0 .. 1.3 s): Ca_v2.1 Ca²⁺ nanodomain plume -> Synaptotagmin-1 activation
    const sytGlow = t >= 0.25 && t <= 1.85 ? Math.sin(((t - 0.25) / 1.6) * Math.PI) : 0;
    this.sytMat.emissiveIntensity = 0.28 + sytGlow * 0.95;

    // Phase 2 (0.85 .. 2.35 s): 4-Helix SNARE Zippering & Fusion-Pore Dimpling
    const zip =
      t < 0.85
        ? 0
        : t < 1.55
          ? THREE.MathUtils.smoothstep(t, 0.85, 1.55)
          : t < 3.4
            ? 1.0
            : 1.0 - THREE.MathUtils.smoothstep(t, 3.4, 4.8);

    this.snareGroup.scale.set(1.0 + zip * 0.14, 1.0 - zip * 0.24, 1.0 + zip * 0.14);
    this.snareGroup.rotation.y = zip * 0.45;
    this.vesicleGroup.position.y = 2.38 - zip * 0.30;

    // Dynamic omega-fusion pore dimpling in presynaptic phospholipid bilayer around X = -0.62, Z = 0
    for (let i = 0; i < this.preSites.length; i++) {
      const s = this.preSites[i];
      const dist = Math.hypot(s.x + 0.62, s.z);
      let y = s.yBase;
      let tiltZ = 0;
      let alphaScale = 1.0;
      if (zip > 0.02 && dist < 0.75) {
        const w = Math.exp(-(dist * dist) / 0.18) * zip;
        y += w * 0.24;
        tiltZ = ((s.x + 0.62) / Math.max(dist, 0.12)) * w * 0.65;
        if (dist < 0.26 && zip > 0.55) {
          alphaScale = Math.max(0.01, 1.0 - (zip - 0.55) * 2.1); // open fusion pore throat!
        }
      }
      this.tmpE.set(s.flip ? Math.PI : 0, s.yaw, tiltZ);
      this.tmpQ.setFromEuler(this.tmpE);
      this.tmpP.set(s.x, y, s.z);
      this.tmpS.setScalar(alphaScale);
      this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS);
      this.preBilayer.setMatrixAt(i, this.tmpM);
    }
    this.preBilayer.instanceMatrix.needsUpdate = true;

    // Phase 3 (1.55 .. 3.85 s): AMPA Gating -> Postsynaptic Depolarization -> NMDA Mg²⁺ Unblock!
    const ampaOpen = t >= 1.55 && t <= 3.85 ? Math.sin(((t - 1.55) / 2.3) * Math.PI) : 0;
    this.ampaGroup.scale.set(1.0 + ampaOpen * 0.13, 1.0 - ampaOpen * 0.05, 1.0 + ampaOpen * 0.13);
    this.ampaMat.emissiveIntensity = 0.28 + ampaOpen * 0.68;

    // Postsynaptic membrane depolarization shimmer
    const postDepol = t >= 1.85 && t <= 4.15 ? Math.sin(((t - 1.85) / 2.3) * Math.PI) : 0;
    const baseOuter = new THREE.Color('#5eead4');
    const baseInner = new THREE.Color('#475569');
    const depolTint = new THREE.Color('#fde047');
    for (let i = 0; i < this.postSites.length; i++) {
      const s = this.postSites[i];
      const wave = Math.exp(-Math.abs(s.x + 0.1) * 0.35) * postDepol;
      this.tmpC.copy(s.flip ? baseInner : baseOuter).lerp(depolTint, wave * 0.55);
      this.postBilayer.setColorAt(i, this.tmpC);
    }
    this.postBilayer.instanceColor!.needsUpdate = true;

    // NMDA Mg²⁺ Coincidence-Detector Unblocking (or Metabotropic Gα Dissociation)
    const nmdaOpen = t >= 2.25 && t <= 4.55 ? Math.sin(((t - 2.25) / 2.3) * Math.PI) : 0;
    this.nmdaGroup.scale.set(1.0 + nmdaOpen * 0.12, 1.0 - nmdaOpen * 0.04, 1.0 + nmdaOpen * 0.12);
    this.nmdaMat.emissiveIntensity = 0.28 + nmdaOpen * 0.72;

    if (this.ntKind === 'excitatory') {
      // Emerald Mg²⁺ ion pops upward out of the NMDA pore throat into the cleft during depolarization!
      this.mgIonMesh.position.set(
        0.92 + Math.sin(t * 4.5) * 0.16 * nmdaOpen,
        -0.74 + nmdaOpen * 0.88,
        0.08 + Math.cos(t * 3.8) * 0.12 * nmdaOpen
      );
    } else if (this.ntKind === 'metabotropic') {
      this.gAlphaMesh.position.set(1.12 + nmdaOpen * 1.15, -1.18 - nmdaOpen * 0.12, 0.12);
    }

    // Phase 4 (2.75 .. 5.25 s): CaMKII 12-Subunit Holoenzyme Blooming (Thr286 Autophosphorylation / LTP!)
    const ltpBloom = t >= 2.65 && t <= 5.35 ? Math.sin(((t - 2.65) / 2.7) * Math.PI) : 0;
    const camkiiCenter = this.camkiiHub.position;
    this.camkiiHub.rotation.z = this.elapsed * (0.4 + ltpBloom * 1.4);
    this.camkiiPetalMat.emissiveIntensity = 0.28 + ltpBloom * 0.92;
    for (let p = 0; p < 12; p++) {
      const ang = (p / 12) * Math.PI * 2 + this.elapsed * 0.35;
      const tierZ = p % 2 === 0 ? 0.055 : -0.055;
      const rad = 0.29 + ltpBloom * 0.165;
      const pm = this.camkiiPetals[p];
      pm.position.set(
        camkiiCenter.x + Math.cos(ang) * rad,
        camkiiCenter.y + Math.sin(ang) * rad,
        camkiiCenter.z + tierZ
      );
      pm.rotation.z = ang;
      pm.scale.setScalar(1.0 + ltpBloom * 0.22);
    }

    // Update Particle Streams:
    // (A) Neurotransmitters: inside docked vesicle -> erupting through fusion pore (-0.62, 0.95) -> cleft receptors
    for (let i = 0; i < this.ntCount; i++) {
      const s0 = this.particleSeeds[i * 4];
      const s1 = this.particleSeeds[i * 4 + 1];
      const s2 = this.particleSeeds[i * 4 + 2];
      const s3 = this.particleSeeds[i * 4 + 3];

      if (t < 1.35) {
        // Packed and vibrating inside the 40 nm synaptic vesicle lumen
        const r = 0.68 * Math.cbrt(s0);
        const theta = s1 * Math.PI * 2 + this.elapsed * 1.8;
        const phi = Math.acos(2 * s2 - 1);
        this.particlePos[i * 3] = this.vesicleGroup.position.x + r * Math.sin(phi) * Math.cos(theta);
        this.particlePos[i * 3 + 1] = this.vesicleGroup.position.y + r * Math.cos(phi);
        this.particlePos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta) * 0.6 - 0.1;
        this.particleAlpha[i] = 0.82;
      } else {
        // Released through the SNARE fusion pore into the 20 nm synaptic cleft toward AMPA & NMDA LBDs
        const releaseT = THREE.MathUtils.clamp((t - 1.35 - s3 * 0.55) / 2.6, 0, 1);
        const targetX = i % 2 === 0 ? -0.95 + (s0 - 0.5) * 0.55 : 0.92 + (s0 - 0.5) * 0.55;
        const targetY = -0.36 + (s1 - 0.5) * 0.22;
        const targetZ = 0.08 + (s2 - 0.5) * 0.45;
        const ease = 1 - (1 - releaseT) * (1 - releaseT);
        this.particlePos[i * 3] = THREE.MathUtils.lerp(-0.62, targetX, ease) + Math.sin(this.elapsed * 5 + i) * 0.06;
        this.particlePos[i * 3 + 1] = THREE.MathUtils.lerp(1.05, targetY, ease);
        this.particlePos[i * 3 + 2] = THREE.MathUtils.lerp(0.0, targetZ, ease);
        this.particleAlpha[i] = t > 4.2 ? Math.max(0, 1 - (t - 4.2) / 1.1) * 0.85 : 0.92;
      }
    }

    // (B) Presynaptic Ca_v2.1 -> Synaptotagmin-1 Ca²⁺ Micro-Plume
    const off1 = this.ntCount;
    for (let i = 0; i < this.caPreCount; i++) {
      const s0 = this.particleSeeds[(off1 + i) * 4];
      const s1 = this.particleSeeds[(off1 + i) * 4 + 1];
      if (t >= 0.05 && t <= 1.75) {
        const u = ((t * 1.35 + s0) % 1.0);
        this.particlePos[(off1 + i) * 3] = THREE.MathUtils.lerp(1.58, -0.32, u);
        this.particlePos[(off1 + i) * 3 + 1] = THREE.MathUtils.lerp(0.35, 1.24 + (s1 - 0.5) * 0.25, u);
        this.particlePos[(off1 + i) * 3 + 2] = 0.08 + Math.sin(u * Math.PI) * (s1 - 0.5) * 0.35;
        this.particleAlpha[off1 + i] = Math.sin(u * Math.PI) * 0.95;
      } else {
        this.particleAlpha[off1 + i] = 0;
      }
    }

    // (C) Postsynaptic AMPA Na⁺/Cl⁻ Influx & Unblocked NMDA -> CaMKII Ca²⁺ Stream
    const off2 = off1 + this.caPreCount;
    for (let i = 0; i < this.postIonCount; i++) {
      const s0 = this.particleSeeds[(off2 + i) * 4];
      const s1 = this.particleSeeds[(off2 + i) * 4 + 1];
      const isAmpaStream = i % 2 === 0;
      if (isAmpaStream && ampaOpen > 0.08) {
        const u = (this.elapsed * 1.4 + s0) % 1.0;
        this.particlePos[(off2 + i) * 3] = -0.95 + (s1 - 0.5) * 0.28 * (0.4 + u);
        this.particlePos[(off2 + i) * 3 + 1] = THREE.MathUtils.lerp(-0.25, -2.65, u);
        this.particlePos[(off2 + i) * 3 + 2] = 0.08 + (s0 - 0.5) * 0.22;
        this.particleAlpha[off2 + i] = Math.sin(u * Math.PI) * ampaOpen * 0.95;
      } else if (!isAmpaStream && this.ntKind !== 'metabotropic' && nmdaOpen > 0.12) {
        const u = (this.elapsed * 1.25 + s0) % 1.0;
        this.particlePos[(off2 + i) * 3] = 0.92 + (s1 - 0.5) * 0.24 * (0.4 + u);
        this.particlePos[(off2 + i) * 3 + 1] = THREE.MathUtils.lerp(-0.22, -2.25, u);
        this.particlePos[(off2 + i) * 3 + 2] = THREE.MathUtils.lerp(0.08, 0.26, u);
        this.particleAlpha[off2 + i] = Math.sin(u * Math.PI) * nmdaOpen * 0.98;
      } else {
        this.particleAlpha[off2 + i] = 0;
      }
    }

    (this.particlePoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.particlePoints.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    (this.particlePoints.material as THREE.ShaderMaterial).uniforms.uPixelRatio.value = pixelRatio;
  }

  public labels(): MicroLabel[] {
    const isACh = this.ntName === '아세틸콜린';
    const pumpText = isACh
      ? 'V-ATPase 양성자 펌프 · VAChT'
      : this.ntKind === 'inhibitory'
        ? 'V-ATPase 양성자 펌프 · VGAT'
        : this.ntKind === 'metabotropic'
          ? 'V-ATPase 양성자 펌프 · VMAT2'
          : 'V-ATPase 양성자 펌프 · VGLUT';
    const recAText =
      this.ntKind === 'inhibitory'
        ? 'GABA_A 수용체 5량체 (Cl⁻ 유입)'
        : isACh
          ? '니코틴성 ACh 수용체 (Na⁺ 유입)'
          : 'AMPA 수용체 4량체 (Na⁺ 빠른 유입)';
    const recBText =
      this.ntKind === 'inhibitory'
        ? '보조 억제 수용체 · 게피린 연결'
        : this.ntKind === 'metabotropic'
          ? '7-막관통 GPCR · Gα 단백질 분리'
          : 'NMDA 수용체 · Mg²⁺ 블록 해제 (Ca²⁺)';
    return [
      { text: '시냅스 소포 · 인지질 이중층 (~40 nm)', position: new THREE.Vector3(-0.35, 3.16, 0.25) },
      { text: pumpText, position: new THREE.Vector3(-1.95, 2.58, 0.22) },
      { text: 'SNARE 4중 나선 · 시냅토태그민', position: new THREE.Vector3(-0.68, 1.48, 0.42) },
      { text: 'Ca_v2.1 채널 · RIM 활성구역 테더', position: new THREE.Vector3(1.68, 1.56, 0.25) },
      { text: '뉴렉신–뉴롤리긴 접착 (20 nm 틈)', position: new THREE.Vector3(-1.98, 0.26, 0.18) },
      { text: recAText, position: new THREE.Vector3(-1.28, -0.38, 0.38) },
      { text: recBText, position: new THREE.Vector3(1.42, -0.28, 0.38) },
      { text: 'PSD-95 · Shank 스캐폴드 · F-액틴', position: new THREE.Vector3(-1.42, -2.52, 0.25) },
      { text: 'CaMKII 12량체 효소 (기억 · LTP)', position: new THREE.Vector3(1.25, -2.18, 0.38) },
    ];
  }
}
