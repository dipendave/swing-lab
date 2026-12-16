// The scan supplies fine grain and relief. A second, independent map keeps
// the mowing, damage and white lines in pitch coordinates as conditions change.
import * as THREE from 'three';
import { PITCH } from './physics.js';

function lcg(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// Nine strips side by side; the middle one is replaced by the match pitch.
function paintSquare() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  const rnd = lcg(23);
  const strip = c.width / 9;
  const tones = ['#698a40', '#819951', '#68803a', '#90a15b', '#818f49', '#7a9147', '#7b8f40', '#8b9d50', '#628037'];
  tones.forEach((t, i) => { g.fillStyle = t; g.fillRect(i * strip, 0, strip + 1, c.height); });
  for (let i = 0; i < 5000; i++) {
    const x = rnd() * c.width, y = rnd() * c.height;
    g.strokeStyle = rnd() < 0.5 ? `rgba(40, 80, 30, ${0.05 + rnd() * 0.1})` : `rgba(220, 225, 170, ${0.04 + rnd() * 0.08})`;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5), y + 2 + rnd() * 6); g.stroke();
  }
  // soft edge into the outfield
  const edge = g.createLinearGradient(0, 0, 0, c.height);
  edge.addColorStop(0, 'rgba(85, 120, 52, 0.9)'); edge.addColorStop(0.03, 'rgba(85, 120, 52, 0)');
  edge.addColorStop(0.97, 'rgba(85, 120, 52, 0)'); edge.addColorStop(1, 'rgba(85, 120, 52, 0.9)');
  g.fillStyle = edge; g.fillRect(0, 0, c.width, c.height);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  return t;
}

const PX_PER_M = 175;
const PITCH_LEN = PITCH.length + 2 * PITCH.crease;
function paintPitch(canvas, cfg) {
  const Wd = Math.round(PITCH.halfWidth * 2 * PX_PER_M);
  const Ht = Math.round(PITCH_LEN * PX_PER_M);
  if (canvas.width !== Wd) { canvas.width = Wd; canvas.height = Ht; }
  const g = canvas.getContext('2d');
  const G = cfg.grass / 100, M = cfg.moisture / 100, Wr = cfg.wear / 100, Hd = cfg.hardness / 100;
  const rnd = lcg(5);
  const X = (y) => (PITCH.halfWidth - y) * PX_PER_M; // physics y -> canvas x
  const Y = (x) => (PITCH.length + PITCH.crease - x) * PX_PER_M; // physics x -> canvas y

  // rolled clay and dead grass, greener with live grass, darker when damp
  const dry = [194, 154, 106], green = [116, 137, 65], dust = [212, 181, 134];
  let base = dry.map((v, i) => v + (green[i] - v) * G * 0.85);
  base = base.map((v, i) => v + (dust[i] - v) * Wr * 0.55 * (1 - G * 0.6));
  const damp = 1 - 0.3 * M;
  base = [base[0] * damp, base[1] * damp * (1 - 0.03 * M), base[2] * damp * (1 - 0.1 * M)];
  g.fillStyle = `rgb(${base.map(Math.round).join(',')})`;
  g.fillRect(0, 0, Wd, Ht);

  // Slightly greener shoulders where the roller has made fewer passes.
  const shoulder = g.createLinearGradient(0, 0, Wd, 0);
  for (const [u, a] of [[0, 0.56], [0.08, 0.2], [0.3, 0.01], [0.7, 0.01], [0.92, 0.2], [1, 0.56]]) {
    shoulder.addColorStop(u, `rgba(94, 111, 41, ${a * (0.42 + G)})`);
  }
  g.fillStyle = shoulder; g.fillRect(0, 0, Wd, Ht);
  // Faint lengthwise roller marks.
  for (let i = 0; i < 160; i++) {
    g.fillStyle = rnd() > 0.6 ? 'rgba(255,246,185,0.022)' : 'rgba(77,51,21,0.018)';
    g.fillRect(rnd() * Wd, 0, 1 + rnd() * 6, Ht);
  }
  // grass blades along the length of the pitch
  const blades = Math.round(4500 + 13000 * G);
  for (let i = 0; i < blades; i++) {
    const x = rnd() * Wd, y = rnd() * Ht, l = 1 + rnd() * 5;
    const live = rnd() < G;
    g.strokeStyle = live
      ? `rgba(${60 + rnd() * 40}, ${120 + rnd() * 50}, ${50 + rnd() * 30}, ${0.15 + rnd() * 0.24})`
      : `rgba(${150 + rnd() * 60}, ${135 + rnd() * 50}, ${85 + rnd() * 40}, ${0.12 + rnd() * 0.2})`;
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 1.5, y + l); g.stroke();
  }
  // a hard pitch is rolled to a sheen down the middle
  const sheen = g.createLinearGradient(0, 0, Wd, 0);
  sheen.addColorStop(0, 'rgba(255,255,240,0)');
  sheen.addColorStop(0.5, `rgba(255,255,240,${0.1 * Hd * (1 - M)})`);
  sheen.addColorStop(1, 'rgba(255,255,240,0)');
  g.fillStyle = sheen; g.fillRect(0, 0, Wd, Ht);

  // bowlers' footmarks either side of the stumps at both ends
  if (Wr > 0.03) {
    for (const end of [0, 1]) {
      for (const side of [-1, 1]) {
        for (let k = 0; k < 26; k++) {
          const px = end === 0 ? PITCH.crease + 0.2 + rnd() * 1.9 : PITCH.length - PITCH.crease - 0.2 - rnd() * 1.9;
          const py = side * (0.32 + rnd() * 0.45);
          g.fillStyle = `rgba(92, 72, 44, ${Wr * (0.06 + rnd() * 0.12)})`;
          g.beginPath();
          g.ellipse(X(py), Y(px), 10 + rnd() * 26, 16 + rnd() * 40, (rnd() - 0.5) * 0.6, 0, 7);
          g.fill();
        }
      }
    }
  }
  // cracks open up as the surface dries and wears
  const cracks = Math.round(Wr * 32 * (1 - 0.6 * M));
  g.lineCap = 'round';
  for (let i = 0; i < cracks; i++) {
    let x = rnd() * Wd, y = rnd() * Ht;
    let ang = rnd() * Math.PI * 2;
    const segs = 6 + Math.floor(rnd() * 14);
    g.strokeStyle = `rgba(52, 40, 24, ${0.35 + 0.5 * Wr})`;
    g.lineWidth = 0.65 + Wr * 1.55 * rnd();
    g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < segs; s++) {
      ang += (rnd() - 0.5) * 1.3;
      x += Math.cos(ang) * (4 + rnd() * 15);
      y += Math.sin(ang) * (4 + rnd() * 15);
      g.lineTo(x, y);
    }
    g.stroke();
  }

  // creases
  const lw = 0.05 * PX_PER_M;
  g.fillStyle = 'rgba(250, 250, 244, 0.96)';
  const hline = (x, y0, y1) => g.fillRect(X(y1), Y(x) - lw / 2, X(y0) - X(y1), lw);
  const vline = (y, x0, x1) => g.fillRect(X(y) - lw / 2, Y(x1), lw, Y(x0) - Y(x1));
  for (const [stumps, dir] of [[0, 1], [PITCH.length, -1]]) {
    hline(stumps, -PITCH.returnCrease, PITCH.returnCrease); // bowling crease
    hline(stumps + dir * PITCH.crease, -PITCH.halfWidth, PITCH.halfWidth); // popping crease
    const a = stumps - dir * PITCH.crease, b = stumps + dir * PITCH.crease;
    vline(PITCH.returnCrease, Math.min(a, b), Math.max(a, b));
    vline(-PITCH.returnCrease, Math.min(a, b), Math.max(a, b));
  }

  // Scattered boot divots on both sides of the crease. Their density falls
  // off with distance from each landing area. A few cut through the chalk.
  for (const end of [PITCH.crease, PITCH.length - PITCH.crease]) {
    for (const side of [-1, 1]) {
      const scatter = () => rnd() + rnd() + rnd() - 1.5;
      for (let i = 0; i < 1550; i++) {
        const x = X(side * (0.48 + 0.37 * scatter()));
        const y = Y(end + 0.93 * scatter());
        const s = 0.6 + rnd() ** 3 * (1.8 + Wr * 4.5);
        g.fillStyle = rnd() < 0.68 ? `rgba(60, 37, 14, ${(0.1 + 0.49 * Wr) * rnd()})` : 'rgba(238,211,148,0.25)';
        g.fillRect(x, y, s, s * (0.65 + 1.7 * rnd()));
      }
    }
  }
  return new THREE.Color('rgb(' + base.map(Math.round).join(',') + ')');
}

// Sample the same detail at two non-aligned scales. Use chroma to distinguish
// the green tufts from dead grass even on a dry, sun-bleached wicket.
const SURFACE = /* glsl */ `
  vec2 p = vField;
  vec2 tile = vec2(p.x, -p.y) / tileSize;
  vec3 fine = texture2D(turfScan, tile).rgb;
  vec3 coarse = texture2D(turfScan, mat2(0.24, -0.17, 0.17, 0.24) * tile + 0.32).rgb;
  float relief = dot(fine.rg - vec2(0.428, 0.354), vec2(1.45, 1.95))
               + dot(coarse.rg - vec2(0.428, 0.354), vec2(0.48, 0.92));
  float growth = clamp((coarse.g - coarse.r + 0.067) * 6. + (fine.g - fine.r + 0.067) * 3., -1., 1.);
  #if SURFACE_KIND == 0
    vec3 eye = cameraPosition - vec3(p.x, 0.0, p.y);
    vec2 look = eye.xz / max(length(eye.xz), 0.001);
    // Crossing passes of the mower, with feathery edges.
    vec2 stripe = sin((p + (coarse.xy - 0.4) * 0.22) * 0.69813);
    stripe = smoothstep(vec2(-0.09), vec2(0.09), stripe) * 2.0 - 1.0;
    float sheen = dot(stripe * look, vec2(0.14, 0.105));
    diffuseColor.rgb *= 1.0 + sheen + stripe.x * 0.045;
    diffuseColor.rgb *= clamp(1.0 + relief * 0.68, 0.46, 1.65);
    diffuseColor.rgb *= vec3(1.) + growth * vec3(-0.14, 0.04, -0.09);
    // The edge of the ground is shaded by the stand.
    diffuseColor.rgb *= 1.0 - 0.36 * smoothstep(64., 75., length(p));
  #elif SURFACE_KIND == 1
    diffuseColor.rgb *= clamp(1.0 + relief * 0.89, 0.45, 1.8);
    diffuseColor.rgb *= vec3(1.) + growth * vec3(-0.27, -0.01, -0.08);
    // Scuffed short grass at the run-up ends of neighbouring strips.
    float ends = 1. - smoothstep(0.3, 2.4, abs(abs(p.y) - 9.2));
    float tracks = 1. - smoothstep(0.1, 0.6, abs(abs(mod(p.x + 1.525, 3.05) - 1.525) - 0.5));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.29, 0.19, 0.08), ends * tracks * clamp(relief + 0.3, 0., 0.65));
  #else
    float paint = smoothstep(0.45, 0.8, diffuseColor.b);
    diffuseColor.rgb *= clamp(1.0 + relief * (0.94 - paint * 0.53), 0.38, 1.65);
    diffuseColor.rgb *= vec3(1.) + growth * liveGrass * (1.0 - paint) * vec3(-0.72, 0.02, -0.32);
  #endif
`;

/** Build the outfield, square and match strip. Return a repaint function
 * which also updates the colour of the light reflected off the pitch. */
export function buildTurf(scene, light) {
  const loader = new THREE.TextureLoader();
  const load = (file) => {
    const tex = loader.load('./assets/ground/' + file);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    return tex;
  };
  // Intentionally read as data. The shader uses deviations from the mean
  // photograph, in sRGB units, to modulate the base material in linear RGB.
  const scan = load('grass.jpg'), normals = load('grass-normal.jpg');
  const liveGrass = { value: 0.35 };
  const layer = (kind, width, length, tileSize, strength, options) => {
    const mat = new THREE.MeshStandardMaterial({
      roughness: 0.94, normalMap: normals, normalScale: new THREE.Vector2(strength, strength),
      polygonOffset: kind > 0, polygonOffsetFactor: -kind, polygonOffsetUnits: -kind, ...options,
    });
    mat.defines = { SURFACE_KIND: kind };
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { turfScan: { value: scan }, tileSize: { value: tileSize }, liveGrass });
      shader.vertexShader = 'varying vec2 vField;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vField = (modelMatrix * vec4(position, 1.0)).xz;
        vNormalMapUv = vec2(vField.x, -vField.y) / ${tileSize.toFixed(2)};
      `);
      shader.fragmentShader = 'uniform sampler2D turfScan; uniform float tileSize, liveGrass; varying vec2 vField;\n'
        + shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + SURFACE);
    };
    mat.customProgramCacheKey = () => 'turf-' + kind;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, length), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = kind * 0.004;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mat;
  };
  layer(0, 840, 840, 3.7, 0.52, { color: 0x557c35 });
  layer(1, 27.45, 27, 2.95, 0.36, { map: paintSquare() });
  const canvas = document.createElement('canvas');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;
  const pitch = layer(2, PITCH.halfWidth * 2, PITCH_LEN, 2.3, 0.21, { map });
  return (cfg) => {
    light.clay.value.copy(paintPitch(canvas, cfg));
    liveGrass.value = cfg.grass / 100;
    pitch.roughness = 0.98 - 0.26 * cfg.hardness / 100 - 0.16 * cfg.moisture / 100;
    pitch.normalScale.setScalar(0.16 + 0.28 * liveGrass.value + 0.08 * cfg.wear / 100);
    map.needsUpdate = true;
  };
}
