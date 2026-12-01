import * as THREE from 'three';
import { corticalFold, noise3D } from './noise';

export interface SubcorticalMeshes {
  thalamus: THREE.Group;
  hippocampus: THREE.Group;
  amygdala: THREE.Group;
  nac: THREE.Group;
  hypothalamus: THREE.Group;
  acc: THREE.Group;
  insula: THREE.Group;
  corpusCallosum: THREE.Mesh;
}

/**
 * Generates an anatomically sculpted cerebral hemisphere (side = -1 for Left, +1 for Right)
 * with realistic lobar proportions, Sylvian fissure, central sulcus, temporal lobe bulge,
 * flat medial wall along the longitudinal fissure, and domain-warped cortical gyri/sulci.
 */
const sat = (v: number) => Math.max(0, Math.min(1, v));

/** Muted textbook lobe palette: frontal / parietal / temporal / occipital. */
export const LOBE_COLORS = {
  frontal: new THREE.Color('#5d86e8'),
  parietal: new THREE.Color('#e3b84f'),
  temporal: new THREE.Color('#4fb886'),
  occipital: new THREE.Color('#d8667c'),
} as const;

export function createHemisphereGeometry(side: -1 | 1): THREE.BufferGeometry {
  // Dense tessellation so narrow sulci read as real grooves rather than soft dents
  const geo = new THREE.SphereGeometry(1, 240, 180);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const lobeColors = new Float32Array(count * 3);

  const v = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    v.fromBufferAttribute(pos, i);
    const nx = v.x;
    const ny = v.y;
    const nz = v.z;

    // Medial/lateral parameter relative to this hemisphere
    // lat > 0 is lateral convexity; lat < 0 is medial wall facing midline
    const lat = nx * side;

    // 1. Base asymmetric human brain envelope
    // Map unit sphere -> hemisphere shape
    let x = nx;
    let y = ny;
    let z = nz;

    // Flatten medial wall cleanly against longitudinal fissure
    if (lat < 0) {
      // Compress medial side tightly toward midline (x ≈ 0.045 * side)
      const medialFactor = Math.pow(1 + lat, 0.55); // smooth transition near crown/base
      x = side * (0.042 + 0.16 * (1 - medialFactor) * (1 - Math.abs(lat)));
      // Slight arch recess on inferior medial wall for corpus callosum & brainstem
      if (ny < 0.15 && Math.abs(nz) < 0.58) {
        const arch = Math.exp(-((nz * nz) / 0.24 + ((ny + 0.18) * (ny + 0.18)) / 0.16));
        x += side * arch * 0.14;
      }
    } else {
      // Lateral convexity sculpted by lobe
      x = side * (0.045 + Math.pow(lat, 0.88) * 1.44);
    }

    // Anterior-posterior elongation (+Z frontal, -Z occipital)
    z = nz * 2.12;

    // Superior-inferior height (+Y parietal dome, -Y orbital/temporal base)
    y = ny * 1.34;

    // 2. Lobar sculpting
    // Frontal pole tapering slightly inward and curving downward over orbits
    if (nz > 0.2) {
      const fT = (nz - 0.2) / 0.8;
      x *= 1.0 - 0.22 * fT * fT;
      if (ny < 0) {
        // Concave orbital surface beneath frontal lobe
        y += 0.28 * fT * Math.abs(ny);
      }
    }

    // Occipital pole tapering posteriorly and lifting upward ventrally for cerebellum
    if (nz < -0.2) {
      const oT = (-nz - 0.2) / 0.8;
      x *= 1.0 - 0.26 * oT * oT;
      if (ny < 0.05) {
        // Tentorial notch: lift underside of occipital lobe so cerebellum nests underneath
        const tent = Math.max(0, 0.05 - ny);
        y += 0.62 * oT * tent;
      }
    }

    // Parietal superior-posterior crown fullness
    const parietalDome = Math.exp(-((nz + 0.22) * (nz + 0.22) / 0.42 + (ny - 0.72) * (ny - 0.72) / 0.28));
    y += parietalDome * 0.18;
    if (lat > 0) x += side * parietalDome * 0.08;

    // 3. Temporal Lobe (distinct ventrolateral lobe protruding outward & forward)
    const tempZ = (nz - 0.06) / 0.52;
    const tempY = (ny + 0.42) / 0.36;
    const tempLat = Math.max(0, (lat - 0.22) / 0.78);
    const temporalMask = Math.exp(-(tempZ * tempZ + tempY * tempY)) * tempLat;
    x += side * temporalMask * 0.31;
    y -= temporalMask * 0.22;
    z += temporalMask * 0.2; // temporal pole juts forward under the frontal operculum

    // 4. Anatomical Major Fissures & Sulci
    // Sylvian (Lateral) Fissure: angled diagonal cleft separating frontal/parietal from temporal lobe
    let sylvianIndent = 0;
    if (lat > 0.25 && nz > -0.55 && nz < 0.7) {
      // Deep, open anteriorly (stem between temporal pole and frontal lobe), then the
      // posterior ascending ramus curves up into the parietal lobe
      const yLine = -0.10 - 0.26 * nz + Math.max(0, -0.2 - nz) * 1.1;
      const width = 0.1 + 0.05 * Math.max(0, nz - 0.2);
      const dSyl = (ny - yLine) / width;
      const zT = Math.max(0, Math.min(1, (nz + 0.55) / 1.25));
      const zWindow = Math.pow(Math.sin(zT * Math.PI), 0.6) * (0.75 + 0.25 * zT);
      sylvianIndent = Math.exp(-dSyl * dSyl) * zWindow * Math.min(1, (lat - 0.25) / 0.35);
    }

    // Central Sulcus (Rolando): separates Motor (M1) and Somatosensory (S1) cortices
    let centralIndent = 0;
    if (lat > 0.15 && ny > 0.05) {
      const zLine = -0.06 + (0.65 - ny) * 0.32;
      const dCen = (nz - zLine) / 0.08;
      const yWindow = Math.sin(Math.max(0, Math.min(1, (ny - 0.05) / 0.9)) * Math.PI);
      centralIndent = Math.exp(-dCen * dCen) * yWindow * Math.min(1, (lat - 0.15) / 0.45);
    }

    // Parieto-occipital groove
    let poIndent = 0;
    if (ny > 0.0) {
      const zPO = -0.62 + (0.5 - ny) * 0.18;
      const dPO = (nz - zPO) / 0.09;
      poIndent = Math.exp(-dPO * dPO) * Math.max(0, ny) * 0.55;
    }

    // 4b. Gyral orientation field. Real gyri are not isotropic blobs: frontal and temporal gyri
    // run antero-posteriorly, the pre/postcentral gyri run dorso-ventrally along the central sulcus.
    const zCen = -0.06 + (0.65 - ny) * 0.32;
    const ySyl = -0.10 - 0.26 * nz;
    const zPOl = -0.62 + (0.5 - ny) * 0.18;
    const wTemporal = sat((ySyl - ny) / 0.12) * sat((nz + 0.6) / 0.2);
    const wCentral = Math.exp(-(((nz - zCen) / 0.17) ** 2)) * sat((ny - ySyl) / 0.15);
    const wFrontal = sat((nz - zCen - 0.1) / 0.2) * (1 - wTemporal);
    const sy = 1 + 0.35 * wFrontal + 0.4 * wTemporal - 0.25 * wCentral;
    const sz = 1 - 0.25 * wFrontal - 0.3 * wTemporal + 0.45 * wCentral;

    // 4c. Named secondary sulci on the lateral convexity (shallower than the primary fissures)
    let secondaryIndent = 0;
    if (lat > 0.28) {
      const latW = sat((lat - 0.28) / 0.3);
      const groove = (d: number, width: number) => Math.exp(-((d / width) ** 2));
      // Superior temporal sulcus — parallel to and below the Sylvian fissure
      secondaryIndent += groove(ny - (ySyl - 0.25), 0.06) * wTemporal * sat((0.6 - nz) / 0.3);
      // Superior & inferior frontal sulci — horizontal grooves splitting the frontal gyri
      secondaryIndent += groove(ny - (0.56 - 0.12 * nz), 0.055) * wFrontal * 0.9;
      secondaryIndent += groove(ny - (0.16 - 0.18 * nz), 0.055) * wFrontal * 0.8;
      // Precentral & postcentral sulci — bracketing the motor and sensory strips
      const strip = sat((ny - ySyl - 0.05) / 0.15);
      secondaryIndent += groove(nz - (zCen + 0.15), 0.045) * strip * 0.85;
      secondaryIndent += groove(nz - (zCen - 0.14), 0.045) * strip * 0.75;
      // Intraparietal sulcus — between the superior and inferior parietal lobules
      const parietalZone = sat((zCen - 0.14 - nz) / 0.1) * sat((nz - zPOl) / 0.12);
      secondaryIndent += groove(ny - (0.46 + 0.12 * nz), 0.05) * parietalZone * 0.85;
      secondaryIndent *= latW;
    }

    // 5. Realistic Gyri & Sulci Convolution via Smooth Domain-Warped 3D Folding
    const foldVal = corticalFold(
      x * 1.05 + side * 0.17,
      y * 1.05 * sy,
      z * 1.05 * sz
    );
    const medialDamp = lat < 0.04 ? 0.28 : 1.0;

    const outDir = new THREE.Vector3(
      lat < 0 ? -side * 0.25 : x,
      y * 0.95,
      z * 0.72
    ).normalize();

    const sulcusCarve =
      (foldVal - 0.7) * 0.13 * medialDamp -
      sylvianIndent * 0.24 -
      centralIndent * 0.07 -
      poIndent * 0.05 -
      secondaryIndent * 0.045;

    x += outDir.x * sulcusCarve;
    y += outDir.y * sulcusCarve;
    z += outDir.z * sulcusCarve;

    // Keep hemispheres cleanly separated across the longitudinal fissure
    if (side === 1 && x < 0.028) x = 0.028;
    if (side === -1 && x > -0.028) x = -0.028;

    pos.setXYZ(i, x, y, z);

    // Encode anatomical curvature / ambient occlusion in vertex color
    const depth = Math.max(
      0,
      Math.min(1, foldVal - sylvianIndent * 0.75 - centralIndent * 0.45 - secondaryIndent * 0.4 - poIndent * 0.3)
    );
    const cR = 0.18 + depth * 0.72;
    const cG = 0.24 + depth * 0.70;
    const cB = 0.34 + depth * 0.62;
    colors[i * 3] = cR;
    colors[i * 3 + 1] = cG;
    colors[i * 3 + 2] = cB;

    // Lobe membership (boundaries follow the fissures above)
    const lobe =
      nz < zPOl
        ? LOBE_COLORS.occipital
        : ny < ySyl && nz > -0.6
          ? LOBE_COLORS.temporal
          : nz > zCen
            ? LOBE_COLORS.frontal
            : LOBE_COLORS.parietal;
    lobeColors[i * 3] = lobe.r;
    lobeColors[i * 3 + 1] = lobe.g;
    lobeColors[i * 3 + 2] = lobe.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('lobeColor', new THREE.BufferAttribute(lobeColors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an anatomically sculpted Cerebellum (two hemispheres + vermis + fine horizontal folia).
 */
export function createCerebellumGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 160, 160);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const nx = v.x;
    const ny = v.y;
    const nz = v.z;

    // Bilobed butterfly-like transverse contour (central vermis indentation)
    const vermisPinch = 1.0 - 0.24 * Math.exp(-(nx * nx) / 0.08);

    let x = nx * 1.08;
    let y = ny * 0.56 * vermisPinch;
    let z = nz * 0.68 * vermisPinch;

    // Slightly flatter superior tentorial surface, rounder inferior lobes
    if (ny > 0) {
      y *= 0.85;
      z += ny * 0.08;
    }

    // Anterior indentation where cerebellum wraps around brainstem pons
    if (nz > 0.2) {
      const notch = Math.exp(-(nx * nx) / 0.16) * (nz - 0.2);
      z -= notch * 0.35;
    }

    // Characteristic fine horizontal cerebellar folia (parallel ridges)
    const warp = 0.08 * noise3D(x * 2.5, y * 2.5, z * 2.5);
    // Fine, tightly packed folia (thin leaves separated by narrow fissures)
    const foliaWave = Math.sin((y + warp) * 78.0 + Math.abs(x) * 5.0);
    const folia = Math.pow(0.5 + 0.5 * foliaWave, 0.6);
    // Primary fissure: a deeper horizontal cleft every few folia
    const lobular = Math.pow(0.5 + 0.5 * Math.sin((y + warp * 1.5) * 13.0), 6.0);
    const disp = (folia - 0.6) * 0.02 - lobular * 0.016;

    const dir = new THREE.Vector3(x, y, z).normalize();
    x += dir.x * disp;
    y += dir.y * disp;
    z += dir.z * disp;

    // Position nestled beneath the occipital lobes
    pos.setXYZ(i, x, y - 1.02, z - 1.22);

    const shade = 0.32 + folia * 0.56 * (1 - lobular * 0.6);
    colors[i * 3] = shade * 0.88;
    colors[i * 3 + 1] = shade * 0.92;
    colors[i * 3 + 2] = shade * 1.0;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an organic Brainstem (Midbrain -> anterior bulging Pons -> tapering Medulla).
 */
export function createBrainstemGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.32, 0.19, 1.72, 40, 48, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // t = 0 at bottom (medulla), t = 1 at top (midbrain)
    const t = (v.y + 0.86) / 1.72;
    let x = v.x;
    let y = v.y;
    let z = v.z;

    // Midbrain widens into cerebral peduncles at the top
    const topFlare = Math.pow(Math.max(0, t - 0.65) / 0.35, 1.5);
    x *= 1.0 + topFlare * 0.52;
    z *= 1.0 + topFlare * 0.25;

    // Characteristic anterior bulge of the Pons around t ≈ 0.58
    const ponsEnv = Math.exp(-Math.pow((t - 0.56) / 0.18, 2));
    if (z > -0.05) {
      z += ponsEnv * 0.22 * Math.max(0, (z + 0.05) / 0.35);
    }
    x *= 1.0 + ponsEnv * 0.38;

    // Subtle organic curve backward as brainstem descends into spinal cord
    const curveZ = -0.34 - (1 - t) * 0.22 + ponsEnv * 0.08;
    const fineNoise = noise3D(x * 5, y * 4, z * 5) * 0.015;

    pos.setXYZ(i, x + fineNoise, y - 1.24, z + curveZ + fineNoise);

    const shade = 0.45 + 0.35 * ponsEnv + 0.15 * t;
    colors[i * 3] = shade * 0.85;
    colors[i * 3 + 1] = shade * 0.90;
    colors[i * 3 + 2] = shade * 0.98;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates the C-shaped Corpus Callosum white-matter bridge spanning the midline.
 */
export function createCorpusCallosumGeometry(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.02, 0.72),  // Rostrum
    new THREE.Vector3(0, 0.22, 0.86),   // Genu (anterior bend)
    new THREE.Vector3(0, 0.42, 0.34),   // Anterior Body
    new THREE.Vector3(0, 0.40, -0.26),  // Posterior Body
    new THREE.Vector3(0, 0.18, -0.78),  // Splenium (posterior bulb)
  ]);

  const tube = new THREE.TubeGeometry(curve, 48, 0.12, 16, false);
  // Stretch transversely along X so it spans across both hemispheres like a bridge
  tube.scale(3.4, 1.0, 1.0);
  tube.computeVertexNormals();
  return tube;
}

/**
 * Creates all anatomically positioned deep subcortical & limbic structures
 * (Thalamus, Hippocampus + Fornix, Amygdala, Nucleus Accumbens, Hypothalamus, ACC, Insula).
 */
export function createSubcorticalStructures(): {
  root: THREE.Group;
  structures: SubcorticalMeshes;
  regionMeshes: Map<string, THREE.Mesh[]>;
} {
  const root = new THREE.Group();
  root.name = 'SubcorticalLimbicSystem';
  const regionMeshes = new Map<string, THREE.Mesh[]>();

  const register = (id: string, mesh: THREE.Mesh) => {
    mesh.userData.regionId = id;
    const arr = regionMeshes.get(id) ?? [];
    arr.push(mesh);
    regionMeshes.set(id, arr);
  };

  const makeOrgMat = (hex: string, opacity = 0.36) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      emissive: new THREE.Color(hex),
      emissiveIntensity: 0.18,
      roughness: 0.25,
      metalness: 0.06,
      transparent: true,
      opacity,
      depthWrite: false,
      clearcoat: 0.6,
      clearcoatRoughness: 0.2,
    });

  // 1. Corpus Callosum (delicate pearlescent white-matter arch)
  const ccMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#cbd5e1'),
    emissive: new THREE.Color('#475569'),
    emissiveIntensity: 0.14,
    roughness: 0.38,
    metalness: 0.05,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const corpusCallosum = new THREE.Mesh(createCorpusCallosumGeometry(), ccMat);
  corpusCallosum.scale.set(0.82, 0.86, 0.94);
  corpusCallosum.name = 'CorpusCallosum';
  root.add(corpusCallosum);

  // 2. Thalamus (paired ovoid central hubs)
  const thalamus = new THREE.Group();
  const thalGeo = new THREE.SphereGeometry(0.19, 32, 24);
  thalGeo.scale(0.82, 0.78, 1.38);
  for (const side of [-1, 1] as const) {
    const m = new THREE.Mesh(thalGeo, makeOrgMat('#7dd3fc', 0.34));
    m.position.set(side * 0.25, 0.02, -0.15);
    m.rotation.y = side * -0.12;
    register('thalamus', m);
    thalamus.add(m);
  }
  root.add(thalamus);

  // 3. Hippocampus + Fornix (paired seahorse-like curved C-arcs!)
  const hippocampus = new THREE.Group();
  for (const side of [-1, 1] as const) {
    const hipCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.56, -0.49, 0.06),
      new THREE.Vector3(side * 0.58, -0.44, -0.34),
      new THREE.Vector3(side * 0.46, -0.16, -0.64),
      new THREE.Vector3(side * 0.24, 0.22, -0.46),
      new THREE.Vector3(side * 0.11, 0.28, 0.04),
      new THREE.Vector3(side * 0.12, -0.14, 0.26),
    ]);
    const hipGeo = new THREE.TubeGeometry(hipCurve, 44, 0.064, 14, false);
    const p = hipGeo.attributes.position as THREE.BufferAttribute;
    const center = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const segIdx = Math.floor(i / 15);
      const u = segIdx / 44;
      hipCurve.getPointAt(Math.min(1, u), center);
      const scale = u < 0.45 ? 1.22 : 0.58 + 0.42 * (1 - (u - 0.45) / 0.55);
      const vx = center.x + (p.getX(i) - center.x) * scale;
      const vy = center.y + (p.getY(i) - center.y) * scale;
      const vz = center.z + (p.getZ(i) - center.z) * scale;
      p.setXYZ(i, vx, vy, vz);
    }
    hipGeo.computeVertexNormals();
    const m = new THREE.Mesh(hipGeo, makeOrgMat('#34d399', 0.36));
    register('hippocampus', m);
    hippocampus.add(m);
  }
  root.add(hippocampus);

  // 4. Amygdala (paired almond-shaped nuclei right in front of hippocampus)
  const amygdala = new THREE.Group();
  const amygGeo = new THREE.SphereGeometry(0.12, 24, 20);
  amygGeo.scale(0.92, 0.86, 1.15);
  for (const side of [-1, 1] as const) {
    const m = new THREE.Mesh(amygGeo, makeOrgMat('#f97316', 0.38));
    m.position.set(side * 0.54, -0.48, 0.22);
    register('amygdala', m);
    amygdala.add(m);
  }
  root.add(amygdala);

  // 5. Nucleus Accumbens (paired ventral striatal reward pearls)
  const nac = new THREE.Group();
  const nacGeo = new THREE.SphereGeometry(0.11, 24, 20);
  nacGeo.scale(0.95, 0.85, 1.22);
  for (const side of [-1, 1] as const) {
    const m = new THREE.Mesh(nacGeo, makeOrgMat('#facc15', 0.38));
    m.position.set(side * 0.24, -0.22, 0.68);
    register('nac', m);
    nac.add(m);
  }
  root.add(nac);

  // 6. Hypothalamus (midline autonomic hub beneath thalamus)
  const hypothalamus = new THREE.Group();
  const hypoGeo = new THREE.SphereGeometry(0.115, 24, 20);
  hypoGeo.scale(1.05, 0.85, 1.0);
  const hypoMesh = new THREE.Mesh(hypoGeo, makeOrgMat('#f43f5e', 0.38));
  hypoMesh.position.set(0, -0.45, 0.16);
  register('hypothalamus', hypoMesh);
  hypothalamus.add(hypoMesh);
  root.add(hypothalamus);

  // 7. Anterior Cingulate Cortex ribbons (curving right above corpus callosum)
  const acc = new THREE.Group();
  for (const side of [-1, 1] as const) {
    const accCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.15, -0.04, 0.90),
      new THREE.Vector3(side * 0.15, 0.34, 1.00),
      new THREE.Vector3(side * 0.15, 0.60, 0.54),
      new THREE.Vector3(side * 0.15, 0.62, -0.02),
    ]);
    const accGeo = new THREE.TubeGeometry(accCurve, 32, 0.056, 12, false);
    const m = new THREE.Mesh(accGeo, makeOrgMat('#fb7185', 0.28));
    register('acc', m);
    acc.add(m);
  }
  root.add(acc);

  // 8. Insula (paired deep lobes tucked inside Sylvian fissure)
  const insula = new THREE.Group();
  const insGeo = new THREE.SphereGeometry(0.20, 24, 20);
  insGeo.scale(0.42, 0.82, 1.32);
  for (const side of [-1, 1] as const) {
    const m = new THREE.Mesh(insGeo, makeOrgMat('#38bdf8', 0.24));
    m.position.set(side * 0.94, -0.04, 0.24);
    m.rotation.z = side * 0.16;
    register('insula', m);
    insula.add(m);
  }
  root.add(insula);

  return {
    root,
    structures: {
      thalamus,
      hippocampus,
      amygdala,
      nac,
      hypothalamus,
      acc,
      insula,
      corpusCallosum,
    },
    regionMeshes,
  };
}
