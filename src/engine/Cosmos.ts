import * as THREE from 'three';
import { SIMPLEX_GLSL } from './TissueShader';

/**
 * The deep-space backdrop: a sky sphere with a slowly drifting nebula that takes on the
 * current circuit / emotion colour, a faint galactic band, and a field of twinkling stars
 * with varied size and colour temperature. Rendered behind everything, unaffected by fog.
 */
export class Cosmos {
  public readonly root = new THREE.Group();
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly starMat: THREE.ShaderMaterial;
  private readonly tint = new THREE.Color('#38bdf8');

  constructor() {
    this.root.name = 'Cosmos';

    this.skyMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uTint: { value: this.tint } },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uTint;
        varying vec3 vDir;
        ${SIMPLEX_GLSL}
        float fbm(vec3 p) {
          float a = 0.5, s = 0.0;
          for (int i = 0; i < 4; i++) { s += a * tsNoise(p); p *= 2.03; a *= 0.5; }
          return s;
        }
        void main() {
          vec3 d = normalize(vDir);
          // Midnight gradient, a touch lighter overhead
          vec3 col = mix(vec3(0.012, 0.018, 0.034), vec3(0.03, 0.045, 0.08), smoothstep(-0.7, 0.9, d.y));
          // Nebula: two layers of domain-shifted fbm, tinted by the active mood
          vec3 q = d * 1.7 + vec3(uTime * 0.006, 0.0, uTime * 0.004);
          float n = fbm(q + 0.6 * vec3(fbm(q + 3.1), fbm(q - 1.7), 0.0));
          float neb = smoothstep(0.0, 0.7, n * 0.5 + 0.35);
          float wisps = smoothstep(0.35, 0.85, fbm(d * 3.4 - uTime * 0.004) * 0.5 + 0.5);
          col += uTint * neb * 0.15 + mix(uTint, vec3(0.55, 0.35, 0.85), 0.5) * wisps * neb * 0.11;
          // Faint galactic band along a tilted great circle (use squaring, never pow(negative, 2.0) which yields NaN in GLSL!)
          float bandCoord = dot(d, normalize(vec3(0.35, 1.0, 0.25))) / 0.22;
          float band = exp(-(bandCoord * bandCoord));
          col += vec3(0.05, 0.055, 0.075) * band * (0.6 + 0.4 * n);
          // Colours above are authored as display (sRGB) values; the composer tone-maps and
          // sRGB-encodes afterwards, so convert to linear or the sky turns into a bright haze.
          gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(2.2)), 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(45, 48, 32), this.skyMat);
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    this.root.add(sky);

    // Stars
    const count = 1600;
    const pos = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    const color = new Float32Array(count * 3);
    let seed = 1234567;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const warm = new THREE.Color('#ffd9b0');
    const cool = new THREE.Color('#b8d4ff');
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const a = rand() * Math.PI * 2;
      const r = 28 + rand() * 12;
      const s = Math.sqrt(1 - u * u);
      pos.set([r * s * Math.cos(a), r * u, r * s * Math.sin(a)], i * 3);
      // Mostly faint pinpricks, a few bright stars
      size[i] = 0.6 + Math.pow(rand(), 6) * 3.2;
      phase[i] = rand() * Math.PI * 2;
      c.copy(cool).lerp(warm, rand());
      color.set([c.r, c.g, c.b], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
    this.starMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPixelRatio: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aPhase;
        attribute vec3 aColor;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vTwinkle;
        void main() {
          vColor = aColor;
          vTwinkle = 0.78 + 0.22 * sin(uTime * (0.4 + fract(aPhase * 7.3) * 0.6) + aPhase);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = max(1.4, aSize * uPixelRatio);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vTwinkle;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float core = smoothstep(0.5, 0.0, d);
          float a = core * core * vTwinkle;
          gl_FragColor = vec4(vColor * a, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const stars = new THREE.Points(geo, this.starMat);
    stars.renderOrder = -9;
    stars.frustumCulled = false;
    this.root.add(stars);
  }

  /** time: seconds; tint: current mood colour (eased by the caller). */
  public update(time: number, tint: THREE.Color, pixelRatio: number): void {
    this.skyMat.uniforms.uTime.value = time;
    this.starMat.uniforms.uTime.value = time;
    this.starMat.uniforms.uPixelRatio.value = pixelRatio;
    this.tint.lerp(tint, 0.03);
  }
}
