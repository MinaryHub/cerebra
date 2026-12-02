import * as THREE from 'three';
import { corticalFold, noise3D } from './noise';
import { REGION_MAP } from '../data/neuroscience';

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

export interface CorticalPatchEntry {
  regionId: string;
  side: -1 | 1;
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  volumeBackMesh: THREE.Mesh;
  volumeFrontMesh: THREE.Mesh;
  volumeBackMat: THREE.ShaderMaterial;
  volumeFrontMat: THREE.ShaderMaterial;
}

/**
 * Generates an anatomically sculpted cerebral hemisphere (side = -1 for Left, +1 for Right)
 * with realistic lobar proportions, Sylvian fissure, central sulcus, temporal lobe bulge,
 * flat medial wall along the longitudinal fissure, and domain-warped cortical gyri/sulci.
 */
const sat = (v: number) => Math.max(0, Math.min(1, v));

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = sat((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

/** Muted textbook lobe palette: frontal / parietal / temporal / occipital. */
export const LOBE_COLORS = {
  frontal: new THREE.Color('#5d86e8'),
  parietal: new THREE.Color('#e3b84f'),
  temporal: new THREE.Color('#4fb886'),
  occipital: new THREE.Color('#d8667c'),
} as const;

export function createHemisphereGeometry(side: -1 | 1, widthSegments = 288, heightSegments = 216): THREE.BufferGeometry {
  // Dense tessellation so narrow sulci read as real grooves rather than soft dents.
  // (A coarse copy of the same surface is used as an invisible ray-picking proxy.)
  const geo = new THREE.SphereGeometry(1, widthSegments, heightSegments);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const lobeColors = new Float32Array(count * 3);
  const depths = new Float32Array(count);
  const carves = new Float32Array(count);
  const sphereCoords = new Float32Array(count * 3);

  const v = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    v.fromBufferAttribute(pos, i);
    const nx = v.x;
    const ny = v.y;
    const nz = v.z;
    sphereCoords[i * 3] = nx;
    sphereCoords[i * 3 + 1] = ny;
    sphereCoords[i * 3 + 2] = nz;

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
    const sy = 1 + 0.35 * wFrontal + 0.22 * wTemporal - 0.25 * wCentral;
    const sz = 1 - 0.25 * wFrontal - 0.16 * wTemporal + 0.45 * wCentral;

    // 4c. Named secondary & medial sulci (lateral temporal/frontal/parietal + medial calcarine & cingulate)
    let secondaryIndent = 0;
    const groove = (d: number, width: number) => Math.exp(-((d / width) ** 2));
    if (lat > 0.26) {
      const latW = sat((lat - 0.26) / 0.28);
      // Superior & inferior temporal sulci — parallel below the Sylvian fissure
      secondaryIndent += groove(ny - (ySyl - 0.24), 0.058) * wTemporal * sat((0.6 - nz) / 0.3) * 1.05;
      secondaryIndent += groove(ny - (ySyl - 0.44), 0.055) * wTemporal * sat((0.45 - nz) / 0.3) * 0.72;
      // Superior & inferior frontal sulci — horizontal grooves splitting the frontal gyri
      secondaryIndent += groove(ny - (0.56 - 0.12 * nz), 0.055) * wFrontal * 0.95;
      secondaryIndent += groove(ny - (0.16 - 0.18 * nz), 0.055) * wFrontal * 0.85;
      // Precentral & postcentral sulci — bracketing the motor and sensory strips
      const strip = sat((ny - ySyl - 0.05) / 0.15);
      secondaryIndent += groove(nz - (zCen + 0.15), 0.044) * strip * 0.90;
      secondaryIndent += groove(nz - (zCen - 0.14), 0.044) * strip * 0.80;
      // Intraparietal sulcus — between the superior and inferior parietal lobules
      const parietalZone = sat((zCen - 0.14 - nz) / 0.1) * sat((nz - zPOl) / 0.12);
      secondaryIndent += groove(ny - (0.46 + 0.12 * nz), 0.05) * parietalZone * 0.90;
      secondaryIndent *= latW;
    } else if (lat < 0.05) {
      const medW = sat((0.05 - lat) / 0.22);
      // Calcarine Sulcus on medial occipital wall (V1 landmark)
      const calcZone = sat((-0.45 - nz) / 0.2);
      secondaryIndent += groove(ny - (-0.08 - 0.12 * (nz + 0.7)), 0.055) * calcZone * medW * 0.95;
      // Cingulate Sulcus arching over corpus callosum on medial frontal/parietal wall
      const cingY = 0.56 - 0.38 * ((nz - 0.12) ** 2);
      const cingZone = sat((nz + 0.35) / 0.2) * sat((0.78 - nz) / 0.2);
      secondaryIndent += groove(ny - cingY, 0.052) * cingZone * medW * 0.82;
    }

    // 5. Realistic Multi-Octave Gyri & Sulci Convolution via Smooth Domain-Warped 3D Folding
    const primaryFold = corticalFold(
      x * 1.06 + side * 0.17,
      y * 1.06 * sy,
      z * 1.06 * sz
    );
    // Tertiary higher-frequency gyral dimples & secondary branching sulci for lifelike packed folds
    const tertiaryFold = corticalFold(
      x * 2.05 - side * 0.43,
      y * 2.05 * sy + 0.31,
      z * 2.05 * sz - 0.27
    );
    const foldVal = sat(primaryFold * 0.86 + tertiaryFold * 0.18 - 0.04);
    const medialDamp = lat < 0.04 ? 0.34 : 1.0;

    const sulcusCarve =
      (foldVal - 0.7) * 0.162 * medialDamp -
      sylvianIndent * 0.255 -
      centralIndent * 0.078 -
      poIndent * 0.055 -
      secondaryIndent * 0.050;

    // Carving is applied in a second pass along the true normal of this base shape
    carves[i] = sulcusCarve;
    pos.setXYZ(i, x, y, z);

    // Encode anatomical curvature / ambient occlusion in vertex color
    const depth = Math.max(
      0,
      Math.min(1, foldVal - sylvianIndent * 0.78 - centralIndent * 0.48 - secondaryIndent * 0.44 - poIndent * 0.34)
    );
    depths[i] = depth;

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

  // Pass 2: displace along the base surface normal (an approximate radial direction sheared
  // the sulcal walls into plate-like ledges). Normals are welded across the sphere seam so
  // duplicate seam vertices move identically and no crack opens.
  const canon = weldMap(geo);
  // A distance field creases where a point is equidistant from two sulci (the gyral crest);
  // two rounds of mesh smoothing on the displacement round those crests off.
  const smoothCarves = smoothScalar(geo, canon, carves, 2);
  carves.set(smoothCarves);
  depths.set(smoothScalar(geo, canon, depths, 1));
  geo.computeVertexNormals();
  weldNormals(geo, canon);
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < count; i++) {
    const c = carves[i] * (nrm.getX(i) * side < 0 ? 0.6 : 1); // shallower on the medial wall
    let x = pos.getX(i) + nrm.getX(i) * c;
    const y = pos.getY(i) + nrm.getY(i) * c;
    const z = pos.getZ(i) + nrm.getZ(i) * c;
    // Keep hemispheres cleanly separated across the longitudinal fissure
    if (side === 1 && x < 0.028) x = 0.028;
    if (side === -1 && x > -0.028) x = -0.028;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  weldNormals(geo, canon);

  // Baked cavity occlusion from the actual mesh: crevices, fissures and the gaps between lobes
  // darken in proportion to how deeply they are recessed (not just where the fold noise says).
  const cavity = computeCavity(geo, 5);
  for (let i = 0; i < count; i++) {
    const ao = Math.max(0.25, Math.min(1, 1 - cavity[i] * 1.6));
    // Crevice shading: sqrt keeps crowns and walls bright and confines the darkness to a thin
    // line at the sulcal floor — how tightly packed gyri look on a real brain.
    const depth = Math.sqrt(depths[i]) * ao;
    colors[i * 3] = 0.18 + depth * 0.72;
    colors[i * 3 + 1] = 0.24 + depth * 0.7;
    colors[i * 3 + 2] = 0.34 + depth * 0.62;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('lobeColor', new THREE.BufferAttribute(lobeColors, 3));
  geo.userData.sphereCoords = sphereCoords;
  geo.userData.gyriDepth = depths;
  return geo;
}

/**
 * Evaluates smooth anatomical territory membership [0, 1] for each cortical region
 * directly aligned with the sculpted Central Sulcus, Sylvian Fissure, and Parieto-Occipital Sulcus.
 */
function corticalRegionMask(
  regionId: string,
  nx: number,
  ny: number,
  nz: number,
  side: -1 | 1
): number {
  const lat = nx * side;
  const zCentral = -0.06 + (0.65 - ny) * 0.32;
  const ySylvian = -0.10 - 0.26 * nz;
  const zPO = -0.62 + (0.5 - ny) * 0.18;

  switch (regionId) {
    case 'pfc': {
      const zIn = smoothstep(0.42, 0.56, nz);
      const yIn = smoothstep(-0.22, -0.06, ny);
      const latIn = smoothstep(-0.22, 0.05, lat);
      return zIn * yIn * latIn;
    }
    case 'ofc': {
      const zIn = smoothstep(0.24, 0.40, nz);
      const yIn = 1.0 - smoothstep(-0.28, -0.10, ny);
      const latIn = smoothstep(-0.15, 0.10, lat);
      return zIn * yIn * latIn;
    }
    case 'm1': {
      const dz = nz - zCentral;
      const stripFront = 1.0 - smoothstep(0.15, 0.25, dz);
      const stripBack = smoothstep(-0.01, 0.05, dz);
      const yLow = smoothstep(0.04, 0.18, ny);
      const latIn = smoothstep(0.02, 0.16, lat);
      return stripFront * stripBack * yLow * latIn;
    }
    case 's1': {
      const dz = nz - zCentral;
      const stripFront = 1.0 - smoothstep(-0.05, 0.01, dz);
      const stripBack = smoothstep(-0.25, -0.15, dz);
      const yLow = smoothstep(0.04, 0.18, ny);
      const latIn = smoothstep(0.02, 0.16, lat);
      return stripFront * stripBack * yLow * latIn;
    }
    case 'ppc': {
      const front = 1.0 - smoothstep(zCentral - 0.26, zCentral - 0.16, nz);
      const back = smoothstep(zPO - 0.06, zPO + 0.08, nz);
      const yLow = smoothstep(0.12, 0.28, ny);
      const latIn = smoothstep(0.02, 0.16, lat);
      return front * back * yLow * latIn;
    }
    case 'v1': {
      const zIn = 1.0 - smoothstep(-0.80, -0.66, nz);
      const yHigh = 1.0 - smoothstep(0.36, 0.54, ny);
      const yLow = smoothstep(-0.55, -0.36, ny);
      const latIn = smoothstep(-0.25, 0.02, lat);
      return zIn * yHigh * yLow * latIn;
    }
    case 'a1': {
      const zFront = 1.0 - smoothstep(0.08, 0.22, nz);
      const zBack = smoothstep(-0.34, -0.20, nz);
      const yTop = 1.0 - smoothstep(ySylvian - 0.04, ySylvian + 0.06, ny);
      const yBot = smoothstep(ySylvian - 0.34, ySylvian - 0.20, ny);
      const latIn = smoothstep(0.42, 0.58, lat);
      return zFront * zBack * yTop * yBot * latIn;
    }
    case 'broca': {
      if (side !== -1) return 0;
      const zFront = 1.0 - smoothstep(0.42, 0.54, nz);
      const zBack = smoothstep(0.12, 0.24, nz);
      const yTop = 1.0 - smoothstep(ySylvian + 0.28, ySylvian + 0.42, ny);
      const yBot = smoothstep(ySylvian - 0.02, ySylvian + 0.08, ny);
      const latIn = smoothstep(0.44, 0.60, lat);
      return zFront * zBack * yTop * yBot * latIn;
    }
    case 'wernicke': {
      if (side !== -1) return 0;
      const zFront = 1.0 - smoothstep(-0.30, -0.18, nz);
      const zBack = smoothstep(-0.66, -0.52, nz);
      const yTop = 1.0 - smoothstep(ySylvian + 0.14, ySylvian + 0.28, ny);
      const yBot = smoothstep(ySylvian - 0.30, ySylvian - 0.16, ny);
      const latIn = smoothstep(0.42, 0.58, lat);
      return zFront * zBack * yTop * yBot * latIn;
    }
    default:
      return 0;
  }
}

const CORTICAL_REGION_IDS = ['pfc', 'ofc', 'm1', 's1', 'ppc', 'v1', 'a1', 'broca', 'wernicke'] as const;

/** Anatomical inward parenchymal wedge depth (fraction toward hemisphere white-matter core). */
const CORTICAL_VOLUME_DEPTH: Record<string, number> = {
  pfc: 0.42,
  ofc: 0.36,
  m1: 0.28,
  s1: 0.28,
  ppc: 0.36,
  v1: 0.44,
  a1: 0.34,
  broca: 0.32,
  wernicke: 0.32,
};

/**
 * Constructs a watertight, closed 3D volumetric solid slab for a cortical region:
 *   - Outer gyri-inset cap (faceType = 0, depthT = 0)
 *   - Smooth cross-section cut side walls slicing inward to white matter (faceType = 1, depthT = 0→1)
 *   - Inner subcortical floor boundary (faceType = 2, depthT = 1)
 */
function buildCorticalVolumeGeometry(
  volSrcGeo: THREE.BufferGeometry,
  regionId: string,
  side: -1 | 1,
  canon: Int32Array
): THREE.BufferGeometry | null {
  const srcPos = volSrcGeo.attributes.position as THREE.BufferAttribute;
  const srcNorm = volSrcGeo.attributes.normal as THREE.BufferAttribute;
  const srcIdx = volSrcGeo.index!;
  const sphereCoords = volSrcGeo.userData.sphereCoords as Float32Array;
  const gyriDepth = volSrcGeo.userData.gyriDepth as Float32Array;
  const vertCount = srcPos.count;

  const masks = new Float32Array(vertCount);
  for (let i = 0; i < vertCount; i++) {
    masks[i] = corticalRegionMask(
      regionId,
      sphereCoords[i * 3],
      sphereCoords[i * 3 + 1],
      sphereCoords[i * 3 + 2],
      side
    );
  }

  const MASK_CUT = 0.36;
  const triCount = srcIdx.count / 3;
  const selTris: [number, number, number][] = [];
  const edgeSet = new Set<string>();
  const usedCanons = new Set<number>();

  for (let t = 0; t < triCount; t++) {
    const a = srcIdx.getX(t * 3);
    const b = srcIdx.getX(t * 3 + 1);
    const c = srcIdx.getX(t * 3 + 2);
    if ((masks[a] + masks[b] + masks[c]) / 3 < MASK_CUT) continue;
    const ca = canon[a];
    const cb = canon[b];
    const cc = canon[c];
    if (ca === cb || cb === cc || cc === ca) continue;
    selTris.push([ca, cb, cc]);
    edgeSet.add(`${ca}_${cb}`);
    edgeSet.add(`${cb}_${cc}`);
    edgeSet.add(`${cc}_${ca}`);
    usedCanons.add(ca);
    usedCanons.add(cb);
    usedCanons.add(cc);
  }

  if (selTris.length === 0) return null;

  const depthRatio = CORTICAL_VOLUME_DEPTH[regionId] ?? 0.34;
  const coreX = side * 0.44;
  const coreY = 0.02;
  const coreZ = 0.02;
  const insetDist = 0.018;

  // Precompute outer-inset and inner-floor positions per canonical vertex
  const outCoords = new Map<number, [number, number, number]>();
  const inCoords = new Map<number, [number, number, number]>();
  const surfNorms = new Map<number, [number, number, number]>();

  for (const cv of usedCanons) {
    const nx = srcNorm.getX(cv);
    const ny = srcNorm.getY(cv);
    const nz = srcNorm.getZ(cv);
    const ox = srcPos.getX(cv) - nx * insetDist;
    const oy = srcPos.getY(cv) - ny * insetDist;
    const oz = srcPos.getZ(cv) - nz * insetDist;
    outCoords.set(cv, [ox, oy, oz]);
    surfNorms.set(cv, [nx, ny, nz]);

    let ix = ox + (coreX - ox) * depthRatio;
    const iy = oy + (coreY - oy) * depthRatio;
    const iz = oz + (coreZ - oz) * depthRatio;
    // Keep inner subcortical floor cleanly inside its own hemisphere (never cross midline)
    if (side === 1) ix = Math.max(0.08, ix);
    else ix = Math.min(-0.08, ix);
    inCoords.set(cv, [ix, iy, iz]);
  }

  // Identify true anatomical perimeter edges before building faces so we can smooth boundary staircase corners
  const boundaryEdges: [number, number][] = [];
  const boundaryNeighbors = new Map<number, Set<number>>();
  for (const [ca, cb, cc] of selTris) {
    const triEdges: [number, number][] = [
      [ca, cb],
      [cb, cc],
      [cc, ca],
    ];
    for (const [u, v] of triEdges) {
      if (!edgeSet.has(`${v}_${u}`)) {
        boundaryEdges.push([u, v]);
        if (!boundaryNeighbors.has(u)) boundaryNeighbors.set(u, new Set());
        if (!boundaryNeighbors.has(v)) boundaryNeighbors.set(v, new Set());
        boundaryNeighbors.get(u)!.add(v);
        boundaryNeighbors.get(v)!.add(u);
      }
    }
  }

  // 2 passes of gentle 1D Laplacian smoothing along the perimeter loop removes grid stair-stepping on cut walls
  for (let pass = 0; pass < 2; pass++) {
    const nextOut = new Map<number, [number, number, number]>();
    const nextIn = new Map<number, [number, number, number]>();
    for (const [vid, nbs] of boundaryNeighbors.entries()) {
      if (nbs.size < 2) continue;
      let ox = 0, oy = 0, oz = 0;
      let ix = 0, iy = 0, iz = 0;
      for (const nb of nbs) {
        const po = outCoords.get(nb)!;
        const pi = inCoords.get(nb)!;
        ox += po[0]; oy += po[1]; oz += po[2];
        ix += pi[0]; iy += pi[1]; iz += pi[2];
      }
      const inv = 1 / nbs.size;
      const co = outCoords.get(vid)!;
      const ci = inCoords.get(vid)!;
      const w = 0.42;
      nextOut.set(vid, [
        co[0] + (ox * inv - co[0]) * w,
        co[1] + (oy * inv - co[1]) * w,
        co[2] + (oz * inv - co[2]) * w,
      ]);
      nextIn.set(vid, [
        ci[0] + (ix * inv - ci[0]) * w,
        ci[1] + (iy * inv - ci[1]) * w,
        ci[2] + (iz * inv - ci[2]) * w,
      ]);
    }
    for (const [vid, p] of nextOut) outCoords.set(vid, p);
    for (const [vid, p] of nextIn) inCoords.set(vid, p);
  }

  const outPos: number[] = [];
  const outNorm: number[] = [];
  const outFaceType: number[] = [];
  const outDepthT: number[] = [];
  const outGyri: number[] = [];
  const indices: number[] = [];

  const pushVert = (
    p: [number, number, number],
    n: [number, number, number],
    faceType: number,
    depthT: number,
    gyri: number
  ): number => {
    const idx = outPos.length / 3;
    outPos.push(p[0], p[1], p[2]);
    outNorm.push(n[0], n[1], n[2]);
    outFaceType.push(faceType);
    outDepthT.push(depthT);
    outGyri.push(gyri);
    return idx;
  };

  // 1. Outer gyri-inset cap (faceType = 0, depthT = 0)
  const topMap = new Map<number, number>();
  for (const cv of usedCanons) {
    topMap.set(cv, pushVert(outCoords.get(cv)!, surfNorms.get(cv)!, 0.0, 0.0, gyriDepth[cv]));
  }
  for (const [ca, cb, cc] of selTris) {
    indices.push(topMap.get(ca)!, topMap.get(cb)!, topMap.get(cc)!);
  }

  // 2. Inner white-matter floor cap (faceType = 2, depthT = 1, reversed winding)
  const botMap = new Map<number, number>();
  for (const cv of usedCanons) {
    const sn = surfNorms.get(cv)!;
    botMap.set(cv, pushVert(inCoords.get(cv)!, [-sn[0], -sn[1], -sn[2]], 2.0, 1.0, 0.55));
  }
  for (const [ca, cb, cc] of selTris) {
    indices.push(botMap.get(cc)!, botMap.get(cb)!, botMap.get(ca)!);
  }

  // 3. Accumulate smooth outward normals along curved perimeter walls
  const wallNormAcc = new Map<number, [number, number, number]>();
  for (const [u, v] of boundaryEdges) {
    const tu = outCoords.get(u)!;
    const bu = inCoords.get(u)!;
    const tv = outCoords.get(v)!;
    // D = bu - tu (inward), E = tv - tu (along edge) => D × E points strictly outward
    const dx = bu[0] - tu[0];
    const dy = bu[1] - tu[1];
    const dz = bu[2] - tu[2];
    const ex = tv[0] - tu[0];
    const ey = tv[1] - tu[1];
    const ez = tv[2] - tu[2];
    let wx = dy * ez - dz * ey;
    let wy = dz * ex - dx * ez;
    let wz = dx * ey - dy * ex;
    const len = Math.hypot(wx, wy, wz);
    if (len > 1e-6) {
      wx /= len;
      wy /= len;
      wz /= len;
      for (const vid of [u, v]) {
        const acc = wallNormAcc.get(vid);
        if (acc) {
          acc[0] += wx;
          acc[1] += wy;
          acc[2] += wz;
        } else {
          wallNormAcc.set(vid, [wx, wy, wz]);
        }
      }
    }
  }

  const getWallNorm = (vid: number): [number, number, number] => {
    const acc = wallNormAcc.get(vid);
    if (!acc) return [0, 1, 0];
    const l = Math.hypot(acc[0], acc[1], acc[2]) || 1;
    return [acc[0] / l, acc[1] / l, acc[2] / l];
  };

  for (const [u, v] of boundaryEdges) {
    const nu = getWallNorm(u);
    const nv = getWallNorm(v);
    const vTopU = pushVert(outCoords.get(u)!, nu, 1.0, 0.0, gyriDepth[u]);
    const vBotU = pushVert(inCoords.get(u)!, nu, 1.0, 1.0, 0.5);
    const vBotV = pushVert(inCoords.get(v)!, nv, 1.0, 1.0, 0.5);
    const vTopV = pushVert(outCoords.get(v)!, nv, 1.0, 0.0, gyriDepth[v]);
    // Outward-facing wall quad
    indices.push(vTopU, vBotU, vTopV);
    indices.push(vTopV, vBotU, vBotV);
  }

  const volGeo = new THREE.BufferGeometry();
  volGeo.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
  volGeo.setAttribute('normal', new THREE.Float32BufferAttribute(outNorm, 3));
  volGeo.setAttribute('aFaceType', new THREE.Float32BufferAttribute(outFaceType, 1));
  volGeo.setAttribute('aDepthT', new THREE.Float32BufferAttribute(outDepthT, 1));
  volGeo.setAttribute('aGyri', new THREE.Float32BufferAttribute(outGyri, 1));
  volGeo.setIndex(indices);
  return volGeo;
}

/** Creates a NaN-safe volumetric cortical slab ShaderMaterial for back- or front-face pass. */
function createCorticalVolumeMaterial(colorHex: string, isFrontPass: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uVolumeOpacity: { value: 0.0 },
      uGlow: { value: 0.0 },
      uPulse: { value: 0.0 },
      uIsFrontPass: { value: isFrontPass ? 1.0 : 0.0 },
    },
    vertexShader: `
      attribute float aFaceType;
      attribute float aDepthT;
      attribute float aGyri;
      varying float vFaceType;
      varying float vDepthT;
      varying float vGyri;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vFaceType = aFaceType;
        vDepthT = aDepthT;
        vGyri = aGyri;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uVolumeOpacity;
      uniform float uGlow;
      uniform float uPulse;
      uniform float uIsFrontPass;
      varying float vFaceType;
      varying float vDepthT;
      varying float vGyri;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        if (uVolumeOpacity < 0.003) discard;

        vec3 N = vNormal / max(length(vNormal), 1e-5);
        if (!gl_FrontFacing) N = -N;
        vec3 V = vViewPos / max(length(vViewPos), 1e-5);

        vec3 L1 = normalize(vec3(0.55, 0.72, 0.62));
        vec3 L2 = normalize(vec3(-0.62, -0.35, -0.58));
        float ndotl = max(dot(N, L1), 0.0) * 0.78 + max(dot(N, L2), 0.0) * 0.34;
        float fresnel = pow(max(1.0 - clamp(dot(N, V), 0.0, 1.0), 1e-4), 1.9);

        float isWall = step(0.5, vFaceType) * (1.0 - step(1.5, vFaceType));
        float isFloor = step(1.5, vFaceType);
        float isCap = 1.0 - isWall - isFloor;

        // Cortical gray-matter ribbon (follows outer gyri undulations) -> fibrous white-matter core
        float ribbonEdge = 0.24 + 0.14 * vGyri;
        float grayBand = 1.0 - smoothstep(ribbonEdge - 0.06, ribbonEdge + 0.08, vDepthT);
        float outerEdgeRim = 1.0 - smoothstep(0.0, 0.09, vDepthT);
        float innerEdgeRim = smoothstep(0.89, 1.0, vDepthT);
        // Gray/white matter junction contour + deep laminar reference band + subtle radial fibers
        float d1 = (vDepthT - ribbonEdge) / 0.026;
        float d2 = (vDepthT - 0.68) / 0.030;
        float junctionLine = exp(-(d1 * d1));
        float deepBand = exp(-(d2 * d2));
        float fiberGrain = 0.5 + 0.5 * sin(vGyri * 42.0 + vDepthT * 14.0);
        float whiteFibers = (1.0 - grayBand) * fiberGrain * 0.14;
        float strata = junctionLine * 0.65 + deepBand * 0.30;

        vec3 warmHighlight = mix(uColor, vec3(1.0, 0.97, 0.90), 0.50);
        vec3 grayMatterCol = mix(uColor, warmHighlight, 0.18 + 0.24 * vGyri);
        vec3 whiteMatterCol = mix(uColor * 0.56, vec3(0.88, 0.92, 0.98), 0.18 + whiteFibers);
        vec3 wallBase = mix(whiteMatterCol, grayMatterCol, grayBand);

        // Per-face volumetric coloring & alpha
        vec3 wallCol = mix(wallBase, warmHighlight, clamp(outerEdgeRim * 0.64 + innerEdgeRim * 0.48 + strata * 0.40 + fresnel * 0.26, 0.0, 1.0));
        wallCol *= (0.56 + 0.56 * ndotl + uGlow * 0.46 + uPulse * 0.16);
        float wallAlpha = uVolumeOpacity * (0.58 + 0.28 * grayBand + 0.26 * fresnel + 0.30 * outerEdgeRim + 0.22 * innerEdgeRim + 0.18 * strata);

        vec3 floorCol = mix(uColor * 0.58, warmHighlight, 0.24 + 0.36 * fresnel) * (0.52 + 0.48 * ndotl + uGlow * 0.42);
        float floorAlpha = uVolumeOpacity * (0.34 + 0.30 * fresnel);

        float gyriShade = 0.46 + 0.54 * vGyri;
        vec3 capCol = mix(uColor, warmHighlight, fresnel * 0.38) * ((0.50 + 0.50 * ndotl) * gyriShade + uGlow * 0.40 + uPulse * 0.14);
        float capAlpha = uVolumeOpacity * (0.14 + 0.28 * fresnel);

        vec3 finalCol = wallCol * isWall + floorCol * isFloor + capCol * isCap;
        float finalAlpha = wallAlpha * isWall + floorAlpha * isFloor + capAlpha * isCap;

        // Back-face interior pass is slightly softer so front cut walls clearly read in front
        float passWeight = mix(0.76, 1.0, uIsFrontPass);
        gl_FragColor = vec4(finalCol, clamp(finalAlpha * passWeight, 0.0, 0.88));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: isFrontPass ? THREE.FrontSide : THREE.BackSide,
  });
}

/**
 * Builds gyri-conforming outer surface patches AND closed 3D volumetric anatomical slabs
 * for all 9 cortical regions directly from the sculpted left & right hemisphere geometries.
 */
export function createCorticalTerritoryMeshes(
  leftHemiGeo: THREE.BufferGeometry,
  rightHemiGeo: THREE.BufferGeometry,
  leftVolSrcGeo: THREE.BufferGeometry,
  rightVolSrcGeo: THREE.BufferGeometry
): {
  leftGroup: THREE.Group;
  rightGroup: THREE.Group;
  patches: CorticalPatchEntry[];
} {
  const leftGroup = new THREE.Group();
  leftGroup.name = 'LeftCorticalTerritories';
  const rightGroup = new THREE.Group();
  rightGroup.name = 'RightCorticalTerritories';
  const patches: CorticalPatchEntry[] = [];

  const leftCanon = weldMap(leftVolSrcGeo);
  const rightCanon = weldMap(rightVolSrcGeo);

  const hemiPairs: {
    side: -1 | 1;
    geo: THREE.BufferGeometry;
    volSrcGeo: THREE.BufferGeometry;
    canon: Int32Array;
    group: THREE.Group;
  }[] = [
    { side: -1, geo: leftHemiGeo, volSrcGeo: leftVolSrcGeo, canon: leftCanon, group: leftGroup },
    { side: 1, geo: rightHemiGeo, volSrcGeo: rightVolSrcGeo, canon: rightCanon, group: rightGroup },
  ];

  for (const { side, geo, volSrcGeo, canon, group } of hemiPairs) {
    const srcPos = geo.attributes.position as THREE.BufferAttribute;
    const srcNorm = geo.attributes.normal as THREE.BufferAttribute;
    const srcIdx = geo.index!;
    const sphereCoords = geo.userData.sphereCoords as Float32Array;
    const gyriDepth = geo.userData.gyriDepth as Float32Array;
    const vertCount = srcPos.count;

    for (const regionId of CORTICAL_REGION_IDS) {
      const reg = REGION_MAP.get(regionId);
      if (!reg) continue;
      if ((regionId === 'broca' || regionId === 'wernicke') && side !== -1) continue;

      const masks = new Float32Array(vertCount);
      let anyInside = false;
      for (let i = 0; i < vertCount; i++) {
        const m = corticalRegionMask(
          regionId,
          sphereCoords[i * 3],
          sphereCoords[i * 3 + 1],
          sphereCoords[i * 3 + 2],
          side
        );
        masks[i] = m;
        if (m > 0.04) anyInside = true;
      }
      if (!anyInside) continue;

      const newIndices: number[] = [];
      const oldToNew = new Int32Array(vertCount).fill(-1);
      const outPos: number[] = [];
      const outNorm: number[] = [];
      const outMask: number[] = [];
      const outGyri: number[] = [];

      const triCount = srcIdx.count / 3;
      const offsetDist = 0.015;

      for (let t = 0; t < triCount; t++) {
        const a = srcIdx.getX(t * 3);
        const b = srcIdx.getX(t * 3 + 1);
        const c = srcIdx.getX(t * 3 + 2);
        if (masks[a] < 0.02 && masks[b] < 0.02 && masks[c] < 0.02) continue;

        for (const vi of [a, b, c]) {
          let ni = oldToNew[vi];
          if (ni === -1) {
            ni = outPos.length / 3;
            oldToNew[vi] = ni;
            const nx = srcNorm.getX(vi);
            const ny = srcNorm.getY(vi);
            const nz = srcNorm.getZ(vi);
            outPos.push(
              srcPos.getX(vi) + nx * offsetDist,
              srcPos.getY(vi) + ny * offsetDist,
              srcPos.getZ(vi) + nz * offsetDist
            );
            outNorm.push(nx, ny, nz);
            outMask.push(masks[vi]);
            outGyri.push(gyriDepth[vi]);
          }
          newIndices.push(ni);
        }
      }

      if (newIndices.length === 0) continue;

      const patchGeo = new THREE.BufferGeometry();
      patchGeo.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
      patchGeo.setAttribute('normal', new THREE.Float32BufferAttribute(outNorm, 3));
      patchGeo.setAttribute('aMask', new THREE.Float32BufferAttribute(outMask, 1));
      patchGeo.setAttribute('aGyri', new THREE.Float32BufferAttribute(outGyri, 1));
      patchGeo.setIndex(newIndices);

      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(reg.color) },
          uFillOpacity: { value: 0.0 },
          uBorderOpacity: { value: 0.0 },
          uGlow: { value: 0.0 },
          uPulse: { value: 0.0 },
        },
        vertexShader: `
          attribute float aMask;
          attribute float aGyri;
          varying float vMask;
          varying float vGyri;
          varying vec3 vNormal;
          varying vec3 vViewPos;
          void main() {
            vMask = aMask;
            vGyri = aGyri;
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vViewPos = -mvPos.xyz;
            vNormal = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          uniform float uFillOpacity;
          uniform float uBorderOpacity;
          uniform float uGlow;
          uniform float uPulse;
          varying float vMask;
          varying float vGyri;
          varying vec3 vNormal;
          varying vec3 vViewPos;
          void main() {
            float inside = smoothstep(0.30, 0.44, vMask);
            if (inside < 0.005) discard;

            float borderBand = smoothstep(0.28, 0.39, vMask) * (1.0 - smoothstep(0.41, 0.56, vMask));

            vec3 N = vNormal / max(length(vNormal), 1e-5);
            vec3 V = vViewPos / max(length(vViewPos), 1e-5);
            vec3 L = normalize(vec3(0.55, 0.72, 0.62));
            float ndotl = max(dot(N, L), 0.0);
            float fresnel = pow(max(1.0 - clamp(dot(N, V), 0.0, 1.0), 1e-4), 2.1);

            float gyriShade = 0.42 + 0.58 * vGyri;
            float lighting = (0.48 + 0.52 * ndotl) * gyriShade;

            vec3 fillCol = uColor * (lighting + uGlow * 0.60 + uPulse * 0.22);
            vec3 rimCol = mix(uColor, vec3(1.0, 0.98, 0.92), 0.52);

            vec3 finalCol = mix(fillCol, rimCol, clamp(borderBand * 0.85 + fresnel * 0.42, 0.0, 1.0));
            float alpha = inside * uFillOpacity * (0.68 + 0.48 * fresnel + 0.32 * vGyri)
                        + borderBand * uBorderOpacity;

            gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, 0.92));
          }
        `,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        side: THREE.FrontSide,
      });

      const mesh = new THREE.Mesh(patchGeo, mat);
      mesh.userData.regionId = regionId;
      mesh.userData.isCorticalPatch = true;
      mesh.renderOrder = 20;
      group.add(mesh);

      // Build watertight 3D volumetric solid slab (back interior + front cross-section walls)
      const volGeo = buildCorticalVolumeGeometry(volSrcGeo, regionId, side, canon) ?? patchGeo;
      const volumeBackMat = createCorticalVolumeMaterial(reg.color, false);
      const volumeFrontMat = createCorticalVolumeMaterial(reg.color, true);

      const volumeBackMesh = new THREE.Mesh(volGeo, volumeBackMat);
      volumeBackMesh.userData.regionId = regionId;
      volumeBackMesh.renderOrder = 11.5;
      group.add(volumeBackMesh);

      const volumeFrontMesh = new THREE.Mesh(volGeo, volumeFrontMat);
      volumeFrontMesh.userData.regionId = regionId;
      volumeFrontMesh.renderOrder = 14.2;
      group.add(volumeFrontMesh);

      patches.push({
        regionId,
        side,
        mesh,
        material: mat,
        volumeBackMesh,
        volumeFrontMesh,
        volumeBackMat,
        volumeFrontMat,
      });
    }
  }

  return { leftGroup, rightGroup, patches };
}

/**
 * Per-vertex concavity ("cavity map") of an indexed mesh: the umbrella-Laplacian (mean of the
 * neighbours minus the vertex) projected on the normal and normalised by local edge length.
 * Positive = recessed. Seam / pole duplicates are welded by position so the seam leaves no line.
 * `blur` rounds of neighbour averaging widen fine crevice values into soft occlusion.
 */
/** Canonical vertex id per vertex: duplicates sharing a position (sphere seam / poles) map to one. */
function weldMap(geo: THREE.BufferGeometry): Int32Array {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const n = pos.count;
  const canon = new Int32Array(n);
  const seen = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const key = `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
    const c = seen.get(key);
    if (c === undefined) {
      seen.set(key, i);
      canon[i] = i;
    } else {
      canon[i] = c;
    }
  }
  return canon;
}

/** Average the normals of welded duplicates so seam vertices shade and displace identically. */
function weldNormals(geo: THREE.BufferGeometry, canon: Int32Array): void {
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  const n = nor.count;
  const acc = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const c = canon[i];
    acc[c * 3] += nor.getX(i);
    acc[c * 3 + 1] += nor.getY(i);
    acc[c * 3 + 2] += nor.getZ(i);
  }
  for (let i = 0; i < n; i++) {
    const c = canon[i];
    const x = acc[c * 3];
    const y = acc[c * 3 + 1];
    const z = acc[c * 3 + 2];
    const l = Math.hypot(x, y, z) || 1;
    nor.setXYZ(i, x / l, y / l, z / l);
  }
  nor.needsUpdate = true;
}

/** Neighbour-average a per-vertex scalar over the mesh `iterations` times (seam-welded). */
function smoothScalar(geo: THREE.BufferGeometry, canon: Int32Array, values: Float32Array, iterations: number): Float32Array {
  const idx = geo.index!.array;
  const n = values.length;
  let cur = values;
  for (let it = 0; it < iterations; it++) {
    const acc = new Float32Array(n);
    const num = new Float32Array(n);
    for (let t = 0; t < idx.length; t += 3) {
      const a = canon[idx[t]];
      const b = canon[idx[t + 1]];
      const c = canon[idx[t + 2]];
      acc[a] += cur[b] + cur[c];
      acc[b] += cur[a] + cur[c];
      acc[c] += cur[a] + cur[b];
      num[a] += 2;
      num[b] += 2;
      num[c] += 2;
    }
    const next = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const k = canon[i];
      // Half self, half neighbours: keeps sulci in place while removing kinks
      next[i] = num[k] > 0 ? cur[k] * 0.5 + (acc[k] / num[k]) * 0.5 : cur[i];
    }
    cur = next;
  }
  return cur;
}

function computeCavity(geo: THREE.BufferGeometry, blur: number): Float32Array {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  const index = geo.index!;
  const n = pos.count;
  const canon = weldMap(geo);

  const sum = new Float32Array(n * 3);
  const cnt = new Float32Array(n);
  const edge = new Float32Array(n);
  const idx = index.array;
  const addPair = (a: number, b: number) => {
    const dx = pos.getX(b) - pos.getX(a);
    const dy = pos.getY(b) - pos.getY(a);
    const dz = pos.getZ(b) - pos.getZ(a);
    sum[a * 3] += dx;
    sum[a * 3 + 1] += dy;
    sum[a * 3 + 2] += dz;
    edge[a] += Math.sqrt(dx * dx + dy * dy + dz * dz);
    cnt[a] += 1;
  };
  for (let t = 0; t < idx.length; t += 3) {
    const a = canon[idx[t]];
    const b = canon[idx[t + 1]];
    const c = canon[idx[t + 2]];
    if (a === b || b === c || a === c) continue; // degenerate pole triangles
    addPair(a, b);
    addPair(a, c);
    addPair(b, a);
    addPair(b, c);
    addPair(c, a);
    addPair(c, b);
  }

  let cav = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = canon[i];
    if (cnt[k] === 0) continue;
    const lx = sum[k * 3] / cnt[k];
    const ly = sum[k * 3 + 1] / cnt[k];
    const lz = sum[k * 3 + 2] / cnt[k];
    const meanEdge = edge[k] / cnt[k];
    const d = lx * nor.getX(i) + ly * nor.getY(i) + lz * nor.getZ(i);
    cav[i] = Math.max(0, d / Math.max(meanEdge, 1e-5));
  }

  // Neighbour blur (on canonical ids) so occlusion fades smoothly up the sulcal walls
  for (let it = 0; it < blur; it++) {
    const acc = new Float32Array(n);
    const num = new Float32Array(n);
    for (let t = 0; t < idx.length; t += 3) {
      const tri = [canon[idx[t]], canon[idx[t + 1]], canon[idx[t + 2]]];
      for (const a of tri) {
        for (const b of tri) {
          acc[a] += cav[b];
          num[a] += 1;
        }
      }
    }
    const next = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const k = canon[i];
      next[i] = num[k] > 0 ? acc[k] / num[k] : cav[i];
    }
    cav = next;
  }
  return cav;
}

/**
 * Generates an anatomically sculpted Cerebellum (two hemispheres + vermis + fine horizontal folia).
 */
/**
 * Object-space centre of the cerebellar folia field. Folia follow the polar angle from a
 * vertical axis through this point, so they run as parallel transverse lines from behind and
 * from the side; the unavoidable convergence points sit on the top (under the occipital lobe)
 * and the underside, where they are hidden.
 */
export const CEREBELLUM_FOLIA_CENTER: [number, number, number] = [0, -0.05 - 1.02, -0.1 - 1.22];

export function createCerebellumGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 208, 172);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const nx = v.x;
    const ny = v.y;
    const nz = v.z;

    // Two hemispheres joined by a distinct segmented midline Vermis + deep posterior cerebellar notch
    const vermis = Math.exp(-(nx * nx) / 0.032);
    const paravermisGroove = Math.exp(-((Math.abs(nx) - 0.21) ** 2) / 0.0045);
    const posterior = Math.max(0, -nz);
    const pinch = 1.0 - vermis * (0.12 + 0.24 * posterior) - paravermisGroove * 0.045;

    let x = nx * 1.12;
    let y = ny * 0.58 * pinch;
    let z = nz * 0.71 * pinch;

    // Hemispheres bulge inferolaterally (biventral lobules & cerebellar tonsils)
    const hemi = Math.exp(-((Math.abs(nx) - 0.54) ** 2) / 0.11);
    const tonsil = Math.exp(-((Math.abs(nx) - 0.28) ** 2) / 0.035 - ((ny + 0.65) ** 2) / 0.14);
    y -= hemi * Math.max(0, -ny) * 0.075 + tonsil * 0.055;

    // Flatter, sloping superior (tentorial) surface
    if (ny > 0) {
      y *= 0.8;
      z += ny * 0.06;
    }

    // Anterior indentation where the cerebellum wraps around the pons & fourth ventricle
    if (nz > 0.2) {
      const notch = Math.exp(-(nx * nx) / 0.16) * (nz - 0.2);
      z -= notch * 0.36;
    }

    // Fine transverse cerebellar folia & lobule fissures
    const warp = 0.25 * noise3D(x * 2.5, y * 2.5, z * 2.5);
    const dxl = x * 0.7;
    const dyl = y + 0.05;
    const dzl = z + 0.1;
    const polar = Math.acos(Math.max(-1, Math.min(1, dyl / (Math.hypot(dxl, dyl, dzl) || 1))));
    const lob = 0.5 + 0.5 * Math.sin(polar * 26 + warp);
    const fissure = Math.pow(1 - lob, 6);
    // Primary Fissure (V-shaped groove on superior surface separating Anterior & Posterior lobes)
    const primaryTarget = 0.14 - Math.abs(nx) * 0.18;
    const primaryFissure =
      Math.exp(-(((nz - primaryTarget) / 0.055) ** 2)) * sat((ny - 0.22) / 0.35);
    // Deep Horizontal Fissure running around the lateral circumference
    const horiz =
      Math.exp(-(((y + 0.02) / 0.034) ** 2)) *
      sat((Math.abs(nx) - 0.24) / 0.35) *
      sat((0.25 - nz) / 0.4);
    // Vermis transverse segmentation (culmen, declive, folium, tuber)
    const vermisSeg = vermis * (0.5 + 0.5 * Math.sin(polar * 34)) * 0.012;
    const disp = (lob - 0.5) * 0.015 - fissure * 0.020 - horiz * 0.052 - primaryFissure * 0.038 + vermisSeg;

    const dir = new THREE.Vector3(x, y, z).normalize();
    x += dir.x * disp;
    y += dir.y * disp;
    z += dir.z * disp;

    // Position nestled beneath the occipital lobes
    pos.setXYZ(i, x, y - 1.02, z - 1.22);

    const shade =
      0.42 +
      0.28 * lob * (1 - fissure * 0.45) -
      horiz * 0.22 -
      primaryFissure * 0.16 -
      paravermisGroove * 0.08;
    colors[i * 3] = shade * 0.88;
    colors[i * 3 + 1] = shade * 0.92;
    colors[i * 3 + 2] = shade * 1.0;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an anatomically detailed Brainstem:
 * Midbrain (paired Cerebral Peduncles + Interpeduncular Fossa + dorsal 4-bump Corpora Quadrigemina)
 * → bulging Pons (Basilar Sulcus + transverse pontine fiber ridges + sharp Pontomedullary groove)
 * → tapering Medulla (anterior median fissure, paired Pyramids, and lateral Olives).
 */
export function createBrainstemGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.32, 0.19, 1.72, 84, 84, false);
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

    const theta = Math.atan2(x, z); // 0 = anterior midline, ±π = posterior midline
    const at = Math.abs(theta);
    const r0 = Math.hypot(x, z) || 1;

    // 1. Midbrain: paired anterior Cerebral Peduncles (Crus Cerebri) + Interpeduncular Fossa
    //    and dorsal 4-bump Tectum (Superior & Inferior Colliculi — Corpora Quadrigemina)
    const topFlare = Math.pow(Math.max(0, t - 0.66) / 0.34, 1.45);
    x *= 1.0 + topFlare * 0.54;
    z *= 1.0 + topFlare * 0.25;

    const midMask = sat((t - 0.72) / 0.14);
    let colliculiShade = 0;
    let peduncleGroove = 0;
    if (midMask > 0) {
      const peduncleBulge = Math.exp(-(((at - 0.52) / 0.26) ** 2)) * 0.055 * midMask;
      const interpedFossa = Math.exp(-((theta / 0.16) ** 2)) * 0.058 * midMask;
      // Dorsal Corpora Quadrigemina (2 Superior Colliculi at t≈0.89, 2 Inferior Colliculi at t≈0.79)
      const backAngle = Math.PI - at;
      const supCol = Math.exp(-(((backAngle - 0.34) / 0.22) ** 2) - (((t - 0.90) / 0.055) ** 2)) * 0.068;
      const infCol = Math.exp(-(((backAngle - 0.30) / 0.20) ** 2) - (((t - 0.80) / 0.048) ** 2)) * 0.054;
      const midDelta = (peduncleBulge - interpedFossa + supCol + infCol) / r0;
      x *= 1 + midDelta;
      z *= 1 + midDelta;
      colliculiShade = (supCol + infCol) * 3.5;
      peduncleGroove = interpedFossa * 3.0;
    }

    // 2. Pons: characteristic anterior belly + shallow Basilar Sulcus down midline + transverse fiber ridges
    const ponsEnv = Math.exp(-Math.pow((t - 0.56) / 0.17, 2));
    const basilarSulcus = Math.exp(-((theta / 0.11) ** 2)) * ponsEnv * 0.032;
    const pontineFibers = ponsEnv * sat((1.4 - at) / 0.9) * Math.sin(t * 105.0) * 0.008;
    // Sharp Pontomedullary Junction Groove (t ≈ 0.40) & Superior Pontine Sulcus (t ≈ 0.73)
    const pmGroove = Math.exp(-(((t - 0.40) / 0.028) ** 2)) * 0.042;
    const spGroove = Math.exp(-(((t - 0.73) / 0.026) ** 2)) * 0.036;

    if (z > -0.05) {
      z += ponsEnv * 0.23 * Math.max(0, (z + 0.05) / 0.35) - basilarSulcus;
    }
    x *= 1.0 + ponsEnv * 0.40;
    const grooveScale = 1 + (pontineFibers - pmGroove - spGroove) / Math.max(r0, 0.18);
    x *= grooveScale;
    z *= grooveScale;

    // 3. Medulla surface anatomy: anterior median fissure, paired Pyramids, lateral Olives, dorsal gracile/cuneate ridges
    const med = sat((0.40 - t) / 0.08);
    let medGroove = 0;
    if (med > 0) {
      const pyramid = Math.exp(-(((at - 0.24) / 0.11) ** 2)) * 0.036;
      const fissure = Math.exp(-((theta / 0.06) ** 2)) * 0.026;
      const olive = Math.exp(-(((at - 0.78) / 0.16) ** 2) - ((t - 0.26) / 0.078) ** 2) * 0.058;
      const preOlivary = Math.exp(-(((at - 0.48) / 0.07) ** 2) - ((t - 0.26) / 0.10) ** 2) * 0.018;
      const k = 1 + ((pyramid - fissure - preOlivary) * med + olive) / r0;
      x *= k;
      z *= k;
      medGroove = (fissure + preOlivary) * 3.5;
    }

    // Subtle organic curve backward as brainstem descends into spinal cord
    const curveZ = -0.34 - (1 - t) * 0.22 + ponsEnv * 0.08;
    const fineNoise = noise3D(x * 5, y * 4, z * 5) * 0.012;

    pos.setXYZ(i, x + fineNoise, y - 1.24, z + curveZ + fineNoise);

    const shade =
      0.46 +
      0.32 * ponsEnv +
      0.14 * t +
      colliculiShade -
      peduncleGroove -
      (pmGroove + spGroove) * 3.4 -
      basilarSulcus * 3.2 -
      medGroove;
    colors[i * 3] = sat(shade * 0.86);
    colors[i * 3 + 1] = sat(shade * 0.91);
    colors[i * 3 + 2] = sat(shade * 0.99);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an anatomically sculpted Corpus Callosum with authentic Rostrum, thick Genu,
 * arched Body (Truncus), slender Isthmus, bulbous Splenium, and transverse commissural fiber ridges.
 */
export function createCorpusCallosumGeometry(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.04, 0.66),  // Rostrum (thin inferior beak)
    new THREE.Vector3(0, 0.18, 0.88),   // Genu (thick anterior knee)
    new THREE.Vector3(0, 0.43, 0.36),   // Anterior Body
    new THREE.Vector3(0, 0.41, -0.24),  // Posterior Body / Isthmus
    new THREE.Vector3(0, 0.20, -0.78),  // Splenium (bulbous posterior tail)
  ]);

  const segs = 64;
  const radSegs = 22;
  const tube = new THREE.TubeGeometry(curve, segs, 0.115, radSegs, false);
  const pos = tube.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const ctr = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    const segIdx = Math.floor(i / (radSegs + 1));
    const u = Math.min(1, segIdx / segs);
    curve.getPointAt(u, ctr);

    // Variable anatomical thickness: thin rostrum → thick genu → arched body → narrow isthmus → bulbous splenium
    const rostrumTaper = u < 0.14 ? 0.42 + (u / 0.14) * 0.68 : 1.0;
    const genuBulge = Math.exp(-(((u - 0.22) / 0.11) ** 2)) * 0.34;
    const isthmusDip = Math.exp(-(((u - 0.72) / 0.10) ** 2)) * 0.22;
    const spleniumBulb = Math.exp(-(((u - 0.92) / 0.10) ** 2)) * 0.48;
    const thickScale = Math.max(0.38, rostrumTaper + genuBulge - isthmusDip + spleniumBulb);

    // Transverse callosal fiber striations (commissural radiation bands)
    const fiberRipple = 1.0 + 0.045 * Math.sin(u * 96.0);
    const dx = (pos.getX(i) - ctr.x) * 3.35 * (0.86 + 0.24 * (genuBulge + spleniumBulb));
    const dy = (pos.getY(i) - ctr.y) * thickScale * fiberRipple;
    const dz = (pos.getZ(i) - ctr.z) * thickScale * fiberRipple;

    // Gentle upward lateral wing flare (forceps minor / major sweep)
    const latWing = (dx * dx) * 0.12;
    pos.setXYZ(i, ctr.x + dx, ctr.y + dy + latWing, ctr.z + dz);

    const shade = 0.72 + 0.18 * (0.5 + 0.5 * Math.sin(u * 96.0)) + 0.10 * spleniumBulb;
    colors[i * 3] = sat(shade);
    colors[i * 3 + 1] = sat(shade * 1.01);
    colors[i * 3 + 2] = sat(shade * 1.04);
  }

  tube.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  tube.computeVertexNormals();
  return tube;
}

/** Helper: attach baked grayscale vertex-color anatomical relief to a BufferGeometry. */
function setReliefColors(geo: THREE.BufferGeometry, shades: Float32Array): void {
  const colors = new Float32Array(shades.length * 3);
  for (let i = 0; i < shades.length; i++) {
    const s = sat(shades[i]);
    colors[i * 3] = s;
    colors[i * 3 + 1] = s;
    colors[i * 3 + 2] = s;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

/**
 * Creates all anatomically sculpted deep subcortical & limbic structures with fine morphological detail:
 * Thalamus (+LGN/MGN/pulvinar/medullary lamina), Hippocampus (+pes hippocampi digitations, dentate gyrus,
 * fornix, hippocampal commissure, mammillary bodies), Amygdala (+BLA/CeA lobules, stria terminalis, BNST),
 * Nucleus Accumbens (+ventral striatum core/shell, striatal bridges, caudate arch), Hypothalamus (+tuber cinereum,
 * infundibular stalk, bi-lobed pituitary), ACC (+folded cingulate gyrus ribbon), and Insula (+central sulcus,
 * 3 short & 2 long radiating insular gyri).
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

  const makeOrgMat = (hex: string, opacity = 0.36, vertexColors = false) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      emissive: new THREE.Color(hex),
      emissiveIntensity: 0.18,
      vertexColors,
      roughness: 0.26,
      metalness: 0.05,
      transparent: true,
      opacity,
      depthWrite: false,
      clearcoat: 0.62,
      clearcoatRoughness: 0.22,
    });

  // 1. Corpus Callosum (sculpted pearlescent white-matter commissural arch)
  const ccMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#cbd5e1'),
    emissive: new THREE.Color('#475569'),
    emissiveIntensity: 0.15,
    vertexColors: true,
    roughness: 0.36,
    metalness: 0.05,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const corpusCallosum = new THREE.Mesh(createCorpusCallosumGeometry(), ccMat);
  corpusCallosum.scale.set(0.82, 0.86, 0.94);
  corpusCallosum.name = 'CorpusCallosum';
  root.add(corpusCallosum);

  // 2. Thalamus (paired ovoid diencephalic nuclei: Anterior Tubercle, Pulvinar, Internal Medullary Lamina Y-groove,
  //    Stria Medullaris ridge, paired Lateral & Medial Geniculate Bodies (LGN/MGN), and Interthalamic Adhesion)
  const thalamus = new THREE.Group();
  for (const side of [-1, 1] as const) {
    const tGeo = new THREE.SphereGeometry(1, 48, 36);
    const tPos = tGeo.attributes.position as THREE.BufferAttribute;
    const shades = new Float32Array(tPos.count);
    const tv = new THREE.Vector3();
    for (let i = 0; i < tPos.count; i++) {
      tv.fromBufferAttribute(tPos, i);
      const lat = tv.x * side; // +1 lateral, -1 medial (facing 3rd ventricle)
      const postFull = 1.0 - tv.z * 0.24; // broad posterior pulvinar overhang
      const antTubercle = Math.exp(-(((tv.z - 0.72) / 0.28) ** 2) - ((lat + 0.15) ** 2) / 0.28) * 0.032;
      const pulvinar = Math.exp(-(((tv.z + 0.70) / 0.34) ** 2) - ((tv.y + 0.05) ** 2) / 0.42) * 0.042;
      // Internal medullary lamina (Y-shaped dorsal groove dividing anterior, medial & lateral nuclear groups)
      const laminaTrunk = Math.exp(-(((lat - 0.08) / 0.11) ** 2)) * sat((tv.y - 0.15) / 0.5) * sat((0.35 - tv.z) / 0.4);
      const laminaBranchA = Math.exp(-(((tv.z - (0.35 + lat * 0.55)) / 0.11) ** 2)) * sat((tv.y - 0.15) / 0.5) * sat((tv.z - 0.2) / 0.2);
      const lamina = Math.min(1, laminaTrunk + laminaBranchA) * 0.018;
      // Stria medullaris ridge along dorsomedial margin
      const striaRidge = Math.exp(-(((lat + 0.55) / 0.16) ** 2) - (((tv.y - 0.52) / 0.22) ** 2)) * 0.018;
      const microRelief = noise3D(tv.x * 4.2, tv.y * 4.2, tv.z * 4.2) * 0.008;

      let x = tv.x * 0.182 * postFull;
      let y = tv.y * 0.168 * postFull;
      let z = tv.z * 0.30;
      if (lat < 0) x *= 0.72; // flat medial third-ventricle wall

      const rShift = antTubercle + pulvinar - lamina + striaRidge + microRelief;
      x += tv.x * rShift;
      y += tv.y * rShift;
      z += tv.z * rShift;
      tPos.setXYZ(i, x, y, z);

      shades[i] = 0.78 + pulvinar * 3.0 + antTubercle * 2.5 + striaRidge * 3.0 - lamina * 14.0;
    }
    setReliefColors(tGeo, shades);
    tGeo.computeVertexNormals();
    const m = new THREE.Mesh(tGeo, makeOrgMat('#7dd3fc', 0.40, true));
    m.position.set(side * 0.25, 0.02, -0.15);
    m.rotation.y = side * -0.14;
    register('thalamus', m);
    thalamus.add(m);

    // Lateral Geniculate Nucleus (LGN — visual relay nodule tucked beneath posterior-lateral pulvinar)
    const lgnGeo = new THREE.SphereGeometry(0.052, 20, 16);
    lgnGeo.scale(1.18, 0.82, 1.25);
    const lgnMesh = new THREE.Mesh(lgnGeo, makeOrgMat('#7dd3fc', 0.46));
    lgnMesh.position.set(side * 0.35, -0.11, -0.36);
    register('thalamus', lgnMesh);
    thalamus.add(lgnMesh);

    // Medial Geniculate Nucleus (MGN — auditory relay nodule medial to LGN)
    const mgnGeo = new THREE.SphereGeometry(0.042, 18, 14);
    mgnGeo.scale(1.05, 0.85, 1.15);
    const mgnMesh = new THREE.Mesh(mgnGeo, makeOrgMat('#7dd3fc', 0.44));
    mgnMesh.position.set(side * 0.24, -0.12, -0.39);
    register('thalamus', mgnMesh);
    thalamus.add(mgnMesh);
  }
  // Interthalamic Adhesion (Massa Intermedia) with smooth flared collars
  const adhesionGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.28, 20, 12);
  const adPos = adhesionGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < adPos.count; i++) {
    const ay = adPos.getY(i);
    const flare = 1.0 + Math.pow(Math.abs(ay) / 0.14, 2) * 0.38;
    adPos.setXYZ(i, adPos.getX(i) * flare, ay, adPos.getZ(i) * flare);
  }
  adhesionGeo.rotateZ(Math.PI / 2);
  adhesionGeo.computeVertexNormals();
  const adhesion = new THREE.Mesh(adhesionGeo, makeOrgMat('#7dd3fc', 0.38));
  adhesion.position.set(0, 0.02, -0.10);
  register('thalamus', adhesion);
  thalamus.add(adhesion);
  root.add(thalamus);

  // 3. Hippocampus + Dentate Gyrus + Fornix + Hippocampal Commissure + Mammillary Bodies
  const hippocampus = new THREE.Group();
  for (const side of [-1, 1] as const) {
    const hipCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.56, -0.50, 0.09),  // Pes hippocampi (anterior paw head)
      new THREE.Vector3(side * 0.60, -0.44, -0.34), // Hippocampal body (CA1-CA3)
      new THREE.Vector3(side * 0.47, -0.15, -0.66), // Tail -> Crus of fornix
      new THREE.Vector3(side * 0.24, 0.23, -0.46),  // Body of fornix
      new THREE.Vector3(side * 0.11, 0.29, 0.04),   // Anterior arch
      new THREE.Vector3(side * 0.10, -0.18, 0.24),  // Column of fornix
      new THREE.Vector3(side * 0.08, -0.42, 0.05),  // Descends into Mammillary Body!
    ]);
    const hSegs = 76;
    const hRad = 24;
    const hipGeo = new THREE.TubeGeometry(hipCurve, hSegs, 0.072, hRad, false);
    const p = hipGeo.attributes.position as THREE.BufferAttribute;
    const shades = new Float32Array(p.count);
    const center = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const segIdx = Math.floor(i / (hRad + 1));
      const ringIdx = i % (hRad + 1);
      const u = segIdx / hSegs;
      const phi = (ringIdx / hRad) * Math.PI * 2;
      hipCurve.getPointAt(Math.min(1, u), center);

      // Pes Hippocampi: 4-5 distinct paw-like anterior digitations at u < 0.20
      const pesEnv = Math.exp(-(((u - 0.09) / 0.09) ** 2));
      const pesDigitations = pesEnv * (0.28 + 0.24 * Math.cos(phi * 4.0 + u * 28.0));
      // CA1-CA3 dorsal rounded ridge + medial serrated Dentate Gyrus (margo denticulatus) along body (u = 0.12..0.48)
      const bodyEnv = sat((u - 0.06) / 0.08) * sat((0.50 - u) / 0.10);
      const dentateBead = bodyEnv * Math.exp(-(((Math.sin(phi) - 0.5) / 0.45) ** 2)) * 0.16 * Math.sin(u * 135.0);
      const hipSulcus = bodyEnv * Math.exp(-(((Math.cos(phi) + 0.4) / 0.28) ** 2)) * 0.14;
      // Fimbria / Fornix smooth taper (u > 0.46)
      const baseRadius = u < 0.42 ? 1.28 : 0.46 + 0.54 * Math.max(0, 1 - (u - 0.42) / 0.58);
      const scale = Math.max(0.32, baseRadius * (1.0 + pesDigitations + dentateBead - hipSulcus));

      p.setXYZ(
        i,
        center.x + (p.getX(i) - center.x) * scale,
        center.y + (p.getY(i) - center.y) * scale,
        center.z + (p.getZ(i) - center.z) * scale
      );
      shades[i] = 0.78 + pesDigitations * 0.65 + dentateBead * 1.1 - hipSulcus * 1.8;
    }
    setReliefColors(hipGeo, shades);
    hipGeo.computeVertexNormals();
    const m = new THREE.Mesh(hipGeo, makeOrgMat('#34d399', 0.46, true));
    register('hippocampus', m);
    hippocampus.add(m);

    // Paired Mammillary Body (spherical terminal relay nucleus of Papez memory circuit)
    const mamGeo = new THREE.SphereGeometry(0.056, 20, 16);
    const mamMesh = new THREE.Mesh(mamGeo, makeOrgMat('#34d399', 0.52));
    mamMesh.position.set(side * 0.078, -0.43, 0.04);
    register('hippocampus', mamMesh);
    hippocampus.add(mamMesh);
  }
  // Hippocampal Commissure (Psalterium — triangular commissural bridge joining left & right crura of fornix)
  const commGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.36, 16);
  commGeo.rotateZ(Math.PI / 2);
  commGeo.scale(1.0, 0.45, 2.2);
  const commMesh = new THREE.Mesh(commGeo, makeOrgMat('#34d399', 0.36));
  commMesh.position.set(0, 0.24, -0.34);
  register('hippocampus', commMesh);
  hippocampus.add(commMesh);
  root.add(hippocampus);

  // 4. Amygdala (multi-nuclear almond complex: Basolateral Complex BLA + Centromedial CeA + Cortical nucleus
  //    + sweeping Stria Terminalis + Bed Nucleus of Stria Terminalis BNST)
  const amygdala = new THREE.Group();
  for (const side of [-1, 1] as const) {
    const amygGeo = new THREE.SphereGeometry(0.14, 40, 32);
    const aPos = amygGeo.attributes.position as THREE.BufferAttribute;
    const shades = new Float32Array(aPos.count);
    for (let i = 0; i < aPos.count; i++) {
      const ax = aPos.getX(i) / 0.14;
      const ay = aPos.getY(i) / 0.14;
      const az = aPos.getZ(i) / 0.14;
      const lat = ax * side;
      // Almond anterior taper + 3 distinct sub-nuclear lobules (BLA ventrolateral, CeA dorsomedial, Cortical medial)
      const taper = 1.0 - Math.max(0, az) * 0.26;
      const blaLobe = Math.exp(-(((lat - 0.55) / 0.52) ** 2) - (((ay + 0.28) / 0.52) ** 2)) * 0.16;
      const ceaLobe = Math.exp(-(((lat + 0.38) / 0.46) ** 2) - (((ay - 0.52) / 0.46) ** 2)) * 0.14;
      const cleft = Math.exp(-(((lat + ay * 0.7) / 0.22) ** 2)) * 0.085;
      const k = 1.0 + blaLobe + ceaLobe - cleft;
      aPos.setXYZ(i, ax * 0.14 * 0.90 * taper * k, ay * 0.14 * 0.86 * taper * k, az * 0.14 * 1.24 * k);
      shades[i] = 0.80 + (blaLobe + ceaLobe) * 1.2 - cleft * 2.8;
    }
    setReliefColors(amygGeo, shades);
    amygGeo.computeVertexNormals();
    const m = new THREE.Mesh(amygGeo, makeOrgMat('#f97316', 0.48, true));
    m.position.set(side * 0.54, -0.48, 0.22);
    register('amygdala', m);
    amygdala.add(m);

    // Stria Terminalis (C-shaped efferent arch sweeping over thalamus to BNST)
    const striaCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.54, -0.45, 0.18),
      new THREE.Vector3(side * 0.53, -0.18, -0.48),
      new THREE.Vector3(side * 0.30, 0.18, -0.24),
      new THREE.Vector3(side * 0.13, -0.08, 0.22),
    ]);
    const striaGeo = new THREE.TubeGeometry(striaCurve, 40, 0.022, 10, false);
    const striaMesh = new THREE.Mesh(striaGeo, makeOrgMat('#f97316', 0.34));
    register('amygdala', striaMesh);
    amygdala.add(striaMesh);

    // Bed Nucleus of the Stria Terminalis (BNST — anterior extended amygdala terminal knob)
    const bnstGeo = new THREE.SphereGeometry(0.044, 16, 14);
    bnstGeo.scale(0.95, 1.15, 1.2);
    const bnstMesh = new THREE.Mesh(bnstGeo, makeOrgMat('#f97316', 0.42));
    bnstMesh.position.set(side * 0.13, -0.09, 0.24);
    register('amygdala', bnstMesh);
    amygdala.add(bnstMesh);
  }
  root.add(amygdala);

  // 5. Nucleus Accumbens (Ventral Striatum Core & Shell + ribbed Striatal Cell Bridges + Caudate Nucleus arch)
  const nac = new THREE.Group();
  for (const side of [-1, 1] as const) {
    // Ventral Striatum / Nucleus Accumbens sculpted shell + core head
    const nacCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.13, -0.26, 0.52),
      new THREE.Vector3(side * 0.26, -0.18, 0.74),
      new THREE.Vector3(side * 0.36, -0.02, 0.78),
    ]);
    const nSegs = 32;
    const nRad = 18;
    const nacGeo = new THREE.TubeGeometry(nacCurve, nSegs, 0.096, nRad, false);
    const nPos = nacGeo.attributes.position as THREE.BufferAttribute;
    const nShades = new Float32Array(nPos.count);
    const ctr = new THREE.Vector3();
    for (let i = 0; i < nPos.count; i++) {
      const seg = Math.floor(i / (nRad + 1));
      const u = seg / nSegs;
      nacCurve.getPointAt(Math.min(1, u), ctr);
      // Ribbed striatal bridges (pontes grisei caudatolenticulares) & ventral shell contour
      const shellBulb = 0.85 + 0.32 * Math.sin(u * Math.PI);
      const striaRibs = 1.0 + 0.065 * Math.sin(u * 38.0);
      const s = shellBulb * striaRibs;
      nPos.setXYZ(
        i,
        ctr.x + (nPos.getX(i) - ctr.x) * s,
        ctr.y + (nPos.getY(i) - ctr.y) * s * 0.92,
        ctr.z + (nPos.getZ(i) - ctr.z) * s * 1.12
      );
      nShades[i] = 0.82 + 0.14 * Math.sin(u * 38.0);
    }
    setReliefColors(nacGeo, nShades);
    nacGeo.computeVertexNormals();
    const m = new THREE.Mesh(nacGeo, makeOrgMat('#facc15', 0.48, true));
    register('nac', m);
    nac.add(m);

    // Sweeping Caudate Nucleus (Head → Body → slender Tail arching over thalamus toward amygdala)
    const caudCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.32, 0.04, 0.76),   // Caudate Head (fuses seamlessly with NAc)
      new THREE.Vector3(side * 0.34, 0.34, 0.44),   // Anterior Body
      new THREE.Vector3(side * 0.38, 0.34, -0.18),  // Posterior Body
      new THREE.Vector3(side * 0.56, 0.02, -0.58),  // Tail curving down
      new THREE.Vector3(side * 0.58, -0.36, -0.20), // Temporal tail
      new THREE.Vector3(side * 0.56, -0.44, 0.14),  // Terminates near Amygdala
    ]);
    const cSegs = 56;
    const cRad = 14;
    const caudGeo = new THREE.TubeGeometry(caudCurve, cSegs, 0.088, cRad, false);
    const cPos = caudGeo.attributes.position as THREE.BufferAttribute;
    const cShades = new Float32Array(cPos.count);
    for (let i = 0; i < cPos.count; i++) {
      const seg = Math.floor(i / (cRad + 1));
      const u = seg / cSegs;
      caudCurve.getPointAt(Math.min(1, u), ctr);
      // Broad pear-shaped caudate head tapering smoothly to a fine curved tail
      const taper = u < 0.24 ? 1.25 - u * 1.6 : Math.max(0.22, 0.86 * Math.pow(1 - (u - 0.24) / 0.76, 1.35));
      const rib = 1.0 + 0.035 * Math.sin(u * 55.0);
      cPos.setXYZ(
        i,
        ctr.x + (cPos.getX(i) - ctr.x) * taper * rib,
        ctr.y + (cPos.getY(i) - ctr.y) * taper * rib,
        ctr.z + (cPos.getZ(i) - ctr.z) * taper * rib
      );
      cShades[i] = 0.76 + 0.16 * (1 - u) + 0.06 * Math.sin(u * 55.0);
    }
    setReliefColors(caudGeo, cShades);
    caudGeo.computeVertexNormals();
    const caudMesh = new THREE.Mesh(caudGeo, makeOrgMat('#facc15', 0.32, true));
    register('nac', caudMesh);
    nac.add(caudMesh);
  }
  root.add(nac);

  // 6. Hypothalamus (sculpted diencephalic funnel + Tuber Cinereum + Infundibular Stalk
  //    + Bi-lobed Pituitary Gland: Anterior Adenohypophysis & Posterior Neurohypophysis)
  const hypothalamus = new THREE.Group();
  const hypoGeo = new THREE.SphereGeometry(0.145, 36, 28);
  const hPos = hypoGeo.attributes.position as THREE.BufferAttribute;
  const hShades = new Float32Array(hPos.count);
  for (let i = 0; i < hPos.count; i++) {
    const hx = hPos.getX(i) / 0.145;
    const hy = hPos.getY(i) / 0.145;
    const hz = hPos.getZ(i) / 0.145;
    // Funnel-shaped ventral taper (Tuber Cinereum) + paired lateral hypothalamic walls + midline 3rd-ventricle crease
    const funnel = hy < 0 ? 1.0 + hy * 0.28 : 1.0 + hy * 0.14;
    const midCrease = Math.exp(-((hx / 0.22) ** 2)) * sat((hy + 0.2) / 0.6) * 0.12;
    const tuberBulge = Math.exp(-(((hy + 0.78) / 0.35) ** 2)) * 0.16;
    hPos.setXYZ(
      i,
      hx * 0.145 * 1.16 * funnel * (1 - midCrease),
      hy * 0.145 * 0.84 - tuberBulge * 0.035,
      hz * 0.145 * 1.12 * funnel
    );
    hShades[i] = 0.82 - midCrease * 2.2 + tuberBulge * 0.6;
  }
  setReliefColors(hypoGeo, hShades);
  hypoGeo.computeVertexNormals();
  const hypoMesh = new THREE.Mesh(hypoGeo, makeOrgMat('#f43f5e', 0.46, true));
  hypoMesh.position.set(0, -0.41, 0.18);
  register('hypothalamus', hypoMesh);
  hypothalamus.add(hypoMesh);

  // Infundibular Pituitary Stalk (smooth flared funnel stalk)
  const stalkGeo = new THREE.CylinderGeometry(0.044, 0.022, 0.22, 18, 8);
  const stalkMesh = new THREE.Mesh(stalkGeo, makeOrgMat('#f43f5e', 0.42));
  stalkMesh.position.set(0, -0.56, 0.23);
  stalkMesh.rotation.x = 0.28;
  register('hypothalamus', stalkMesh);
  hypothalamus.add(stalkMesh);

  // Bi-lobed Pituitary Gland: Anterior Adenohypophysis (larger anterior lobe) + Posterior Neurohypophysis
  const pitAntGeo = new THREE.SphereGeometry(0.064, 24, 18);
  pitAntGeo.scale(1.24, 0.84, 0.88);
  const pitAntMesh = new THREE.Mesh(pitAntGeo, makeOrgMat('#f43f5e', 0.48));
  pitAntMesh.position.set(0, -0.67, 0.295);
  register('hypothalamus', pitAntMesh);
  hypothalamus.add(pitAntMesh);

  const pitPostGeo = new THREE.SphereGeometry(0.048, 20, 16);
  pitPostGeo.scale(1.02, 0.82, 0.82);
  const pitPostMesh = new THREE.Mesh(pitPostGeo, makeOrgMat('#fb7185', 0.44));
  pitPostMesh.position.set(0, -0.665, 0.235);
  register('hypothalamus', pitPostMesh);
  hypothalamus.add(pitPostMesh);
  root.add(hypothalamus);

  // 7. Anterior Cingulate Cortex (anatomically folded medial cingulate gyrus ribbon hugging corpus callosum
  //    with pericallosal underside groove, cingulate sulcus rim, and transverse gyral undulations)
  const acc = new THREE.Group();
  for (const side of [-1, 1] as const) {
    const accCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.14, -0.07, 0.90),  // Subgenual ACC (BA 25)
      new THREE.Vector3(side * 0.14, 0.32, 1.05),   // Pregenual ACC (BA 24/32)
      new THREE.Vector3(side * 0.14, 0.62, 0.56),   // Anterior dorsal ACC
      new THREE.Vector3(side * 0.14, 0.65, -0.06),  // Mid-cingulate continuation
    ]);
    const aSegs = 64;
    const aRad = 20;
    const accGeo = new THREE.TubeGeometry(accCurve, aSegs, 0.082, aRad, false);
    const pos = accGeo.attributes.position as THREE.BufferAttribute;
    const shades = new Float32Array(pos.count);
    const ctr = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const seg = Math.floor(i / (aRad + 1));
      const ring = i % (aRad + 1);
      const u = seg / aSegs;
      const phi = (ring / aRad) * Math.PI * 2;
      accCurve.getPointAt(Math.min(1, u), ctr);

      // Transverse cortical gyral undulations along the cingulate gyrus + smooth end taper
      const endTaper = smoothstep(0.0, 0.10, u) * smoothstep(1.0, 0.88, u);
      const gyralWave = 0.095 * Math.sin(u * 42.0 + side * 0.7) * Math.cos(phi * 1.0);
      const sulcalIndent = 0.08 * Math.pow(0.5 + 0.5 * Math.sin(u * 42.0 + Math.PI), 4);
      const scaleX = 0.56 * (0.75 + 0.25 * endTaper) * (1.0 + gyralWave - sulcalIndent);
      const scaleYZ = (1.24 + 0.14 * Math.sin(u * Math.PI)) * (1.0 + gyralWave * 0.7 - sulcalIndent * 0.8);
      pos.setXYZ(
        i,
        ctr.x + (pos.getX(i) - ctr.x) * scaleX,
        ctr.y + (pos.getY(i) - ctr.y) * scaleYZ,
        ctr.z + (pos.getZ(i) - ctr.z) * scaleYZ * 0.94
      );
      shades[i] = 0.82 + gyralWave * 1.4 - sulcalIndent * 2.4;
    }
    setReliefColors(accGeo, shades);
    accGeo.computeVertexNormals();
    const m = new THREE.Mesh(accGeo, makeOrgMat('#fb7185', 0.36, true));
    register('acc', m);
    acc.add(m);
  }
  root.add(acc);

  // 8. Insula (sculpted triangular Pyramid of the Insula radiating from Limen Insulae:
  //    deep oblique Central Sulcus of the Insula + 3 Short Insular Gyri + 2 Long Insular Gyri + Circular Sulcus rim)
  const insula = new THREE.Group();
  for (const side of [-1, 1] as const) {
    const insGeo = new THREE.SphereGeometry(1, 56, 44);
    const iPos = insGeo.attributes.position as THREE.BufferAttribute;
    const shades = new Float32Array(iPos.count);
    const iv = new THREE.Vector3();
    for (let i = 0; i < iPos.count; i++) {
      iv.fromBufferAttribute(iPos, i);
      const isLateralFace = iv.x * side > 0;
      // Triangular fan shape: narrow apex at anteroinferior Limen Insulae (y < 0, z > 0), wide superior base
      const fanWidth = 0.72 + (iv.y + 1.0) * 0.34;
      let x = iv.x * 0.092;
      const y = iv.y * 0.255;
      const z = iv.z * 0.355 * fanWidth;

      // Polar fan angle radiating from the Limen Insulae apex (y = -0.25, z = +0.16)
      const dyA = y + 0.26;
      const dzA = z - 0.16;
      const radialDist = Math.hypot(dyA, dzA);
      const angle = Math.atan2(dyA, -dzA); // sweeps from anterior-up (short gyri) to posterior-back (long gyri)

      // Deep Central Sulcus of the Insula dividing anterior (3 short gyri) vs posterior (2 long gyri)
      const centralInsSulcus = Math.exp(-(((angle - 0.88) / 0.11) ** 2)) * sat(radialDist / 0.14);
      // 3 Short Insular Gyri (anterior, angle < 0.88) & 2 Long Insular Gyri (posterior, angle > 0.88)
      const isShortZone = angle < 0.88;
      const gyrusWave = isShortZone
        ? Math.sin(((angle - 0.18) / 0.70) * Math.PI * 6.0)
        : Math.sin(((angle - 0.88) / 0.68) * Math.PI * 4.0);
      const ridgeProfile = sat(radialDist / 0.10) * sat((0.46 - radialDist) / 0.12);
      // Circular Sulcus depression framing the outer perimeter of the island
      const circularRim = Math.exp(-(((radialDist - 0.39) / 0.045) ** 2));

      const faceMask = isLateralFace ? 1.0 : 0.25;
      const foldDisp =
        (gyrusWave * 0.024 * ridgeProfile - centralInsSulcus * 0.036 - circularRim * 0.014) * faceMask;
      x += side * foldDisp;
      iPos.setXYZ(i, x, y, z);

      shades[i] =
        0.78 +
        (gyrusWave * 0.18 * ridgeProfile - centralInsSulcus * 0.34 - circularRim * 0.14) * faceMask;
    }
    setReliefColors(insGeo, shades);
    insGeo.computeVertexNormals();
    const m = new THREE.Mesh(insGeo, makeOrgMat('#38bdf8', 0.34, true));
    m.position.set(side * 0.94, -0.04, 0.24);
    m.rotation.z = side * 0.14;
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

/* =========================================================
   Eyes & Optic Apparatus
   ========================================================= */

/** Eyeball radius & centres in brain units (1 unit ≈ 4 cm: a 2.4 cm globe, 6.3 cm apart). */
export const EYE_RADIUS = 0.29;
// Tucked beneath the orbital surface of the frontal lobes, cornea near the frontal-pole plane
export const EYE_CENTER: [number, number, number] = [0.68, -0.8, 1.86];
const CHIASM: [number, number, number] = [0, -0.6, 0.5];
const LGN: [number, number, number] = [0.28, 0.02, -0.14];

export interface VisualApparatus {
  root: THREE.Group;
  /** Sclera meshes (pickable, userData.regionId = 'eye'). */
  eyeMeshes: THREE.Mesh[];
  materials: {
    sclera: THREE.MeshPhysicalMaterial;
    iris: THREE.MeshPhysicalMaterial;
    cornea: THREE.MeshPhysicalMaterial;
    nerve: THREE.MeshPhysicalMaterial;
  };
}

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Sclera texture in sphere UV space (top row = front pole): white globe, limbus, fine vessels. */
function createScleraTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#f6f1ec');
  g.addColorStop(0.45, '#f1e6de');
  g.addColorStop(1, '#e2c3b8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Limbal shadow ring just outside the iris
  const limbus = ctx.createLinearGradient(0, h * 0.14, 0, h * 0.24);
  limbus.addColorStop(0, 'rgba(120,120,135,0.35)');
  limbus.addColorStop(1, 'rgba(120,120,135,0)');
  ctx.fillStyle = limbus;
  ctx.fillRect(0, h * 0.14, w, h * 0.1);
  // Conjunctival vessels: wandering red threads converging toward the limbus
  const rand = seeded(7331);
  for (let i = 0; i < 26; i++) {
    let x = rand() * w;
    let y = h * (0.42 + rand() * 0.3);
    ctx.beginPath();
    ctx.moveTo(x, y);
    const steps = 14 + Math.floor(rand() * 10);
    for (let k = 0; k < steps && y > h * 0.2; k++) {
      x += (rand() - 0.5) * 14;
      y -= 4 + rand() * 6;
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(${150 + rand() * 40},${30 + rand() * 30},${35 + rand() * 25},${0.22 + rand() * 0.25})`;
    ctx.lineWidth = 0.6 + rand() * 1.3;
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** Iris texture in polar-unwrapped form (x = angle, y = radius from pupil centre). */
function createIrisTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const rand = seeded(4242);
  // Radial fibre strength per angular column (smoothed random walk → stromal streaks)
  const fibre = new Float32Array(w);
  let acc = 0;
  for (let x = 0; x < w; x++) {
    acc = acc * 0.6 + (rand() - 0.5);
    fibre[x] = acc;
  }
  const inner = [176, 118, 58]; // amber collarette
  const outer = [92, 62, 38]; // brown stroma
  for (let y = 0; y < h; y++) {
    const t = y / (h - 1); // 0 = pupil centre, 1 = limbus
    for (let x = 0; x < w; x++) {
      let r: number, gr: number, b: number;
      if (t < 0.34) {
        r = gr = b = 8; // pupil
      } else {
        const k = Math.min(1, (t - 0.34) / 0.6);
        r = inner[0] + (outer[0] - inner[0]) * k;
        gr = inner[1] + (outer[1] - inner[1]) * k;
        b = inner[2] + (outer[2] - inner[2]) * k;
        const streak = 1 + fibre[x] * 0.28 + Math.sin(x * 0.9 + t * 6) * 0.05;
        const collarette = 1 + 0.25 * Math.exp(-(((t - 0.52) / 0.05) ** 2));
        const pupilRuff = t < 0.38 ? 0.45 : 1;
        const limbal = t > 0.86 ? 1 - (t - 0.86) * 4.5 : 1;
        const m = streak * collarette * pupilRuff * Math.max(0.25, limbal);
        r *= m;
        gr *= m;
        b *= m;
      }
      const i = (y * w + x) * 4;
      img.data[i] = Math.min(255, r);
      img.data[i + 1] = Math.min(255, gr);
      img.data[i + 2] = Math.min(255, b);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** Sphere (or cap) whose pole faces +Z, so UV row 0 of a texture sits at the front pole. */
function frontPoleSphere(r: number, wSeg: number, hSeg: number, thetaLength = Math.PI): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(r, wSeg, hSeg, 0, Math.PI * 2, 0, thetaLength);
  geo.rotateX(Math.PI / 2);
  return geo;
}

/**
 * Both eyeballs (sclera, iris + pupil, corneal dome) and the optic apparatus:
 * optic nerves → optic chiasm (partial decussation) → optic tracts → lateral geniculate nucleus.
 */
export function createVisualApparatus(): VisualApparatus {
  const root = new THREE.Group();
  root.name = 'VisualApparatus';

  const sclera = new THREE.MeshPhysicalMaterial({
    map: createScleraTexture(),
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    emissive: new THREE.Color('#000000'),
    emissiveIntensity: 0,
    transparent: true,
  });
  const iris = new THREE.MeshPhysicalMaterial({
    map: createIrisTexture(),
    roughness: 0.55,
    transparent: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const cornea = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    roughness: 0.02,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  const nerve = new THREE.MeshPhysicalMaterial({
    color: '#eadfcf',
    roughness: 0.48,
    clearcoat: 0.35,
    sheen: 0.3,
    sheenColor: new THREE.Color('#fff4e8'),
    emissiveIntensity: 0,
    transparent: true,
  });

  const R = EYE_RADIUS;
  const scleraGeo = frontPoleSphere(R, 64, 48);
  const irisGeo = frontPoleSphere(R * 1.004, 64, 16, 0.5);
  // Corneal dome: smaller sphere cap whose rim meets the globe at the limbus and bulges forward
  const corneaGeo = frontPoleSphere(R * 0.66, 48, 12, 0.92);
  corneaGeo.translate(0, 0, R * 0.478);

  const eyeMeshes: THREE.Mesh[] = [];
  for (const side of [-1, 1] as const) {
    const eye = new THREE.Group();
    eye.position.set(EYE_CENTER[0] * side, EYE_CENTER[1], EYE_CENTER[2]);
    // Slight outward divergence of the resting gaze
    eye.rotation.y = side * 0.06;

    const s = new THREE.Mesh(scleraGeo, sclera);
    s.userData.regionId = 'eye';
    s.renderOrder = 1;
    const ir = new THREE.Mesh(irisGeo, iris);
    ir.renderOrder = 2;
    const co = new THREE.Mesh(corneaGeo, cornea);
    co.renderOrder = 5;
    eye.add(s, ir, co);
    root.add(eye);
    eyeMeshes.push(s);

    // Optic nerve: back of the globe → chiasm
    const eyeC = new THREE.Vector3(EYE_CENTER[0] * side, EYE_CENTER[1], EYE_CENTER[2]);
    const toChiasm = new THREE.Vector3(...CHIASM).sub(eyeC).normalize();
    const nerveStart = eyeC.clone().addScaledVector(toChiasm, R * 0.92);
    const nerveCurve = new THREE.CatmullRomCurve3([
      nerveStart,
      new THREE.Vector3(side * 0.38, -0.71, 1.2),
      new THREE.Vector3(side * 0.14, -0.62, 0.66),
      new THREE.Vector3(side * 0.03, -0.6, 0.5),
    ]);
    const nerveMesh = new THREE.Mesh(new THREE.TubeGeometry(nerveCurve, 40, 0.042, 12, false), nerve);
    nerveMesh.renderOrder = 1;
    root.add(nerveMesh);

    // Optic tract: chiasm → wraps posterolaterally around the cerebral peduncle → LGN
    const tractCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.03, -0.6, 0.48),
      new THREE.Vector3(side * 0.2, -0.56, 0.26),
      new THREE.Vector3(side * 0.33, -0.38, 0.04),
      new THREE.Vector3(LGN[0] * side, LGN[1], LGN[2]),
    ]);
    const tractMesh = new THREE.Mesh(new THREE.TubeGeometry(tractCurve, 40, 0.034, 10, false), nerve);
    tractMesh.renderOrder = 1;
    root.add(tractMesh);
  }

  // Optic chiasm: flattened X-shaped crossing plate
  const chiasmGeo = new THREE.SphereGeometry(1, 24, 12);
  chiasmGeo.scale(0.12, 0.035, 0.075);
  const chiasm = new THREE.Mesh(chiasmGeo, nerve);
  chiasm.position.set(...CHIASM);
  chiasm.renderOrder = 1;
  root.add(chiasm);

  return { root, eyeMeshes, materials: { sclera, iris, cornea, nerve } };
}

/**
 * Vertebral arteries → basilar artery along the anterior pons → posterior cerebral arteries.
 * The path is sampled from the actual anterior surface of the brainstem mesh so the vessels
 * lie on it. Shown in the realistic tissue view.
 */
export function createBrainstemArteries(stem: THREE.BufferGeometry): { root: THREE.Group; material: THREE.MeshPhysicalMaterial } {
  const pos = stem.attributes.position as THREE.BufferAttribute;
  // Front-most z of the midline strip, per height
  const frontZ = (y: number, xc = 0): number => {
    let best = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getY(i) - y) < 0.03 && Math.abs(pos.getX(i) - xc) < 0.035) best = Math.max(best, pos.getZ(i));
    }
    return Number.isFinite(best) ? best : -0.2;
  };

  const material = new THREE.MeshPhysicalMaterial({
    color: '#9c2530',
    roughness: 0.35,
    clearcoat: 0.8,
    clearcoatRoughness: 0.2,
    transparent: true,
    opacity: 0,
  });
  const root = new THREE.Group();
  root.name = 'BrainstemArteries';
  const tube = (pts: THREE.Vector3[], r: number) => {
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, r, 10, false), material);
    m.renderOrder = 2;
    root.add(m);
  };

  // Basilar artery: pontomedullary junction → top of the pons
  const basilar: THREE.Vector3[] = [];
  for (let y = -1.44; y <= -0.84; y += 0.06) basilar.push(new THREE.Vector3(0, y, frontZ(y) + 0.03));
  tube(basilar, 0.035);
  const top = basilar[basilar.length - 1];
  const bottom = basilar[0];

  for (const side of [-1, 1]) {
    // Vertebral arteries converge from the lateral medulla
    const vert: THREE.Vector3[] = [];
    for (let k = 0; k <= 5; k++) {
      const s = k / 5;
      const y = -1.98 + s * (bottom.y + 0.02 + 1.98);
      const x = side * (0.15 * (1 - s) + 0.012);
      vert.push(new THREE.Vector3(x, y, frontZ(y, x) + 0.025));
    }
    tube(vert, 0.028);
    // Posterior cerebral arteries wrap posterolaterally around the midbrain
    tube(
      [
        top.clone(),
        new THREE.Vector3(side * 0.16, top.y + 0.05, top.z - 0.02),
        new THREE.Vector3(side * 0.34, top.y + 0.08, top.z - 0.16),
        new THREE.Vector3(side * 0.42, top.y + 0.1, top.z - 0.42),
      ],
      0.024
    );
  }
  return { root, material };
}

export interface CorticalVasculature {
  leftGroup: THREE.Group;
  rightGroup: THREE.Group;
  baseGroup: THREE.Group;
  arteryMat: THREE.MeshPhysicalMaterial;
  veinMat: THREE.MeshPhysicalMaterial;
}

/**
 * Generates anatomically draped 3D superficial cortical arteries (Middle Cerebral Artery branches
 * fanning from the Sylvian fissure), cortical bridging veins (Veins of Trolard & Labbé),
 * and the ventral Circle of Willis arterial polygon.
 * Left & right trees attach directly to leftHemi/rightHemi so they ride smoothly with split-cutaway.
 */
export function createCorticalVasculature(
  leftRefGeo: THREE.BufferGeometry,
  rightRefGeo: THREE.BufferGeometry
): CorticalVasculature {
  const arteryMat = new THREE.MeshPhysicalMaterial({
    color: '#9e1c28',
    emissive: '#380910',
    emissiveIntensity: 0.22,
    roughness: 0.24,
    clearcoat: 0.92,
    clearcoatRoughness: 0.14,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const veinMat = new THREE.MeshPhysicalMaterial({
    color: '#3a1b3d',
    emissive: '#170a24',
    emissiveIntensity: 0.18,
    roughness: 0.26,
    clearcoat: 0.88,
    clearcoatRoughness: 0.16,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });

  const leftGroup = new THREE.Group();
  leftGroup.name = 'LeftCorticalVasculature';
  const rightGroup = new THREE.Group();
  rightGroup.name = 'RightCorticalVasculature';
  const baseGroup = new THREE.Group();
  baseGroup.name = 'CircleOfWillis';

  /** Snap a unit-sphere direction (nx, ny, nz) onto the sculpted hemisphere surface + tiny outward offset. */
  const snapSurface = (
    geo: THREE.BufferGeometry,
    nx: number,
    ny: number,
    nz: number,
    lift = 0.018
  ): THREE.Vector3 => {
    const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
    const tx = nx * inv;
    const ty = ny * inv;
    const tz = nz * inv;
    const sc = geo.userData.sphereCoords as Float32Array;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const nrm = geo.attributes.normal as THREE.BufferAttribute;
    let bestI = 0;
    let bestDot = -2;
    const count = pos.count;
    // Stride-4 coarse scan + local refinement keeps startup < 10ms even on 288x216 hemispheres
    for (let i = 0; i < count; i += 4) {
      const d = sc[i * 3] * tx + sc[i * 3 + 1] * ty + sc[i * 3 + 2] * tz;
      if (d > bestDot) {
        bestDot = d;
        bestI = i;
      }
    }
    const lo = Math.max(0, bestI - 6);
    const hi = Math.min(count - 1, bestI + 6);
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
  };

  /** Builds a smoothly tapering vessel tube draped densely across the actual gyral surface. */
  const addDrapedVessel = (
    geo: THREE.BufferGeometry,
    group: THREE.Group,
    side: -1 | 1,
    waypoints: [number, number, number][], // [lat, ny, nz]
    rStart: number,
    rEnd: number,
    mat: THREE.MeshPhysicalMaterial,
    order: number
  ) => {
    // Dense sphere-space subdivision ensures the vessel follows every gyral crown cleanly
    const densePts: THREE.Vector3[] = [];
    const stepsPerSeg = 6;
    for (let i = 0; i < waypoints.length - 1; i++) {
      const a = waypoints[i];
      const b = waypoints[i + 1];
      const endK = i === waypoints.length - 2 ? stepsPerSeg : stepsPerSeg - 1;
      for (let k = 0; k <= endK; k++) {
        const t = k / stepsPerSeg;
        const lat = a[0] + (b[0] - a[0]) * t;
        const ny = a[1] + (b[1] - a[1]) * t;
        const nz = a[2] + (b[2] - a[2]) * t;
        densePts.push(snapSurface(geo, lat * side, ny, nz, 0.017));
      }
    }
    const curve = new THREE.CatmullRomCurve3(densePts);
    const segs = densePts.length * 2;
    const radSegs = 7;
    const tubeGeo = new THREE.TubeGeometry(curve, segs, rStart, radSegs, false);
    const tp = tubeGeo.attributes.position as THREE.BufferAttribute;
    const ctr = new THREE.Vector3();
    for (let i = 0; i < tp.count; i++) {
      const seg = Math.floor(i / (radSegs + 1));
      const u = Math.min(1, seg / segs);
      curve.getPointAt(u, ctr);
      const scale = (rStart + (rEnd - rStart) * u) / rStart;
      tp.setXYZ(
        i,
        ctr.x + (tp.getX(i) - ctr.x) * scale,
        ctr.y + (tp.getY(i) - ctr.y) * scale,
        ctr.z + (tp.getZ(i) - ctr.z) * scale
      );
    }
    tubeGeo.computeVertexNormals();
    const mesh = new THREE.Mesh(tubeGeo, mat);
    mesh.renderOrder = order;
    group.add(mesh);
  };

  for (const [side, geo, group] of [
    [-1, leftRefGeo, leftGroup],
    [1, rightRefGeo, rightGroup],
  ] as const) {
    // 1. Middle Cerebral Artery (MCA) cortical branches emerging from Sylvian fissure
    const mcaBranches: [number, number, number][][] = [
      // Prefrontal / Orbitofrontal branch
      [
        [0.84, -0.22, 0.34],
        [0.82, -0.05, 0.54],
        [0.68, 0.16, 0.72],
        [0.44, 0.34, 0.84],
      ],
      // Precentral (Rolandic) ascending arterial trunk
      [
        [0.88, -0.14, 0.16],
        [0.86, 0.10, 0.14],
        [0.72, 0.42, 0.06],
        [0.44, 0.72, -0.02],
        [0.18, 0.90, -0.08],
      ],
      // Central / Postcentral parietal branch
      [
        [0.88, -0.10, -0.02],
        [0.84, 0.18, -0.14],
        [0.66, 0.52, -0.26],
        [0.36, 0.76, -0.36],
      ],
      // Angular / Posterior Parieto-Occipital branch
      [
        [0.84, -0.04, -0.24],
        [0.78, 0.16, -0.46],
        [0.58, 0.28, -0.68],
        [0.34, 0.22, -0.84],
      ],
      // Posterior Temporal branch sweeping inferiorly along temporal lobe
      [
        [0.88, -0.16, 0.06],
        [0.86, -0.34, -0.16],
        [0.74, -0.38, -0.46],
        [0.54, -0.28, -0.70],
      ],
    ];
    for (const branch of mcaBranches) {
      addDrapedVessel(geo, group, side, branch, 0.013, 0.005, arteryMat, 18);
    }

    // 2. Superficial Cerebral Veins (Trolard, Labbé, & Superior Bridging Veins draining to sagittal midline)
    const veins: [number, number, number][][] = [
      // Superior Anastomotic Vein of Trolard (Sylvian → superior sagittal midline)
      [
        [0.88, -0.12, 0.04],
        [0.82, 0.22, -0.04],
        [0.60, 0.58, -0.14],
        [0.32, 0.84, -0.20],
        [0.10, 0.95, -0.22],
      ],
      // Inferior Anastomotic Vein of Labbé (Sylvian → transverse sinus postero-inferiorly)
      [
        [0.86, -0.10, -0.12],
        [0.84, -0.28, -0.34],
        [0.68, -0.36, -0.58],
        [0.44, -0.32, -0.76],
      ],
      // Anterior Superior Frontal Bridging Vein
      [
        [0.76, 0.18, 0.44],
        [0.58, 0.50, 0.42],
        [0.30, 0.76, 0.36],
        [0.10, 0.90, 0.28],
      ],
      // Posterior Parieto-Occipital Bridging Vein
      [
        [0.72, 0.24, -0.52],
        [0.52, 0.52, -0.56],
        [0.24, 0.72, -0.56],
        [0.09, 0.80, -0.52],
      ],
    ];
    for (const v of veins) {
      addDrapedVessel(geo, group, side, v, 0.016, 0.006, veinMat, 18.2);
    }
  }

  // 3. Ventral Circle of Willis arterial polygon linking basilar/PCA ↔ ICA ↔ ACA
  const willisTube = (pts: THREE.Vector3[], r: number) => {
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, r, 8, false), arteryMat);
    m.renderOrder = 3;
    baseGroup.add(m);
  };
  for (const side of [-1, 1] as const) {
    // Internal Carotid Artery terminal stub rising laterally to optic chiasm
    willisTube(
      [
        new THREE.Vector3(side * 0.24, -0.84, 0.34),
        new THREE.Vector3(side * 0.22, -0.64, 0.44),
        new THREE.Vector3(side * 0.42, -0.54, 0.40), // M1 stem toward Sylvian fissure
      ],
      0.020
    );
    // Anterior Cerebral Artery (A1) converging medially in front of chiasm
    willisTube(
      [
        new THREE.Vector3(side * 0.22, -0.64, 0.44),
        new THREE.Vector3(side * 0.09, -0.56, 0.62),
        new THREE.Vector3(side * 0.05, -0.34, 0.86),
      ],
      0.015
    );
    // Posterior Communicating Artery (PCom) closing the Circle of Willis back to PCA
    willisTube(
      [
        new THREE.Vector3(side * 0.22, -0.64, 0.44),
        new THREE.Vector3(side * 0.20, -0.72, 0.16),
        new THREE.Vector3(side * 0.16, -0.78, -0.10),
      ],
      0.013
    );
  }
  // Anterior Communicating Artery (ACom) bridging left & right ACA
  willisTube(
    [new THREE.Vector3(-0.09, -0.56, 0.62), new THREE.Vector3(0, -0.55, 0.64), new THREE.Vector3(0.09, -0.56, 0.62)],
    0.012
  );

  return { leftGroup, rightGroup, baseGroup, arteryMat, veinMat };
}

/**
 * Generates paired Olfactory Bulbs & Tracts (CN I) beneath the orbital frontal lobes
 * and Trigeminal (CN V) + Facial/Vestibulocochlear (CN VII-VIII) cranial nerve roots on the brainstem.
 */
export function createCranialLandmarks(): { root: THREE.Group; material: THREE.MeshPhysicalMaterial } {
  const material = new THREE.MeshPhysicalMaterial({
    color: '#ebe0d0',
    roughness: 0.44,
    clearcoat: 0.42,
    sheen: 0.3,
    sheenColor: new THREE.Color('#fff5ea'),
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });

  const root = new THREE.Group();
  root.name = 'CranialLandmarks';

  for (const side of [-1, 1] as const) {
    // Olfactory Tract (CN I) running along the ventral olfactory sulcus
    const tractCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.14, -0.74, 1.56), // Olfactory bulb anchor
      new THREE.Vector3(side * 0.15, -0.72, 1.12),
      new THREE.Vector3(side * 0.18, -0.64, 0.68), // Olfactory trigone
    ]);
    const tract = new THREE.Mesh(new THREE.TubeGeometry(tractCurve, 24, 0.020, 8, false), material);
    tract.renderOrder = 3;
    root.add(tract);

    // Olfactory Bulb (flattened ovoid anterior swelling)
    const bulbGeo = new THREE.SphereGeometry(0.042, 18, 14);
    bulbGeo.scale(0.85, 0.62, 1.65);
    const bulb = new THREE.Mesh(bulbGeo, material);
    bulb.position.set(side * 0.14, -0.74, 1.60);
    bulb.renderOrder = 3;
    root.add(bulb);

    // Trigeminal Nerve (CN V) root emerging gently from mid-lateral pons
    const cn5Curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.33, -1.14, -0.24),
      new THREE.Vector3(side * 0.42, -1.13, -0.15),
      new THREE.Vector3(side * 0.48, -1.11, -0.06),
    ]);
    const cn5 = new THREE.Mesh(new THREE.TubeGeometry(cn5Curve, 12, 0.021, 8, false), material);
    cn5.renderOrder = 3;
    root.add(cn5);

    // Facial & Vestibulocochlear Nerve (CN VII-VIII) roots at cerebellopontine angle
    const cn78Curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.28, -1.36, -0.34),
      new THREE.Vector3(side * 0.38, -1.37, -0.29),
      new THREE.Vector3(side * 0.45, -1.38, -0.24),
    ]);
    const cn78 = new THREE.Mesh(new THREE.TubeGeometry(cn78Curve, 12, 0.015, 8, false), material);
    cn78.renderOrder = 3;
    root.add(cn78);
  }

  return { root, material };
}
