import * as THREE from 'three';
import { SIMPLEX_GLSL } from './TissueShader';

/**
 * The deep-space backdrop: a sky sphere with a slowly drifting nebula that takes on the
 * current circuit / emotion colour, a faint galactic band, and a field of twinkling stars
 * with varied size and colour temperature.
 *
 * Performance: the 16-octave domain-warped 3D FBM nebula is baked ONCE at startup into a
 * 1024×512 equirectangular RGBA render target (encoding nebula, wisps, galactic band, and
 * vertical gradient). Every live frame then executes a single texture fetch + live uTint blend,
 * eliminating ~80M per-frame 3D simplex noise evaluations with identical visual fidelity.
 */
export class Cosmos {
  public readonly root = new THREE.Group();
  private readonly skyMesh: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly starMesh: THREE.Points;
  private readonly starMat: THREE.ShaderMaterial;
  private readonly tint = new THREE.Color('#38bdf8');
  private nebulaRT: THREE.WebGLRenderTarget | null = null;

  constructor() {
    this.root.name = 'Cosmos';

    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uNebulaMap: { value: null },
        uTint: { value: this.tint },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D uNebulaMap;
        uniform vec3 uTint;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec2 uv = vec2(
            atan(d.z, d.x) * 0.15915494 + 0.5,
            asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5
          );
          vec4 data = texture2D(uNebulaMap, uv);
          float neb = data.r;
          float wisps = data.g;
          float band = data.b;
          float grad = data.a;

          vec3 col = mix(vec3(0.012, 0.018, 0.034), vec3(0.03, 0.045, 0.08), grad);
          col += uTint * neb * 0.15 + mix(uTint, vec3(0.55, 0.35, 0.85), 0.5) * wisps * neb * 0.11;
          col += vec3(0.05, 0.055, 0.075) * band;
          gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(2.2)), 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(45, 36, 24), this.skyMat);
    this.skyMesh.renderOrder = -10;
    this.skyMesh.frustumCulled = false;
    this.root.add(this.skyMesh);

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
    this.starMesh = new THREE.Points(geo, this.starMat);
    this.starMesh.renderOrder = -9;
    this.starMesh.frustumCulled = false;
    this.root.add(this.starMesh);
  }

  /** Pre-renders the procedural 3D FBM nebula ONCE into an equirectangular RGBA texture. */
  public bake(renderer: THREE.WebGLRenderer): void {
    if (this.nebulaRT) return;
    const rt = new THREE.WebGLRenderTarget(1024, 512, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    });
    const bakeScene = new THREE.Scene();
    const bakeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const bakeMat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        ${SIMPLEX_GLSL}
        float fbm(vec3 p) {
          float a = 0.5, s = 0.0;
          for (int i = 0; i < 4; i++) { s += a * tsNoise(p); p *= 2.03; a *= 0.5; }
          return s;
        }
        void main() {
          float lon = (vUv.x - 0.5) * 6.2831853;
          float lat = (vUv.y - 0.5) * 3.14159265;
          float cl = cos(lat);
          vec3 d = vec3(cl * cos(lon), sin(lat), cl * sin(lon));

          vec3 q = d * 1.7;
          float n = fbm(q + 0.6 * vec3(fbm(q + 3.1), fbm(q - 1.7), 0.0));
          float neb = clamp(smoothstep(0.0, 0.7, n * 0.5 + 0.35), 0.0, 1.0);
          float wisps = clamp(smoothstep(0.35, 0.85, fbm(d * 3.4) * 0.5 + 0.5), 0.0, 1.0);
          float bandCoord = dot(d, normalize(vec3(0.35, 1.0, 0.25))) / 0.22;
          float band = clamp(exp(-(bandCoord * bandCoord)) * (0.6 + 0.4 * n), 0.0, 1.0);
          float grad = smoothstep(-0.7, 0.9, d.y);
          gl_FragColor = vec4(neb, wisps, band, grad);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bakeMat);
    bakeScene.add(quad);

    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = true;
    renderer.setRenderTarget(rt);
    renderer.render(bakeScene, bakeCam);
    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = prevAutoClear;

    quad.geometry.dispose();
    bakeMat.dispose();

    this.nebulaRT = rt;
    this.skyMat.uniforms.uNebulaMap.value = rt.texture;
  }

  /** time: seconds; tint: current mood colour (eased by the caller). */
  public update(time: number, tint: THREE.Color, pixelRatio: number): void {
    this.skyMesh.rotation.y = time * 0.004;
    this.starMat.uniforms.uTime.value = time;
    this.starMat.uniforms.uPixelRatio.value = pixelRatio;
    this.tint.lerp(tint, 0.03);
  }

  public dispose(): void {
    this.nebulaRT?.dispose();
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
    this.starMesh.geometry.dispose();
    this.starMat.dispose();
  }
}
