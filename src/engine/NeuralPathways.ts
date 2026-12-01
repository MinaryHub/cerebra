import * as THREE from 'three';
import { BRAIN_REGIONS, REGION_MAP, type PathwayTract, type Vec3Tuple } from '../data/neuroscience';
import { CascadeClock, type CascadeState } from './CascadeClock';
import { Tractography } from './Tractography';

interface ActiveTractVisual {
  curve: THREE.CatmullRomCurve3;
  /** Split-view shift weight at the start / end of the tract (1 = endpoint in right cortex). */
  wFrom: number;
  wTo: number;
  tube: THREE.Mesh;
  tubeMat: THREE.MeshBasicMaterial;
  stageIndex: number;
  pulses: {
    head: THREE.Sprite;
    trail: THREE.Sprite[];
    phaseOffset: number;
  }[];
}

interface RegionBeacon {
  regionId: string;
  sprites: THREE.Sprite[];
  coreMeshes: THREE.Mesh[];
  /** Base x of each beacon position and whether it rides along with the right hemisphere. */
  baseX: number[];
  shifts: boolean[];
  baseColor: THREE.Color;
}

/**
 * Generates a soft radial glow texture on an offscreen canvas (zero external assets needed).
 */
function createGlowTexture(innerRgba: string, midRgba: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, innerRgba);
  grad.addColorStop(0.28, midRgba);
  grad.addColorStop(0.62, 'rgba(255,255,255,0.06)');
  grad.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Shared uniform: how far the right hemisphere is currently pulled out in the split view. */
const splitUniform = { value: 0 };

/**
 * Patch a line/tube material so vertices with an `aShift` weight follow the right hemisphere
 * in the split view (GPU-side, so tracts stretch smoothly across the opening gap).
 */
function patchSplitMaterial(mat: THREE.Material): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSplit = splitUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aShift;\nuniform float uSplit;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.x += uSplit * aShift;');
  };
  mat.customProgramCacheKey = () => `split-${mat.type}`;
}

/** 1 when a tract endpoint sits in right-hemisphere cortex (moves with the split), else 0. */
function rightCortexWeight(p: THREE.Vector3): number {
  for (const r of BRAIN_REGIONS) {
    if (r.category !== 'cortex') continue;
    const xs = r.mirror ? [r.position[0], -r.position[0]] : [r.position[0]];
    for (const x of xs) {
      if (x <= 0.05) continue;
      const d = Math.hypot(p.x - x, p.y - r.position[1], p.z - r.position[2]);
      if (d < Math.max(0.3, r.radius * 0.9)) return 1;
    }
  }
  return 0;
}

const smooth01 = (t: number) => t * t * (3 - 2 * t);

/** Comet-tail length (sprites) and spacing along the tract (curve parameter units). */
const TRAIL = 10;
const TRAIL_STEP = 0.018;
/** Synaptic-arrival burst pool. */
const BURST_POOL = 6;
const BURST_SPARKS = 16;
const BURST_LIFE = 1.0;

interface Burst {
  ring: THREE.Sprite;
  sparks: THREE.Sprite[];
  velocities: THREE.Vector3[];
  origin: THREE.Vector3;
  age: number; // < 0 = idle
}

/** Soft luminous ring for the shockwave (offscreen canvas, no assets). */
function createRingTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.28, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.5, 'rgba(255,255,255,1)');
  g.addColorStop(0.72, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export class NeuralPathwaySystem {
  public readonly root = new THREE.Group();
  public readonly connectomeGroup = new THREE.Group();
  public readonly activeGroup = new THREE.Group();
  public readonly beaconsGroup = new THREE.Group();
  public readonly particleSystem: THREE.Points;

  private readonly glowTexture: THREE.CanvasTexture;
  private readonly sparkTexture: THREE.CanvasTexture;
  private readonly particleGeo: THREE.BufferGeometry;
  private readonly particleMat: THREE.PointsMaterial;
  private readonly particleBasePositions: Float32Array;
  private readonly particleSeeds: Float32Array;
  private readonly particleCount = 420;

  private activeTracts: ActiveTractVisual[] = [];
  private beacons = new Map<string, RegionBeacon>();
  private tractography!: Tractography;
  private ambientPulses: {
    curve: THREE.CatmullRomCurve3;
    sprite: THREE.Sprite;
    speed: number;
    offset: number;
    wFrom: number;
    wTo: number;
  }[] = [];
  private splitOffset = 0;
  private connectomeIntensity = 1;
  private readonly burstGroup = new THREE.Group();
  private readonly bursts: Burst[] = [];
  private lastBurstStage = -1;
  private motionScale = 1;

  private primaryColor = new THREE.Color('#38bdf8');
  private secondaryColor = new THREE.Color('#e8c47a');
  private activeRegionIds = new Set<string>();
  private stageRegions: string[] = [];
  private maxStage = 3;
  private emotionMotionMode: 'flow' | 'rise' | 'surge' | 'drift' | 'harmony' = 'flow';
  private simTime = 0;
  private readonly clock = new CascadeClock();

  constructor() {
    this.root.name = 'NeuralPathwaySystem';
    this.glowTexture = createGlowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.42)');
    this.sparkTexture = createGlowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.68)');

    this.root.add(this.connectomeGroup);
    this.root.add(this.activeGroup);
    this.root.add(this.beaconsGroup);

    this.buildAmbientConnectome();
    this.buildRegionBeacons();
    this.buildBursts();
    this.root.add(this.burstGroup);

    // Neurotransmitter & Synaptic Particle Field
    this.particleGeo = new THREE.BufferGeometry();
    const positions = new Float32Array(this.particleCount * 3);
    const colors = new Float32Array(this.particleCount * 3);
    this.particleBasePositions = new Float32Array(this.particleCount * 3);
    this.particleSeeds = new Float32Array(this.particleCount * 3);

    // Deterministic seeded LCG for harmonious cloud distribution inside brain volume
    let seed = 48271;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < this.particleCount; i++) {
      // Ellipsoidal distribution inside cerebrum
      const u = rand() * Math.PI * 2;
      const cosTheta = rand() * 2 - 1;
      const sinTheta = Math.sqrt(1 - cosTheta * cosTheta);
      const r = Math.cbrt(rand());

      const px = r * sinTheta * Math.cos(u) * 1.48;
      const py = r * cosTheta * 1.15 - 0.05;
      const pz = r * sinTheta * Math.sin(u) * 1.92;

      positions[i * 3] = px;
      positions[i * 3 + 1] = py;
      positions[i * 3 + 2] = pz;

      this.particleBasePositions[i * 3] = px;
      this.particleBasePositions[i * 3 + 1] = py;
      this.particleBasePositions[i * 3 + 2] = pz;

      this.particleSeeds[i * 3] = rand() * Math.PI * 2;
      this.particleSeeds[i * 3 + 1] = 0.5 + rand() * 1.2;
      this.particleSeeds[i * 3 + 2] = rand();

      colors[i * 3] = 0.7;
      colors[i * 3 + 1] = 0.85;
      colors[i * 3 + 2] = 1.0;
    }

    this.particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.particleGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this.particleMat = new THREE.PointsMaterial({
      size: 0.095,
      map: this.sparkTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.particleSystem = new THREE.Points(this.particleGeo, this.particleMat);
    this.root.add(this.particleSystem);
  }

  /**
   * DTI-style tractography: several hundred streamlines along the major white-matter bundles,
   * coloured by fibre direction, with light flowing along them (see Tractography).
   */
  private buildAmbientConnectome(): void {
    this.tractography = new Tractography(splitUniform);
    this.connectomeGroup.add(this.tractography.object);
  }

  /**
   * Creates subtle glowing interactive beacons & clickable hit targets for all 18 anatomical regions.
   */
  private buildRegionBeacons(): void {
    const coreGeo = new THREE.SphereGeometry(0.068, 16, 16);

    for (const region of BRAIN_REGIONS) {
      const positions: Vec3Tuple[] = [region.position];
      if (region.mirror && Math.abs(region.position[0]) > 0.05) {
        positions.push([-region.position[0], region.position[1], region.position[2]]);
      }

      const baseColor = new THREE.Color(region.color);
      const sprites: THREE.Sprite[] = [];
      const coreMeshes: THREE.Mesh[] = [];
      const baseX: number[] = [];
      const shifts: boolean[] = [];

      for (const p of positions) {
        // Volumetric halo sprite
        const sMat = new THREE.SpriteMaterial({
          map: this.glowTexture,
          color: baseColor.clone(),
          transparent: true,
          opacity: 0.22,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(sMat);
        sprite.position.set(...p);
        sprite.scale.setScalar(region.radius * 1.45);
        this.beaconsGroup.add(sprite);
        sprites.push(sprite);

        // Clickable core node
        const mMat = new THREE.MeshBasicMaterial({
          color: baseColor.clone(),
          transparent: true,
          opacity: 0.65,
        });
        const mesh = new THREE.Mesh(coreGeo, mMat);
        mesh.position.set(...p);
        mesh.userData.regionId = region.id;
        this.beaconsGroup.add(mesh);
        coreMeshes.push(mesh);
        baseX.push(p[0]);
        shifts.push(region.category === 'cortex' && p[0] > 0.05);
      }

      this.beacons.set(region.id, {
        regionId: region.id,
        sprites,
        coreMeshes,
        baseX,
        shifts,
        baseColor,
      });
    }
  }

  private buildBursts(): void {
    const ringTex = createRingTexture();
    for (let b = 0; b < BURST_POOL; b++) {
      const ring = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: ringTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      ring.visible = false;
      this.burstGroup.add(ring);
      const sparks: THREE.Sprite[] = [];
      const velocities: THREE.Vector3[] = [];
      for (let k = 0; k < BURST_SPARKS; k++) {
        const sp = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: this.sparkTexture, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })
        );
        sp.visible = false;
        this.burstGroup.add(sp);
        sparks.push(sp);
        velocities.push(new THREE.Vector3());
      }
      this.bursts.push({ ring, sparks, velocities, origin: new THREE.Vector3(), age: -1 });
    }
  }

  /** Synaptic arrival: an expanding shockwave ring and a spray of sparks at a region. */
  private spawnBurst(origin: THREE.Vector3, color: THREE.Color): void {
    const b = this.bursts.reduce((best, cur) => (cur.age < 0 ? cur : best.age < 0 ? best : cur.age > best.age ? cur : best));
    b.age = 0;
    b.origin.copy(origin);
    const hot = color.clone().lerp(new THREE.Color('#ffffff'), 0.35);
    (b.ring.material as THREE.SpriteMaterial).color.copy(hot);
    b.ring.position.copy(origin);
    b.ring.visible = true;
    const sparks = this.motionScale < 1 ? 0 : BURST_SPARKS; // reduced motion: ring only
    b.sparks.forEach((sp, k) => {
      sp.visible = k < sparks;
      (sp.material as THREE.SpriteMaterial).color.copy(hot);
      // Random direction on the sphere, varied speed
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      b.velocities[k].set(r * Math.cos(a), u, r * Math.sin(a)).multiplyScalar(0.35 + Math.random() * 0.45);
      sp.position.copy(origin);
    });
  }

  private updateBursts(dt: number): void {
    for (const b of this.bursts) {
      if (b.age < 0) continue;
      b.age += dt;
      const t = b.age / BURST_LIFE;
      if (t >= 1) {
        b.age = -1;
        b.ring.visible = false;
        b.sparks.forEach((sp) => (sp.visible = false));
        continue;
      }
      const ease = 1 - Math.pow(1 - t, 3);
      b.ring.scale.setScalar(0.12 + 0.95 * ease);
      (b.ring.material as THREE.SpriteMaterial).opacity = 1.0 * (1 - t) * (1 - t);
      // Sparks decelerate (drag) and fade
      const travel = (1 - Math.exp(-b.age * 3.2)) / 3.2;
      b.sparks.forEach((sp, k) => {
        if (!sp.visible) return;
        sp.position.copy(b.origin).addScaledVector(b.velocities[k], travel);
        sp.scale.setScalar(0.09 * (1 - 0.5 * t));
        (sp.material as THREE.SpriteMaterial).opacity = 0.95 * Math.pow(1 - t, 1.5);
      });
    }
  }

  public getClickableMeshes(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    for (const b of this.beacons.values()) {
      out.push(...b.coreMeshes);
    }
    return out;
  }

  public setConnectomeIntensity(intensity: number): void {
    this.connectomeIntensity = intensity;
    this.applyConnectomeOpacity();
  }

  /** Ambient fibres are dimmed while an active circuit is shown, so they don't compete with it. */
  private applyConnectomeOpacity(): void {
    const k = this.connectomeIntensity * (this.activeTracts.length > 0 ? 0.55 : 1);
    // Tractography is the star of the connectome view and a quiet halo elsewhere
    this.tractography.setIntensity(Math.min(1.6, 0.42 * k));
    for (const p of this.ambientPulses) {
      (p.sprite.material as THREE.SpriteMaterial).opacity = Math.min(0.92, 0.58 * k);
    }
  }

  /**
   * Configures active glowing pathway/emotion tracts with staged synaptic pulse streams.
   */
  public setActiveCircuit(config: {
    tracts: PathwayTract[];
    activeRegions: string[];
    stageRegions: string[];
    color: string;
    secondaryColor: string;
    motionMode?: 'flow' | 'rise' | 'surge' | 'drift' | 'harmony';
    stageTimesMs?: number[];
  }): void {
    this.clearActiveCircuit();
    this.clock.configure(config.stageTimesMs, config.stageRegions.length);
    this.lastBurstStage = -1;

    this.primaryColor = new THREE.Color(config.color);
    this.secondaryColor = new THREE.Color(config.secondaryColor);
    this.activeRegionIds = new Set(config.activeRegions);
    this.stageRegions = config.stageRegions;
    this.emotionMotionMode = config.motionMode ?? 'flow';
    this.simTime = 0;

    let maxStage = 0;
    for (const t of config.tracts) {
      if (t.stageIndex > maxStage) maxStage = t.stageIndex;
    }
    this.maxStage = Math.max(1, maxStage);

    // Recolor neurotransmitter particles to match active mood/pathway
    const pColors = this.particleGeo.attributes.color as THREE.BufferAttribute;
    const mixColor = new THREE.Color();
    for (let i = 0; i < this.particleCount; i++) {
      const k = this.particleSeeds[i * 3 + 2];
      mixColor.copy(this.primaryColor).lerp(this.secondaryColor, k);
      pColors.setXYZ(i, mixColor.r, mixColor.g, mixColor.b);
    }
    pColors.needsUpdate = true;

    // Build luminous 3D tracts and pulse comets
    config.tracts.forEach((tract, idx) => {
      const p0 = new THREE.Vector3(...tract.from);
      const p2 = new THREE.Vector3(...tract.to);
      const p1 = tract.control
        ? new THREE.Vector3(...tract.control)
        : p0.clone().add(p2).multiplyScalar(0.5);

      const curve = new THREE.CatmullRomCurve3([p0, p1, p2]);
      const tubularSegments = 48;
      const radialSegments = 10;
      const tubeGeo = new THREE.TubeGeometry(curve, tubularSegments, 0.0155, radialSegments, false);
      const wFrom = rightCortexWeight(p0);
      const wTo = rightCortexWeight(p2);
      // TubeGeometry vertex order: (tubularSegments+1) rings of (radialSegments+1) vertices
      const shift = new Float32Array((tubularSegments + 1) * (radialSegments + 1));
      for (let i = 0; i <= tubularSegments; i++) {
        const w = wFrom + (wTo - wFrom) * smooth01(i / tubularSegments);
        shift.fill(w, i * (radialSegments + 1), (i + 1) * (radialSegments + 1));
      }
      tubeGeo.setAttribute('aShift', new THREE.BufferAttribute(shift, 1));
      const col = this.primaryColor
        .clone()
        .lerp(this.secondaryColor, tract.stageIndex / Math.max(1, this.maxStage));

      const tubeMat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      patchSplitMaterial(tubeMat);
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      this.activeGroup.add(tube);

      // Two staggered glowing action-potential comets per tract
      const pulses: ActiveTractVisual['pulses'] = [];
      const pulseCount = 2;
      for (let p = 0; p < pulseCount; p++) {
        const headMat = new THREE.SpriteMaterial({
          map: this.sparkTexture,
          color: new THREE.Color('#ffffff').lerp(col, 0.35),
          transparent: true,
          opacity: 0.98,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const head = new THREE.Sprite(headMat);
        head.scale.setScalar(0.24);
        this.activeGroup.add(head);

        const trail: THREE.Sprite[] = [];
        // Comet tail: many small, closely spaced glows tapering in size and brightness
        for (let tr = 0; tr < TRAIL; tr++) {
          const trMat = new THREE.SpriteMaterial({
            map: this.glowTexture,
            color: col.clone(),
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          const ts = new THREE.Sprite(trMat);
          ts.scale.setScalar(0.17 * (1 - (0.75 * tr) / TRAIL));
          this.activeGroup.add(ts);
          trail.push(ts);
        }

        pulses.push({
          head,
          trail,
          phaseOffset: (p / pulseCount + (idx % 3) * 0.08) % 1,
        });
      }

      this.activeTracts.push({
        curve,
        wFrom,
        wTo,
        tube,
        tubeMat,
        stageIndex: tract.stageIndex,
        pulses,
      });
    });
    this.applyConnectomeOpacity();
  }

  public setSelectedRegionOnly(regionId: string | null): void {
    this.clearActiveCircuit();
    this.activeRegionIds.clear();
    this.stageRegions = [];
    this.emotionMotionMode = 'flow';
    this.clock.configure(undefined, 0);
    this.applyConnectomeOpacity();

    if (regionId) {
      this.activeRegionIds.add(regionId);
      const reg = REGION_MAP.get(regionId);
      if (reg) {
        this.primaryColor = new THREE.Color(reg.color);
        this.secondaryColor = new THREE.Color('#e8c47a');
        const pColors = this.particleGeo.attributes.color as THREE.BufferAttribute;
        const mixColor = new THREE.Color();
        for (let i = 0; i < this.particleCount; i++) {
          mixColor.copy(this.primaryColor).lerp(this.secondaryColor, this.particleSeeds[i * 3 + 2]);
          pColors.setXYZ(i, mixColor.r, mixColor.g, mixColor.b);
        }
        pColors.needsUpdate = true;
      }
    }
  }

  public clearActiveCircuit(): void {
    for (const t of this.activeTracts) {
      t.tube.geometry.dispose();
      t.tubeMat.dispose();
      this.activeGroup.remove(t.tube);
      for (const p of t.pulses) {
        (p.head.material as THREE.SpriteMaterial).dispose();
        this.activeGroup.remove(p.head);
        for (const tr of p.trail) {
          (tr.material as THREE.SpriteMaterial).dispose();
          this.activeGroup.remove(tr);
        }
      }
    }
    this.activeTracts = [];
  }

  /** Right-hemisphere pull-out distance in the split view (0 when closed). */
  /** Scales neurotransmitter particle displacement (reduced for prefers-reduced-motion). */
  public setMotionScale(k: number): void {
    this.motionScale = k;
  }

  public setSplitOffset(dx: number): void {
    this.splitOffset = dx;
    splitUniform.value = dx;
  }

  public seekStage(index: number): void {
    this.clock.seekStage(index);
  }

  public seekMs(tMs: number): void {
    this.clock.seekMs(tMs);
  }

  /**
   * Advances neural pulse propagation and returns the cascade state (live stage, simulated ms)
   * so the UI timeline synchronizes with the 3D electrical signal wave.
   */
  public update(
    dt: number,
    elapsed: number,
    speedMultiplier: number,
    playing: boolean,
    selectedRegionId: string | null,
    hoveredRegionId: string | null
  ): CascadeState {
    if (playing) {
      this.simTime += dt * speedMultiplier;
      this.clock.advance(dt * speedMultiplier);
    }
    const cascade = this.clock.getState();

    // 1. Ambient connectome: light flowing along the tractography fibres
    this.tractography.update(elapsed * (0.35 + 0.65 * this.motionScale));
    const pt = new THREE.Vector3();
    for (const ap of this.ambientPulses) {
      const u = (elapsed * ap.speed * 0.45 + ap.offset) % 1;
      ap.curve.getPointAt(u, pt);
      pt.x += this.splitOffset * (ap.wFrom + (ap.wTo - ap.wFrom) * smooth01(u));
      ap.sprite.position.copy(pt);
    }

    // 2. Staged pathway / emotion wave: stage lengths follow real conduction latencies
    const currentStage = cascade.stageIndex;

    // Synaptic arrival burst when the cascade reaches a new stage's region
    if (currentStage !== this.lastBurstStage) {
      this.lastBurstStage = currentStage;
      const rid = this.stageRegions[currentStage];
      const beacon = rid ? this.beacons.get(rid) : undefined;
      const reg = rid ? REGION_MAP.get(rid) : undefined;
      if (beacon && reg && this.activeTracts.length > 0) {
        const tint = this.primaryColor.clone().lerp(new THREE.Color(reg.color), 0.5);
        for (let k = 0; k < beacon.coreMeshes.length; k++) {
          const o = beacon.coreMeshes[k].position.clone();
          o.x = beacon.baseX[k] + (beacon.shifts[k] ? this.splitOffset : 0);
          this.spawnBurst(o, tint);
        }
      }
    }
    this.updateBursts(dt);

    for (const tract of this.activeTracts) {
      // Smooth wave prominence when the cascade reaches this tract's stage
      const stageDist = Math.abs(cascade.stagePos - (tract.stageIndex + 0.5));
      const prominence = Math.exp(-stageDist * stageDist * 1.15);

      // Wide contrast between the live stage and the rest of the cascade
      tract.tubeMat.opacity = 0.1 + 0.8 * prominence;

      for (const p of tract.pulses) {
        const u = (this.simTime * 0.58 - tract.stageIndex * 0.22 + p.phaseOffset + 10) % 1;
        tract.curve.getPointAt(u, pt);
        pt.x += this.splitOffset * (tract.wFrom + (tract.wTo - tract.wFrom) * smooth01(u));
        p.head.position.copy(pt);
        const headScale = 0.16 + 0.16 * prominence;
        p.head.scale.setScalar(headScale);
        (p.head.material as THREE.SpriteMaterial).opacity = 0.55 + 0.45 * prominence;

        for (let tr = 0; tr < p.trail.length; tr++) {
          const tuRaw = u - (tr + 1) * TRAIL_STEP;
          const tu = Math.max(0, tuRaw);
          tract.curve.getPointAt(tu, pt);
          pt.x += this.splitOffset * (tract.wFrom + (tract.wTo - tract.wFrom) * smooth01(tu));
          p.trail[tr].position.copy(pt);
          // Tail segments not yet "born" (before the tract start) stay hidden instead of stacking up
          const born = tuRaw < 0 ? 0 : 1;
          (p.trail[tr].material as THREE.SpriteMaterial).opacity =
            0.55 * Math.pow(1 - tr / TRAIL, 1.4) * (0.45 + 0.55 * prominence) * born;
        }
      }
    }

    // 3. Update anatomical region beacons (pulses bright when stage hits that region!)
    const currentStageRegion = this.stageRegions[currentStage] ?? null;
    for (const [id, beacon] of this.beacons.entries()) {
      const isActive = this.activeRegionIds.has(id);
      const isSelected = id === selectedRegionId;
      const isHovered = id === hoveredRegionId;
      const isCurrentStage = id === currentStageRegion && this.activeTracts.length > 0;

      const reg = REGION_MAP.get(id)!;
      const beat = 0.5 + 0.5 * Math.sin(elapsed * (isCurrentStage ? 5.2 : 2.2) + id.length);

      // While a circuit plays, regions outside it recede so the active path reads first
      const circuitShown = this.activeTracts.length > 0;
      let haloOpacity = circuitShown ? 0.035 : 0.08;
      let haloScale = reg.radius * 1.1;
      let coreOpacity = circuitShown ? 0.12 : 0.28;
      let coreScale = 0.72;

      if (isActive) {
        haloOpacity = isCurrentStage ? 0.68 + 0.24 * beat : 0.36 + 0.14 * beat;
        haloScale = reg.radius * (isCurrentStage ? 2.15 + 0.35 * beat : 1.55 + 0.18 * beat);
        coreOpacity = isCurrentStage ? 1.0 : 0.85;
        coreScale = isCurrentStage ? 1.38 + 0.22 * beat : 1.08;
      }
      if (isSelected) {
        haloOpacity = 0.78 + 0.18 * beat;
        haloScale = reg.radius * (2.3 + 0.28 * beat);
        coreOpacity = 1.0;
        coreScale = 1.48;
      } else if (isHovered) {
        haloOpacity = Math.max(haloOpacity, 0.58);
        haloScale = Math.max(haloScale, reg.radius * 1.85);
        coreOpacity = 1.0;
        coreScale = Math.max(coreScale, 1.32);
      }

      const activeTint = isActive && this.activeTracts.length > 0 ? this.primaryColor : beacon.baseColor;

      // Right-cortex beacons travel with the split-open right hemisphere
      for (let k = 0; k < beacon.baseX.length; k++) {
        const x = beacon.baseX[k] + (beacon.shifts[k] ? this.splitOffset : 0);
        beacon.sprites[k].position.x = x;
        beacon.coreMeshes[k].position.x = x;
      }

      for (const s of beacon.sprites) {
        const sm = s.material as THREE.SpriteMaterial;
        sm.opacity = haloOpacity;
        sm.color.copy(activeTint);
        s.scale.setScalar(haloScale);
      }
      for (const m of beacon.coreMeshes) {
        const mm = m.material as THREE.MeshBasicMaterial;
        mm.opacity = coreOpacity;
        if (isSelected || isCurrentStage) mm.color.setRGB(1, 1, 1).lerp(activeTint, 0.45);
        else mm.color.copy(activeTint);
        m.scale.setScalar(coreScale);
      }
    }

    // 4. Animate Neurotransmitter Particle Field according to emotional energy
    const pPos = this.particleGeo.attributes.position as THREE.BufferAttribute;
    const tAnim = this.simTime;
    for (let i = 0; i < this.particleCount; i++) {
      const bx = this.particleBasePositions[i * 3];
      const by = this.particleBasePositions[i * 3 + 1];
      const bz = this.particleBasePositions[i * 3 + 2];
      const phase = this.particleSeeds[i * 3];
      const rate = this.particleSeeds[i * 3 + 1];

      let ox = 0;
      let oy = 0;
      let oz = 0;

      if (this.emotionMotionMode === 'rise') {
        // Joy (喜): Buoyant golden upward effervescence
        const lift = ((tAnim * 0.24 * rate + phase) % 1.4) - 0.7;
        ox = Math.sin(tAnim * 1.1 + phase) * 0.08;
        oy = lift * 0.34;
        oz = Math.cos(tAnim * 1.0 + phase) * 0.08;
      } else if (this.emotionMotionMode === 'surge') {
        // Anger (怒): High-energy crackling radial vibration
        ox = Math.sin(tAnim * 6.5 * rate + phase) * 0.075;
        oy = Math.cos(tAnim * 7.2 * rate + phase * 1.3) * 0.075;
        oz = Math.sin(tAnim * 5.8 * rate + phase * 0.7) * 0.075;
      } else if (this.emotionMotionMode === 'drift') {
        // Sorrow (哀): Slow, contemplative downward marine drift
        const sink = -(((tAnim * 0.14 * rate + phase) % 1.2) - 0.6);
        ox = Math.sin(tAnim * 0.45 + phase) * 0.05;
        oy = sink * 0.28;
        oz = Math.cos(tAnim * 0.4 + phase) * 0.05;
      } else if (this.emotionMotionMode === 'harmony') {
        // Pleasure (樂): Smooth orbital alpha-wave breathing
        const breathe = 1.0 + 0.06 * Math.sin(tAnim * 1.1 + phase);
        ox = bx * (breathe - 1.0) + Math.sin(tAnim * 0.7 + phase) * 0.05;
        oy = by * (breathe - 1.0) + Math.cos(tAnim * 0.7 + phase) * 0.05;
        oz = bz * (breathe - 1.0);
      } else {
        // Default gentle synaptic drift
        ox = Math.sin(tAnim * 0.9 + phase) * 0.05;
        oy = Math.cos(tAnim * 0.8 + phase) * 0.05;
        oz = Math.sin(tAnim * 0.7 + phase * 1.2) * 0.05;
      }

      const ms = this.motionScale;
      pPos.setXYZ(i, bx + ox * ms, by + oy * ms, bz + oz * ms);
    }
    pPos.needsUpdate = true;

    return cascade;
  }
}
