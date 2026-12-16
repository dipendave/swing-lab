// Match scene, cameras and playback. The weather drives direct sunlight,
// sky reflections and the indirect lighting in daylight.js.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { CSM } from 'three/addons/csm/CSM.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { groundLight, addGroundBounce, lensPass } from './daylight.js';
import { buildTurf } from './turf.js';
import { buildStadium } from './stadium.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { BALL, PITCH, quatIntegrate } from './physics.js';
import { offStumps } from './field.js';
import { BallSkin, ballGeometry, threadGeometry } from './ballTexture.js';
import { Batter, Bowler, NonStriker, Umpires, Fielders, setShadowStrength, loadFigures } from './figures.js';

const HALF = PITCH.length / 2;
const UP = new THREE.Vector3(0, 1, 0);
// physics (x down the pitch, y to the off side, z up) -> scene (x right, y up, z toward the bowler's end)
export const toScene = (p, out = new THREE.Vector3()) => out.set(-p[1], p[2], HALF - p[0]);
const dirToScene = (d, out = new THREE.Vector3()) => out.set(-d[1], d[2], -d[0]);

// ------------------------------------------------------------------------ sky
const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_Position.z = gl_Position.w; // always behind everything
  }
`;
const SKY_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vDir;
  uniform vec3 sunDir;
  uniform float cloud;
  uniform float time;
  uniform float turbidity;
  uniform float disc;
  const float PI = 3.141592653589793;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.02 + 17.0; a *= 0.5; }
    return s;
  }
  float layer(vec2 uv) { return fbm(uv) * 0.75 + fbm(uv * 2.7 + 9.0) * 0.25; }

  // Clear air: Preetham's daylight model, as three.js's Sky object has it.
  // Blue overhead, pale at the horizon, bright round the sun, hazier as the
  // turbidity goes up.
  const vec3 totalRayleigh = vec3(5.804542996261093E-6, 1.3562911419845635E-5, 3.0265902468824876E-5);
  const vec3 mieConst = vec3(1.8399918514433978E14, 2.7798023919660528E14, 4.0790479543861094E14);
  float sunIntensity(float zenithCos) {
    return 1000.0 * max(0.0, 1.0 - exp(-((1.6110731556870734 - acos(clamp(zenithCos, -1.0, 1.0))) / 1.5)));
  }
  vec3 daylight(vec3 dir) {
    float sunE = sunIntensity(sunDir.y);
    vec3 betaR = totalRayleigh * 2.0;
    vec3 betaM = 0.434 * (0.2 * turbidity) * 10E-18 * mieConst * 0.005;
    float zenith = acos(max(0.0, dir.y));
    float inv = 1.0 / (cos(zenith) + 0.15 * pow(93.885 - (zenith * 180.0 / PI), -1.253));
    vec3 fex = exp(-(betaR * 8.4E3 * inv + betaM * 1.25E3 * inv));
    float c = dot(dir, sunDir);
    float rPhase = 0.05968310365946075 * (1.0 + pow(c * 0.5 + 0.5, 2.0));
    float mPhase = 0.07957747154594767 * (0.36 / pow(1.64 - 1.6 * c, 1.5));
    vec3 scatter = (betaR * rPhase + betaM * mPhase) / (betaR + betaM);
    vec3 lin = pow(sunE * scatter * (1.0 - fex), vec3(1.5));
    lin *= mix(vec3(1.0), pow(sunE * scatter * fex, vec3(0.5)), clamp(pow(1.0 - sunDir.y, 5.0), 0.0, 1.0));
    vec3 col = (lin + vec3(0.1) * fex) * 0.04 + vec3(0.0, 0.0003, 0.00075);
    return pow(col, vec3(1.0 / 2.4));
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = max(d.y, 0.0);
    vec3 above = normalize(vec3(d.x, h, d.z));
    float over = smoothstep(0.55, 1.0, cloud);
    // an overcast sky is three times as bright overhead as at the horizon
    vec3 grey = vec3(0.56, 0.59, 0.63) * (1.0 + 2.0 * h) * 0.5;
    vec3 sky = mix(daylight(above) * vec3(0.35, 0.53, 0.76), grey, over);

    // one layer of cloud, lit from the sun's side and dark underneath
    vec2 uv = d.xz / (h + 0.22) * 1.6 + vec2(time * 0.006, time * 0.002);
    float dens = layer(uv);
    float thr = mix(0.665, 0.235, cloud);
    float c = smoothstep(thr, thr + 0.16, dens) * smoothstep(-0.02, 0.2, d.y);
    float sunward = layer(uv + normalize(sunDir.xz + vec2(1e-4)) * 0.11);
    float shade = clamp((sunward - dens) * 3.2 + 0.42, 0.0, 1.0);
    float thick = smoothstep(thr + 0.1, thr + 0.55, dens);
    vec3 lit = mix(vec3(1.5, 1.46, 1.38), vec3(0.72, 0.74, 0.78), over);
    vec3 dark = mix(vec3(0.5, 0.56, 0.66), vec3(0.33, 0.36, 0.41), over);
    vec3 cloudCol = mix(lit, dark, clamp(shade * 0.65 + thick * 0.5, 0.0, 1.0));
    float sd = max(dot(d, sunDir), 0.0);
    float open = 1.0 - smoothstep(0.3, 0.95, cloud);
    cloudCol += open * vec3(1.0, 0.9, 0.72) * pow(sd, 20.0) * (1.0 - thick) * 0.9; // silver lining
    cloudCol = mix(cloudCol, sky, exp(-h * 10.0) * 0.75); // lost in the haze low down
    sky = mix(sky, cloudCol, c * mix(0.9, 0.98, cloud));

    // the sun itself, where no cloud is in front of it
    float clearOfCloud = open * (1.0 - c);
    sky += clearOfCloud * vec3(1.0, 0.95, 0.85) * (disc * 45.0 * smoothstep(0.99993, 0.99997, sd) + 0.5 * pow(sd, 400.0));

    // below the horizon: turf, so that what the sky reflects and bounces is grounded
    // A dark band of seating below the roofline in the reflection probe.
    // The lit ground is accounted for separately at the receiving surface.
    vec3 ground = vec3(0.022, 0.036, 0.012);
    float roof = 0.265 + 0.018 * cos(8.0 * atan(d.x, d.z));
    sky = mix(sky, vec3(0.075, 0.086, 0.094), (1.0 - disc) * (1.0 - smoothstep(roof, roof + 0.02, h)));
    sky = mix(sky, ground, 1.0 - smoothstep(-0.06, 0.0, d.y));
    gl_FragColor = vec4(sky, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function blobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grd.addColorStop(0, 'rgba(0,0,0,0.85)');
  grd.addColorStop(0.5, 'rgba(0,0,0,0.4)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

// --------------------------------------------------------------------- stumps
function stumpFinish() {
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 1024;
  const g = canvas.getContext('2d');
  g.fillStyle = '#f3cf90'; g.fillRect(0, 0, 128, 1024);
  for (let x = 0; x < 128; x++) {
    g.fillStyle = `rgba(106,64,29,${0.1 + 0.1 * Math.sin(42.13 * x)})`;
    g.fillRect(x, 0, 1, 1024);
  }
  for (const y of [62, 479, 882]) {
    g.fillStyle = '#182e2b'; g.fillRect(0, y, 128, 65);
    g.fillStyle = '#fff4ca'; g.fillRect(0, y + 9, 128, 6);
    g.fillStyle = '#a2252d'; g.fillRect(0, y + 65, 128, 21);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.48 });
}

function buildWicket(wood) {
  const group = new THREE.Group();
  const r = 0.0178;
  const stumps = [];
  const stumpGeo = new THREE.CylinderGeometry(r, r, PITCH.stumpHeight, 20);
  stumpGeo.translate(0, PITCH.stumpHeight / 2, 0);
  for (const x of [-(PITCH.stumpsHalfWidth - r), 0, PITCH.stumpsHalfWidth - r]) {
    const m = new THREE.Mesh(stumpGeo, wood);
    m.position.set(x, 0, 0);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    stumps.push(m);
  }
  const bails = [];
  const bailGeo = new THREE.LatheGeometry([[-54, 0], [-54, 6], [-34, 6], [-30, 11], [30, 11], [34, 6], [54, 6], [54, 0]]
    .map(([y, r]) => new THREE.Vector2(r / 1000, y / 1000)), 12);
  const bailMat = new THREE.MeshStandardMaterial({ color: 0xf7d9ad, roughness: 0.52 });
  bailGeo.rotateZ(Math.PI / 2);
  for (const x of [-0.0485, 0.0485]) {
    const m = new THREE.Mesh(bailGeo, bailMat);
    m.position.set(x, PITCH.stumpHeight + 0.006, 0);
    m.userData.home = m.position.clone();
    m.castShadow = true;
    group.add(m);
    bails.push(m);
  }
  return { group, stumps, bails };
}

const TIERS = ['low', 'medium', 'high'];
const SHADOW_FAR = 170; // metres from the camera that shadows are drawn to
const MAX_PIXELS = 4.4e6;

const CAMS = {
  // from high behind the bowler's arm on a long lens, as television has it:
  // the delivery stride at the bottom of the picture, the keeper near the top
  broadcast: { pos: [0.9, 12.2, HALF + 28], look: [0, 0, -2.45], fov: 19.5 },
  bowler: { pos: [-5.2, 1.42, 5.2], look: [-0.6, 1.12, 9], fov: 30 },
  umpire: { pos: [0, 1.78, HALF + 1.6], look: [0, 0.55, -HALF], fov: 30 },
  side: { pos: [-23.5, 2.6, 0], look: [0, 1.1, 0], fov: 36 },
  crease: { pos: [-5, 1.72, -5.6], look: [0, 1, -8.8], fov: 29 },
  top: { pos: [0, 31, 0.6], look: [0, 0, 0], fov: 40 },
  batter: { pos: [0.28, 1.62, -(HALF - PITCH.crease) - 0.05], look: [-0.4, 1.9, HALF - PITCH.crease], fov: 34 },
  ball: { fov: 26 },
};

export class World {
  constructor(canvas, ballCanvas) {
    this.canvas = canvas;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false; // once per frame, not again for the normals pass
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = renderer;
    // How much the machine is asked to do. It starts at the top and steps down
    // by itself if frames come slowly; ?gfx=high, medium or low pins it.
    const asked = new URLSearchParams(window.location.search).get('gfx');
    this.pinned = TIERS.includes(asked);
    this.tier = null;
    this.slow = 0;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(20, 1, 0.05, 1500);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.012;
    this.controls.minDistance = 0.16;
    this.controls.maxDistance = 120;
    this.camName = 'broadcast';
    this.tracking = new THREE.Vector3();
    this.trackingTarget = new THREE.Vector3();
    this.frustum = new THREE.Frustum();
    this.clip = new THREE.Matrix4();
    this.time = 0;
    this.cloud = 0.5;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.sunDir = new THREE.Vector3(-0.79, 0.62, 0.32).normalize();
    this.adopted = new WeakSet();
    this._buildSky();
    this._buildLights();
    this._buildGround();
    this._buildBall();
    this._buildPaths();
    this._buildInset(ballCanvas);
    this._buildPipeline();
    this._adopt(this.scene);
    // People appear only in challenge mode, and only once their model has
    // arrived: until then the ball is bowled at an empty crease.
    this.batter = null;
    this.fielders = null;
    this.people = { on: false, field: null, batterPlan: null, fieldingPlan: null };
    this.peopleReady = loadFigures().then(() => {
      this.batter = new Batter();
      this.bowler = new Bowler();
      this.nonStriker = new NonStriker();
      this.umpires = new Umpires();
      this.cast = [this.batter, this.bowler, this.nonStriker, this.umpires];
      for (const c of this.cast) { this.scene.add(c.group); this._adopt(c.group); }
      if (this.release) this.bowler.setRelease(this.release, this.releaseVelocity);
      this._castPeople();
      return true;
    }).catch((e) => { console.warn('Players unavailable', e); return false; });
    this.setCamera('broadcast');
    this._envDirty = true;
    this._lastEnv = -Infinity;

    new ResizeObserver(() => this.resize()).observe(canvas);
    this.setTier(this.pinned ? asked : 'high');
  }

  // ---------------------------------------------------------------- building
  _buildSky() {
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: { sunDir: { value: this.sunDir }, cloud: { value: 0.5 }, time: { value: 0 }, turbidity: { value: 5 }, disc: { value: 1 } },
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
    });
    const geo = new THREE.SphereGeometry(900, 48, 24);
    this.sky = new THREE.Mesh(geo, this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.userData.noAO = true;
    this.scene.add(this.sky);
    // The same sky, in a scene of its own, is what lights everything from all
    // round and what the ball reflects.
    this.envScene = new THREE.Scene();
    this.envScene.add(new THREE.Mesh(geo, this.skyMat));
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.fog = new THREE.Fog(0xb9c7d2, 120, 700);
  }

  _buildLights() {
    // The sun. Its shadows are drawn four times over, each covering a longer
    // stretch of the view than the last, so the batter's are sharp and the
    // boundary fielders still have theirs.
    this.csm = new CSM({
      camera: this.camera, parent: this.scene, cascades: 4, maxFar: SHADOW_FAR, mode: 'custom',
      customSplitsCallback: (n, near, far, out) => { for (const d of [13, 34, 78]) out.push(d / far); out.push(1); },
      shadowMapSize: 2048, shadowBias: -0.00012, lightDirection: this.sunDir.clone().negate(),
      lightIntensity: 3, lightNear: 1, lightFar: 420, lightMargin: 120,
    });
    this.csm.fade = true;
    for (const l of this.csm.lights) l.shadow.normalBias = 0.016;
    this.sunColor = new THREE.Color(0xffecd2);
    this.groundLight = groundLight();
  }

  // Every lit surface has to be told about the cascades, or it is lit by all
  // four suns at once. Called on anything added to the scene.
  _adopt(root) {
    root.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m || !m.isMeshStandardMaterial || this.adopted.has(m)) continue;
        this.adopted.add(m);
        const own = Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile') ? m.onBeforeCompile : null;
        this.csm.setupMaterial(m);
        const cascades = m.onBeforeCompile;
        m.onBeforeCompile = (shader, renderer) => {
          cascades(shader);
          if (own) own(shader, renderer);
          addGroundBounce(shader, this.groundLight);
        };
      }
    });
  }

  // The frame is drawn into a buffer first and finished from there.
  _buildPipeline() {
    const r = this.renderer;
    const composer = new EffectComposer(r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }));
    composer.renderTarget2.samples = 4; // the one the scene is drawn into: smooth edges
    composer.addPass(new RenderPass(this.scene, this.camera));
    // shade where surfaces meet: under arms, between legs, where boots touch turf
    const ao = new GTAOPass(this.scene, this.camera, 4, 4);
    ao.updateGtaoMaterial({ radius: 0.4, distanceExponent: 1.5, thickness: 1.4, distanceFallOff: 1, scale: 1.1, samples: 12, screenSpaceRadius: false });
    ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 2, rings: 2, samples: 12 });
    ao.blendIntensity = 0.85;
    // lines, sprites and anything see-through has no surface to shade against
    const hidden = [];
    ao.overrideVisibility = () => {
      hidden.length = 0;
      this.scene.traverse((o) => {
        if (o.visible && (o.userData.noAO || o.isPoints || o.isLine || o.isLineSegments2 || (o.material && (o.material.transparent || o.material.alphaTest > 0)))) {
          o.visible = false;
          hidden.push(o);
        }
      });
    };
    ao.restoreVisibility = () => { for (const o of hidden) o.visible = true; };
    // it is worked out at one sample per screen pixel, however dense the display
    const aoSize = ao.setSize.bind(ao);
    ao.setSize = (w, h) => { const k = Math.max(1, r.getPixelRatio()); aoSize(Math.ceil(w / k), Math.ceil(h / k)); };
    composer.addPass(ao);
    const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.085, 0.45, 1.12);
    composer.addPass(bloom);
    this.lens = lensPass(this.camera, ao);
    composer.addPass(this.lens);
    composer.addPass(new OutputPass());
    this.composer = composer;
    this.ao = ao;
    this.bloom = bloom;
  }

  _buildGround() {
    const s = this.scene;
    this.paintPitch = buildTurf(s, this.groundLight);
    this.setPitch({ hardness: 70, grass: 30, moisture: 15, wear: 10 });

    const wood = stumpFinish();
    this.wicketFar = buildWicket(wood); // batter's end
    this.wicketFar.group.position.set(0, 0.008, -HALF);
    this.wicketNear = buildWicket(wood);
    this.wicketNear.group.position.set(0, 0.008, HALF);
    s.add(this.wicketFar.group, this.wicketNear.group);

    buildStadium(s);
  }

  _buildBall() {
    this.skin = new BallSkin();
    this.seamBuilt = -1;
    this.ballMat = new THREE.MeshPhysicalMaterial({
      map: this.skin.colorTex,
      bumpMap: this.skin.bumpTex,
      bumpScale: 1.6,
      roughnessMap: this.skin.surfaceTex,
      roughness: 1,
      metalness: 0,
      clearcoat: 0.85,
      clearcoatMap: this.skin.surfaceTex,
      clearcoatRoughness: 0.17,
      envMapIntensity: 1.0,
    });
    this.ball = new THREE.Mesh(new THREE.BufferGeometry(), this.ballMat);
    this.ball.receiveShadow = true;
    this.thread = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.83 }));
    this.ball.add(this.thread);
    this.scene.add(this.ball);

    this.blob = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.6,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    );
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.userData.noAO = true;
    this.scene.add(this.blob);
  }

  _line(color, width, opacity) {
    const mat = new LineMaterial({ color, linewidth: width, transparent: true, opacity, depthWrite: false });
    const line = new Line2(new LineGeometry(), mat);
    line.frustumCulled = false;
    line.visible = false;
    this.scene.add(line);
    this.lineMats.push(mat);
    return line;
  }

  _buildPaths() {
    this.lineMats = [];
    this.pathGround = this._line(0x12301f, 2, 0.4);
    this.pathPinned = this._line(0xf0c24a, 3, 0.95);
    this.pathEdge = this._line(0x10201a, 4, 0.44);
    this.pathFull = this._line(0xffffff, 2.3, 0.46);
    this.pathDone = this._line(0xfffcee, 2.6, 0.94);
    const refMat = new LineMaterial({ color: 0x12301f, linewidth: 1.6, transparent: true, opacity: 0.7, dashed: true, dashSize: 0.14, gapSize: 0.14, depthWrite: false });
    this.pathRef = new Line2(new LineGeometry(), refMat);
    this.pathRef.frustumCulled = false;
    this.pathRef.visible = false;
    this.scene.add(this.pathRef);
    this.lineMats.push(refMat);
    [this.pathGround, this.pathEdge, this.pathPinned, this.pathFull, this.pathDone, this.pathRef].forEach((l, i) => { l.renderOrder = i + 1; });

    // stroboscopic ball positions every 50 ms
    this.strobe = new THREE.InstancedMesh(
      new THREE.SphereGeometry(BALL.radius, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, depthWrite: false }),
      64,
    );
    this.strobe.count = 0;
    this.strobe.frustumCulled = false;
    this.scene.add(this.strobe);

    const ringMat = new THREE.MeshBasicMaterial({ color: 0x9c1a2c, transparent: true, opacity: 0.9, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    this.bounceMark = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.085, 32), ringMat);
    this.bounceMark.rotation.x = -Math.PI / 2;
    this.bounceMark.visible = false;
    this.scene.add(this.bounceMark);

    const aimMat = new THREE.MeshBasicMaterial({ color: 0x12301f, transparent: true, opacity: 0.75, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    this.aimMark = new THREE.Group();
    const bar = new THREE.PlaneGeometry(0.22, 0.022);
    const a = new THREE.Mesh(bar, aimMat), b = new THREE.Mesh(bar, aimMat);
    b.rotation.z = Math.PI / 2;
    this.aimMark.add(a, b);
    this.aimMark.rotation.x = -Math.PI / 2;
    this.aimMark.visible = false;
    this.scene.add(this.aimMark);
  }

  _buildInset(canvas) {
    this.inset = null;
    if (!canvas) return;
    try {
      const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
      r.setPixelRatio(1);
      r.setSize(canvas.width, canvas.height, false);
      r.toneMapping = THREE.ACESFilmicToneMapping;
      const scene = new THREE.Scene();
      const paper = document.createElement('canvas');
      paper.width = canvas.width; paper.height = canvas.height;
      const g = paper.getContext('2d'), w = paper.width, h = paper.height;
      const tone = g.createLinearGradient(0, 0, w * 0.45, h);
      tone.addColorStop(0, '#eef2ea'); tone.addColorStop(1, '#a4b6af');
      g.fillStyle = tone; g.fillRect(0, 0, w, h);
      g.translate(w * 0.51, h * 0.86);
      g.scale(1, 0.15);
      const shadow = g.createRadialGradient(0, 0, 2, 0, 0, h * 0.44);
      shadow.addColorStop(0, 'rgba(27,32,21,0.43)'); shadow.addColorStop(1, 'rgba(27,32,21,0)');
      g.fillStyle = shadow; g.fillRect(-h, -h, 2 * h, 2 * h);
      scene.background = new THREE.CanvasTexture(paper);
      scene.background.colorSpace = THREE.SRGBColorSpace;
      const cam = new THREE.PerspectiveCamera(15, canvas.width / canvas.height, 0.05, 10);
      cam.position.set(0.012, 0.05, 0.42);
      cam.lookAt(0, 0, 0);
      // a copy of the material: the one outside is tied to the cascaded shadows
      const ball = new THREE.Mesh(this.ball.geometry, this.ballMat.clone());
      const thread = new THREE.Mesh(this.thread.geometry, this.thread.material.clone());
      ball.add(thread);
      scene.add(ball);
      const key = new THREE.DirectionalLight(0xfff4e2, 2.6);
      key.position.set(-0.6, 1, 0.9);
      const fill = new THREE.HemisphereLight(0xe6efff, 0xba9979, 0.92);
      const rim = new THREE.DirectionalLight(0xffeed6, 1.7);
      rim.position.set(1, 0.5, -0.8);
      scene.add(key, fill, rim);
      this.inset = { renderer: r, scene, camera: cam, ball, thread, key, pmrem: new THREE.PMREMGenerator(r) };
    } catch (e) {
      console.warn('Ball close-up unavailable', e);
    }
  }

  // ------------------------------------------------------------------ inputs
  setWeather(w) {
    const c = Math.min(1, Math.max(0, w.cloud / 100));
    const humid = Math.min(1, Math.max(0, (w.humidity ?? 60) / 100));
    if (Math.abs(c - this.cloud) < 1e-4 && Math.abs(humid - this.humid) < 1e-4 && this._weatherSet) return;
    this._weatherSet = true;
    this.cloud = c;
    this.humid = humid;
    const U = this.skyMat.uniforms;
    U.cloud.value = c;
    U.turbidity.value = 2.2 + 9 * humid * humid; // damp air is hazy air
    // how much of the sun gets through, and what colour it is when it does
    const direct = 1 - smooth(0.24, 1, c);
    const sun = this.sunColor.clone().lerp(new THREE.Color(0xe8edf2), c);
    for (const l of this.csm.lights) { l.intensity = 0.09 + 3.35 * direct; l.color.copy(sun); }
    // under cloud the sky is the only light there is, and the eye opens up to it
    this.scene.environmentIntensity = 0.39 + 0.58 * (1 - direct);
    this.renderer.toneMappingExposure = 1.02 + 0.07 * c;
    this.groundLight.horizontalLight.value.copy(sun).multiplyScalar(this.csm.lights[0].intensity * this.sunDir.y / Math.PI)
      .add(new THREE.Color(0.38, 0.46, 0.55).multiplyScalar(this.scene.environmentIntensity));
    const haze = new THREE.Color(0xbfd3e6).lerp(new THREE.Color(0xd6dde2), humid).lerp(new THREE.Color(0xa9aeb3), smooth(0.5, 1, c));
    this.scene.fog.color.copy(haze).multiplyScalar(0.6 - 0.1 * c);
    this.scene.fog.near = 32 - 15 * humid;
    this.scene.fog.far = 560 - 245 * humid - 75 * c;
    this.blob.material.opacity = 0.5 - 0.22 * c;
    // The soft patch under each player stands in for the sky they block. In
    // sunshine their real shadow does most of the work.
    setShadowStrength(0.1 + 0.2 * c);
    if (this.inset) {
      this.inset.key.intensity = 0.9 + 1.9 * direct;
      this.inset.renderer.toneMappingExposure = 1.0 - 0.1 * c;
    }
    this._envDirty = true;
  }

  setPitch(cfg) {
    this.paintPitch(cfg);
  }

  setBallLook(ball, seamCondition) {
    const seam = seamCondition / 100;
    this.skin.paint(ball.wearOff / 100, ball.wearLeg / 100, seam);
    this.thread.material.color.copy(this.skin.threadColor);
    if (this.inset) this.inset.thread.material.color.copy(this.skin.threadColor);
    if (Math.abs(seam - this.seamBuilt) > 0.04) {
      this.ball.geometry.dispose();
      this.thread.geometry.dispose();
      this.ball.geometry = ballGeometry(BALL.radius, seam);
      this.thread.geometry = threadGeometry(BALL.radius, seam);
      if (this.inset) {
        this.inset.ball.geometry = this.ball.geometry;
        this.inset.thread.geometry = this.thread.geometry;
      }
      this.seamBuilt = seam;
    }
  }

  _positions(samples, lift = 0) {
    const out = new Float32Array(samples.length * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < samples.length; i++) {
      toScene(samples[i].p, v);
      out[i * 3] = v.x; out[i * 3 + 1] = lift ? lift : v.y; out[i * 3 + 2] = v.z;
    }
    return out;
  }

  _setLine(line, positions) {
    line.geometry.dispose();
    line.geometry = new LineGeometry();
    line.geometry.setPositions(positions);
    line.geometry.instanceCount = positions.length / 3 - 1;
    line.computeLineDistances();
    line.visible = true;
  }

  /** Show or hide the batter and a field of the given kind ('slips' or 'spread'). */
  setPeople(on, field) {
    this.people.on = !!on;
    this.people.field = field;
    if (!on) { this.people.batterPlan = null; this.people.fieldingPlan = null; this.people.chase = null; }
    this._castPeople();
  }

  // bring who is on the ground into line with what was asked for
  _castPeople() {
    if (!this.batter) return;
    const { on, field } = this.people;
    for (const c of this.cast) c.group.visible = on;
    if (this.fielders && (!on || this.fieldKind !== field)) {
      this.scene.remove(this.fielders.group);
      this.fielders.dispose();
      this.fielders = null;
    }
    if (on && !this.fielders) {
      this.fielders = new Fielders(field);
      this.fieldKind = field;
      this.scene.add(this.fielders.group);
      this._adopt(this.fielders.group);
    }
    this.batter.setPlan(this.people.batterPlan);
    this.batter.setFirstPerson(this.camName === 'batter');
    if (this.fielders) this.fielders.setPlan(this.people.fieldingPlan, this.people.chase);
    this._posePeople(this.lastT || 0);
  }

  // everyone, at time t on the ball's clock (it leaves the hand at 0)
  _posePeople(t) {
    if (!this.hasPeople()) return;
    const clock = this.time, ball = t > 0 ? this.ballAt : null;
    this.batter.pose(t, clock, ball);
    this.bowler.pose(t, clock);
    this.nonStriker.pose(t, clock);
    this.umpires.pose(t, clock, ball);
    if (this.fielders) this.fielders.pose(t, clock, ball);
  }

  /** True when the players are on the ground, and so the bowler has a run-up. */
  hasPeople() { return !!(this.batter && this.people.on); }

  /**
   * Who goes for the ball, or null for nobody:
   * { id, start, time, point } with `point` in pitch axes, the ball arriving
   * there at `time` having passed or left the bat at `start`.
   */
  setFieldingPlan(plan, chase = null) {
    this.people.fieldingPlan = plan;
    this.people.chase = chase;
    if (this.fielders) this.fielders.setPlan(plan, chase);
  }

  /** The stroke the batter will play, or null to stand in the stance. */
  setBatterPlan(plan) {
    this.people.batterPlan = plan;
    if (!plan) this.setFieldingPlan(null);
    if (this.batter) this.batter.setPlan(plan);
  }

  // opts.stumpsTime: when the stumps are broken (null for never). Without it,
  // the stumps go when the simulated ball hits them.
  // opts.hideAfter: a time on the ball's clock. The path beyond it is not
  // drawn until revealPath() is called, so that what the batter does with the
  // ball is not given away before the ball gets there.
  setPaths(sim, opts) {
    const main = sim.main.samples;
    this._setLine(this.pathFull, this._positions(main));
    this._setLine(this.pathDone, this._positions(main));
    this._setLine(this.pathEdge, this._positions(main));
    this._setLine(this.pathGround, this._positions(main, 0.014));
    this._setLine(this.pathRef, this._positions(sim.ref.samples));
    this.pathSamples = main;
    this.release = main[0].p.slice();
    this.releaseVelocity = main[0].v.slice();
    if (this.bowler) this.bowler.setRelease(this.release, this.releaseVelocity);

    // strobe
    const m = new THREE.Matrix4();
    const v = new THREE.Vector3();
    let n = 0, next = 0.05;
    for (let i = 0; i < main.length && n < 64; i++) {
      if (main[i].t >= next) {
        toScene(main[i].p, v);
        m.makeTranslation(v.x, v.y, v.z);
        this.strobe.setMatrixAt(n++, m);
        next += 0.05;
      }
    }
    this.strobe.count = n;
    this.strobe.instanceMatrix.needsUpdate = true;
    this.strobeAll = n;
    if (opts && opts.hideAfter !== undefined && opts.hideAfter !== null) {
      // whole segments and strobe positions that end at or before the cut
      let segs = 0;
      while (segs < main.length - 1 && main[segs + 1].t <= opts.hideAfter) segs++;
      for (const line of [this.pathFull, this.pathEdge, this.pathGround]) line.geometry.instanceCount = segs;
      this.strobe.count = Math.min(n, Math.floor(opts.hideAfter / 0.05 + 1e-9));
    }

    const b = sim.main.bounces[0];
    if (b && b.p[0] < PITCH.length + 1.2) {
      toScene(b.p, this.bounceMark.position);
      this.bounceMark.position.y = 0.016;
      this.hasBounce = true;
    } else this.hasBounce = false;

    const t = sim.aim.target;
    this.aimMark.position.set(-t[1], 0.015, HALF - t[0]);
    this.hasAim = Math.abs(t[1]) < PITCH.halfWidth && t[0] < PITCH.length + PITCH.crease;
    const lastSample = sim.main.samples[sim.main.samples.length - 1];
    this.hitX = -lastSample.p[1];
    if (opts && 'stumpsTime' in opts) {
      this.hit = opts.stumpsTime;
      this.hitDir = opts.stumpsTime === null ? null : lastSample.v;
    } else {
      this.hit = sim.main.hitStumps ? lastSample.t : null;
      this.hitDir = sim.main.hitStumps ? lastSample.v : null;
    }
  }

  /** Draw the whole of the path again after setPaths() was asked to hide part of it. */
  revealPath() {
    const all = this.pathSamples ? this.pathSamples.length - 1 : 0;
    for (const line of [this.pathFull, this.pathEdge, this.pathGround]) line.geometry.instanceCount = all;
    this.strobe.count = this.strobeAll || 0;
  }

  setPinned(sim) {
    this.pinnedPath = !!sim;
    if (!sim) { this.pathPinned.visible = false; return; }
    this._setLine(this.pathPinned, this._positions(sim.main.samples));
  }

  showReference(on) { this.refWanted = on; }

  /**
   * Place the ball. state: { p, q, index, t } with p and q in physics axes.
   * `time` is the playhead when it is before the first sample: the bowler is
   * still running in, and the ball is in the bowler's hand.
   */
  setBall(state, time = state.t) {
    const b = this.ball;
    const prev = b.position.clone();
    this.lastT = time;
    const ricochet = this.hit != null && time > this.hit ? time - this.hit : 0;
    this.ballAt = ricochet ? offStumps(state.p, state.v, ricochet) : state.p;
    this._posePeople(time);
    this.posedForFrame = true;
    const held = time < 0 && this.hasPeople();
    if (this.hasPeople() && this.fielders.holding) b.position.copy(this.fielders.caught);
    else toScene(held ? this.bowler.ball() : this.ballAt, b.position);
    const q = ricochet ? quatIntegrate(state.q, [17, 35, -8], ricochet) : state.q;
    const X = dirToScene(rotate(q, [1, 0, 0]));
    const Y = dirToScene(rotate(q, [0, 1, 0]));
    const Z = dirToScene(rotate(q, [0, 0, 1]));
    b.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    if (held) this.bowler.orientBall(b.quaternion, time, state.w);
    if (this.inset) {
      // The close-up looks along the ball's own line of flight, so the seam angle
      // it shows is the one the air sees and does not shift when the aim changes.
      const heading = state.v ? Math.atan2(state.v[1], state.v[0]) : 0;
      this.inset.ball.quaternion.setFromAxisAngle(UP, -heading).multiply(b.quaternion);
    }

    // contact shadow where the sun would put it
    const h = b.position.y;
    const k = h / this.sunDir.y;
    this.blob.position.set(b.position.x - this.sunDir.x * k, 0.02, b.position.z - this.sunDir.z * k);
    const size = BALL.radius * 2 * (1.5 + h * 0.9);
    this.blob.scale.set(size, size, 1);

    // traveled part of the path
    const segs = Math.max(0, Math.min(this.pathSamples ? this.pathSamples.length - 1 : 0, state.index));
    this.pathDone.geometry.instanceCount = segs;

    if (this.camName === 'ball') {
      const d = b.position.clone().sub(prev);
      if (d.lengthSq() < 4) this.camera.position.add(d);
      else this._placeBallCam();
      this.controls.target.copy(b.position);
    }
    this._knock(time);
    this._trackDelivery();
  }

  // Carry the broadcast camera with the run-up and pan after a shot. Move
  // by offsets from the playhead so orbit, zoom and rewinding still work.
  _trackDelivery() {
    if (this.reducedMotion) return;
    if (this.camName === 'bowler' && this.hasPeople()) {
      // Track along the pitch. Leave the side-to-side weight shift and
      // vertical stride in the frame, so the camera doesn't bob with it.
      const z = HALF - this.bowler.last.hipC[0] * this.bowler.scale;
      const line = this.bowler.release[1] * this.bowler.scale;
      const offset = new THREE.Vector3(0.45 - line, 0, z - CAMS.bowler.look[2]);
      this.camera.position.sub(this.tracking).add(offset);
      this.controls.target.sub(this.tracking).add(offset);
      this.tracking.copy(offset);
      return;
    }
    if (this.camName !== 'broadcast') return;
    const t = this.lastT || 0, plan = this.people.batterPlan;
    const offset = new THREE.Vector3();
    if (this.hasPeople() && t < 0) {
      offset.z = Math.max(0, this.bowler.last.hipC[0] * -this.bowler.scale + 1.4) * smooth(0.05, 0.55, -t);
    } else if (plan && t > plan.contact) {
      offset.copy(this.ball.position);
      offset.y = Math.max(0, offset.y - 1);
      offset.z += HALF;
      // Keep the crease in the frame for a block. Centre the ball on a long hit.
      offset.z -= (HALF + CAMS.broadcast.look[2]) * smooth(12, 32, offset.length());
      offset.multiplyScalar(smooth(0.05, 0.55, t - plan.contact) * 0.97);
    }
    // Pan the rest of the way to the rope without driving into the grandstand.
    const cameraOffset = offset.clone();
    this.camera.position.sub(this.tracking);
    const x = this.camera.position.x + offset.x, z = this.camera.position.z + offset.z;
    const r = Math.hypot(x, z);
    if (r > 62 && plan && t > plan.contact) {
      const excess = (r - 62 - 5 * Math.tanh((r - 62) / 5)) / r;
      cameraOffset.x -= x * excess;
      cameraOffset.z -= z * excess;
    }
    this.camera.position.add(cameraOffset);
    this.controls.target.sub(this.trackingTarget).add(offset);
    this.trackingTarget.copy(offset);
    this.tracking.copy(cameraOffset);
  }

  _knock(t) {
    const w = this.wicketFar;
    const tau = this.hit !== null && this.hit !== undefined ? t - this.hit : -1;
    if (tau <= 0) {
      w.stumps.forEach((s) => s.rotation.set(0, 0, 0));
      w.bails.forEach((bl) => { bl.position.copy(bl.userData.home); bl.rotation.set(0, 0, 0); });
      return;
    }
    const side = Math.sign(this.hitX || 0.001);
    const impulse = Math.min(1, Math.abs(this.hitDir[0]) / 25);
    w.stumps.forEach((s, i) => {
      const distance = Math.abs(s.position.x - this.hitX);
      const a = (0.28 + impulse) * Math.exp(-((distance / 0.061) ** 2)) * (1 - Math.exp(-tau * 10));
      s.rotation.set(-a, 0, side * a * 0.18 * (i - 1));
    });
    w.bails.forEach((bl, i) => {
      const h = bl.userData.home;
      const vx = (i ? 1 : -1) * 0.9 + side * 0.4, vy = 1.6 + i * 0.5 + impulse * 0.6;
      const fall = (vy + Math.sqrt(vy * vy + 19.62 * h.y)) / 9.81;
      const landed = Math.max(0, tau - fall);
      const y = tau < fall ? h.y + vy * tau - 4.905 * tau * tau : 0.012 + Math.max(0, landed * (1 - 4.905 * landed));
      const travel = Math.min(tau, fall) + 0.1 * (1 - Math.exp(-landed * 4));
      bl.position.set(h.x + vx * travel, Math.max(0.012, y), h.z - (1 + impulse * 2.2) * travel);
      const tumble = 1 - smooth(fall - 0.08, fall + 0.12, tau);
      bl.rotation.set(travel * 14 * tumble, travel * 9 * (i ? 1 : -1), travel * 6 * tumble);
    });
  }

  _placeBallCam() {
    const p = this.ball.position;
    this.camera.position.set(p.x + 0.16, p.y + 0.12, p.z + 0.46);
    this.controls.target.copy(p);
  }

  setCamera(name) {
    this.camName = name;
    this.tracking.set(0, 0, 0);
    this.trackingTarget.set(0, 0, 0);
    if (this.batter) this.batter.setFirstPerson(name === 'batter');
    const c = CAMS[name];
    this.camera.fov = this._fov();
    this.camera.updateProjectionMatrix();
    this.csm.updateFrustums();
    if (name === 'ball') this._placeBallCam();
    else {
      this.camera.position.set(...c.pos);
      this.controls.target.set(...c.look);
    }
    this._trackDelivery();
    this.controls.update();
  }

  _fov() {
    const base = CAMS[this.camName].fov;
    if (this.camName === 'bowler') {
      const minimum = this.canvas.clientHeight < 540 ? 37 : base;
      return Math.max(minimum, 2 * Math.atan(0.24 / this.camera.aspect) * 180 / Math.PI);
    }
    if (this.camName === 'crease') return Math.max(base, 2 * Math.atan(0.33 / this.camera.aspect) * 180 / Math.PI);
    if (this.camName === 'side') return Math.max(base, 2 * Math.atan(0.49 / this.camera.aspect) * 180 / Math.PI);
    if (this.camName === 'broadcast' && this.canvas.clientHeight < 540) return 23;
    return base;
  }

  // Pixels per CSS pixel: the display's own, up to two, and never so many that
  // the buffers behind a large window outgrow a laptop's graphics memory.
  _pixelRatio(w, h) {
    const cap = this.tier === 'low' ? 1.25 : this.tier === 'medium' ? 1.5 : 2;
    return Math.max(0.75, Math.min(window.devicePixelRatio || 1, cap, Math.sqrt(MAX_PIXELS / (w * h))));
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    const pr = this._pixelRatio(w, h);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.fov = this._fov();
    this.camera.updateProjectionMatrix();
    this.csm.updateFrustums();
    for (const m of this.lineMats) m.resolution.set(w * pr, h * pr);
  }

  /** 'high', 'medium' or 'low'. */
  setTier(tier) {
    if (!TIERS.includes(tier) || tier === this.tier) return;
    this.tier = tier;
    this.lens.uniforms.high.value = this.ao.enabled = tier === 'high';
    const size = tier === 'low' ? 1024 : 2048;
    for (const l of this.csm.lights) {
      if (l.shadow.mapSize.x === size) continue;
      l.shadow.mapSize.set(size, size);
      if (l.shadow.map) { l.shadow.map.dispose(); l.shadow.map = null; }
    }
    this.csm.shadowMapSize = size;
    this.csm.updateFrustums();
    this.resize();
  }

  // Step down a tier when frames have been slow for a while. Never back up:
  // a machine that struggled once will struggle again.
  _govern(dt) {
    if (this.pinned || this.tier === 'low' || document.hidden) return;
    this.slow = dt > 1 / 28 ? this.slow + dt : Math.max(0, this.slow - dt * 2);
    if (this.slow > 2.5) {
      this.slow = 0;
      this.setTier(this.tier === 'high' ? 'medium' : 'low');
    }
  }

  _bakeEnvironment() {
    // without the sun's disc: the sun is a light of its own
    this.skyMat.uniforms.disc.value = 0;
    const bake = (holder, pmrem, scene) => {
      const old = holder.envTarget;
      holder.envTarget = pmrem.fromScene(this.envScene, 0, 1, 2000);
      scene.environment = holder.envTarget.texture;
      if (old) old.dispose();
    };
    bake(this, this.pmrem, this.scene);
    if (this.inset) bake(this.inset, this.inset.pmrem, this.inset.scene);
    this.skyMat.uniforms.disc.value = 1;
    this._envDirty = false;
  }

  render(dt) {
    if (!this.reducedMotion) this.time += dt;
    this.skyMat.uniforms.time.value = this.time;
    if (this._envDirty && performance.now() - this._lastEnv > 200) {
      this._bakeEnvironment();
      this._lastEnv = performance.now();
    }
    // in the ball close-up the path would skewer the ball, so only the ground trace stays
    const show = !this.matchView && !!this.pathSamples && !(this.people.batterPlan && this.lastT < 0);
    const wide = show && this.camName !== 'ball';
    this.pathGround.visible = show;
    this.bounceMark.visible = wide && this.hasBounce;
    this.aimMark.visible = wide && this.hasAim;
    this.pathPinned.visible = wide && this.pinnedPath;
    this.pathEdge.visible = this.pathFull.visible = this.pathDone.visible = this.strobe.visible = wide;
    this.pathRef.visible = wide && !!this.refWanted;
    // the players breathe and shift between balls, so they are posed every frame
    if (!this.posedForFrame && this.hasPeople() && !this.reducedMotion) {
      this._posePeople(this.lastT || 0);
      if ((this.lastT || 0) < 0) toScene(this.bowler.ball(), this.ball.position);
    }
    this.posedForFrame = false;
    this.controls.update();
    this.camera.updateMatrixWorld();
    this.thread.visible = this.camera.position.distanceToSquared(this.ball.position) < 4;
    this.renderer.shadowMap.needsUpdate = true;
    if (this.hasPeople()) {
      this.frustum.setFromProjectionMatrix(this.clip.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
      for (const f of Object.values(this.fielders.who)) f.figure.updateShadows(this.frustum);
    }
    this.csm.update();
    const focus = this.camera.position.distanceTo(this.camName === 'ball' ? this.ball.position : this.controls.target);
    this.lens.uniforms.focus.value = focus < 12 ? focus : 0;
    this._govern(dt);
    if (this.tier === 'low') this.renderer.render(this.scene, this.camera);
    else {
      // the scene always goes into the smooth-edged buffer
      this.composer.readBuffer = this.composer.renderTarget2;
      this.composer.writeBuffer = this.composer.renderTarget1;
      this.composer.render(dt);
    }
    if (this.inset && !this.matchView) this.inset.renderer.render(this.inset.scene, this.inset.camera);
  }
}

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function rotate(q, v) {
  const [w, x, y, z] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
}
