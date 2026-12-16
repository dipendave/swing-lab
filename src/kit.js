// Fit the cricket kit once in the model's bind pose. All graphics ride on
// the same skinned vertices as the fabric, including during a full twist.
import * as THREE from 'three';

const smooth = THREE.MathUtils.smoothstep;
const vec = (p) => new THREE.Vector3().fromArray(p);

function fitArms(arms, rig) {
  const p = arms.attributes.position;
  const point = new THREE.Vector3(), onAxis = new THREE.Vector3();
  for (const side of ['R', 'L']) {
    const shoulder = vec(rig['shoulder' + side]), elbow = vec(rig['elbow' + side]);
    const wrist = vec(rig['wrist' + side]);
    const upper = new THREE.Line3(shoulder, elbow), lower = new THREE.Line3(elbow, wrist);
    for (let i = 0; i < p.count; i++) {
      point.fromBufferAttribute(p, i);
      if (point.x * shoulder.x < 0) continue;
      const u = lower.closestPointToPointParameter(point, false);
      const arm = u < 0 ? upper : lower;
      arm.closestPointToPoint(point, true, onAxis);
      // Taper the hidden shoulder underneath the fabric. The shirt and
      // arm have different skinning weights near the collar.
      const inside = arm === upper ? 1 - smooth(upper.closestPointToPointParameter(point, false), 0.36, 0.68) : 0;
      const flex = 1 + 0.14 * (1 - smooth(u, 0.35, 0.89)) - 0.56 * inside;
      point.sub(onAxis).multiplyScalar(flex).add(onAxis);
      p.setXYZ(i, point.x, point.y, point.z);
    }
  }
}

// Shape the jaw, chin and bridge below the eyes, leaving the sockets, neck
// and hat fit unchanged. Share each head shape across the two teams.
function faceShape(body, jaw, chin, nose) {
  const shaped = body.clone();
  const p = shaped.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (z < 1.55 || z > 1.7) continue;
    const lower = smooth(z, 1.55, 1.59) * (1 - smooth(z, 1.61, 1.69)) * smooth(y, 0.015, 0.09);
    const tip = smooth(y, 0.145, 0.16) * smooth(z, 1.645, 1.665) * (1 - smooth(z, 1.67, 1.7));
    p.setXYZ(i, x * (1 + jaw * lower), y + nose * tip, z - chin * lower);
  }
  return shaped;
}

function tailor(suit, rig, build) {
  const kit = suit.clone();
  const { position: p, skinIndex, skinWeight } = kit.attributes;
  const shoulder = vec(rig.shoulderR), axis = vec(rig.elbowR).sub(shoulder).normalize();
  const point = new THREE.Vector3(), centre = new THREE.Vector3();
  const hem = 0.185;
  const cut = [], cloth = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    point.fromBufferAttribute(p, i);
    const sign = Math.sign(point.x);
    point.x = Math.abs(point.x);
    const bone = skinIndex.getX(i);
    const sleeve = bone >= 4 && bone <= 9;
    const along = centre.subVectors(point, shoulder).dot(axis);
    const width = smooth(point.z, 1.05, 1.36) * (1 - smooth(point.z, 1.47, 1.56));
    const shoulderPad = smooth(point.x, 0.06, 0.19) * width;
    if (sleeve && along > 0.06) {
      // Finish the sleeve in the plane normal to the upper arm, with a
      // stitched border. Collapse all triangles beyond the hem below.
      const depth = Math.min(along, hem);
      cut[i] = along > hem;
      centre.copy(shoulder).addScaledVector(axis, along);
      point.sub(centre).multiplyScalar(1 + 0.11 * smooth(depth, 0.06, hem));
      point.addScaledVector(axis, depth - along).add(centre);
      if (depth > 0.135) {
        skinIndex.setXYZW(i, sign < 0 ? 4 : 7, 0, 0, 0);
        skinWeight.setXYZW(i, 1, 0, 0, 0);
      }
      cloth[i * 2] = depth;
    }
    const torso = sleeve ? 1 - smooth(along, 0, 0.12) : 1;
    point.x += build * 0.02 * shoulderPad * torso;
    point.y *= 1 + width * torso * 0.13 * build;
    // A looser trouser leg around the thigh and calf, tapered at the boot.
    if (point.z < 0.94) {
      const leg = 0.215 - point.z * 0.102;
      const bulk = smooth(point.z, 0.11, 0.35) * (1 - smooth(point.z, 0.67, 0.94));
      point.x += (point.x - leg) * bulk * 0.12;
      point.y += (point.y - 0.018) * bulk * 0.12;
    }
    cloth[i * 2 + 1] = torso;
    p.setXYZ(i, sign * point.x, point.y, point.z);
  }
  const ix = kit.index.array, indices = [];
  const groups = kit.groups.slice();
  kit.clearGroups();
  for (const group of groups) {
    const start = indices.length;
    for (let i = group.start; i < group.start + group.count; i += 3) {
      if (cut[ix[i]] && cut[ix[i + 1]] && cut[ix[i + 2]]) continue;
      indices.push(ix[i], ix[i + 1], ix[i + 2]);
    }
    kit.addGroup(start, indices.length - start, group.materialIndex);
  }
  kit.setIndex(indices);
  kit.setAttribute('cloth', new THREE.BufferAttribute(cloth, 2));
  return kit;
}

// One atlas for the entire team. The badge and numbers are white masks so
// the material can dye them in the club colour without another texture.
function insignia() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 1024);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 214px "Arial Narrow", Arial, sans-serif';
  for (let i = 0; i < 15; i++) {
    g.fillText(String([17, 28, 9, 42, 6, 23, 55, 18, 2, 31, 14, 8, 33, 46, 12][i]), (i % 4) * 256 + 128, Math.floor(i / 4) * 256 + 138, 198);
  }
  g.translate(768, 768);
  g.beginPath(); g.moveTo(21, 36); g.lineTo(128, 12); g.lineTo(235, 36);
  g.bezierCurveTo(240, 166, 216, 199, 128, 242);
  g.bezierCurveTo(40, 199, 16, 166, 21, 36); g.fill();
  g.strokeStyle = '#000'; g.lineWidth = 7;
  g.beginPath(); g.arc(128, 117, 66, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.moveTo(91, 61); g.bezierCurveTo(162, 70, 96, 165, 165, 173); g.stroke();
  const map = new THREE.CanvasTexture(c);
  map.anisotropy = 4;
  return map;
}

function finish(mat, id, code, uniforms = {}) {
  mat.customProgramCacheKey = () => id;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const shirt = id === 'shirt';
    const vars = 'varying vec3 vRest;\n' + (shirt ? 'varying vec2 vCloth;\n' : '');
    shader.vertexShader = vars + (shirt ? 'attribute vec2 cloth;\n' : '') +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;\n' + (shirt ? 'vCloth = cloth;' : ''));
    shader.fragmentShader = vars + Object.values(uniforms).map(u => u.decl).join('\n') + '\n' +
      shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n{\n' + code + '\n}\n');
  };
  return mat;
}

const shirtPrint = /* glsl */ `
  vec3 clothBase = diffuseColor.rgb;
  float sleeve = vCloth.x, torso = vCloth.y;
  float x = abs(vRest.x), z = vRest.z;
  float edge = max(0.001, fwidth(z));
  float band = smoothstep(0.158, 0.161, sleeve);
  float piping = smoothstep(0.166, 0.168, sleeve) * (1. - smoothstep(0.171, 0.173, sleeve));
  // Shoulder piping follows the yoke onto both sleeves.
  float seam = abs(z + 0.53 * max(0., x - 0.16) - 1.492);
  float stripe = (1. - smoothstep(0.003, 0.004 + edge, seam)) * smoothstep(0.05, 0.12, x);
  float collar = smoothstep(1.476, 1.51, z) * (1. - smoothstep(0.077, 0.098, x));
  vec3 dye = mix(team, vec3(0.97, 0.61, 0.16), piping);
  float ink = max(max(band, stripe), collar);
  // Apply decals only to the trunk, never to the sleeves crossing it.
  if (torso > 0.9 && x < 0.175) {
    if (vRest.y < 0.0) {
      vec2 uv = vec2(vRest.x, z - 1.292) / vec2(0.313, 0.279) + 0.5;
      if (all(lessThan(abs(uv - 0.5), vec2(0.43)))) {
        vec2 cell = vec2(mod(playerIndex, 4.), 3. - floor(playerIndex / 4.));
        ink = max(ink, texture2D(badges, (cell + uv) * 0.25).r);
      }
    } else {
      vec2 uv = vec2(-vRest.x - 0.097, z - 1.371) / vec2(0.072, 0.079) + 0.5;
      if (all(lessThan(abs(uv - 0.5), vec2(0.455)))) {
        ink = max(ink, texture2D(badges, (vec2(3., 0.) + uv) * 0.25).r);
      }
      // Three slanted bars on the opposite chest.
      vec2 q = vec2(vRest.x - 0.098, z - 1.373);
      float slash = mod(q.x + q.y * 0.55, 0.014);
      if (abs(q.x + q.y * 0.55) < 0.02 && abs(q.y) < 0.014 + 0.33 * q.x && slash < 0.009) ink = 1.;
    }
  }
  diffuseColor.rgb = mix(clothBase, clothBase * dye, ink);
`;

const shoeTrim = /* glsl */ `
  float h = vRest.z;
  float y = vRest.y;
  float heel = 1. - smoothstep(-0.035, 0.018, y);
  float sole = 1. - smoothstep(0.013, 0.02, h);
  float stripe = abs(h - 0.039 - abs(y - 0.08) * 0.37);
  float trim = max(heel, (1. - smoothstep(0.005, 0.01, stripe)) * (1. - smoothstep(0.055, 0.075, abs(y - 0.065))));
  diffuseColor.rgb *= mix(vec3(1.), vec3(0.045, 0.115, 0.15), max(sole, trim));
`;

// Stubble on the jaw and temples, with a clear area around the lips.
const beard = /* glsl */ `
  float x = abs(vRest.x), y = vRest.y, z = vRest.z;
  float grain = fract(sin(dot(floor(vRest * 1200.), vec3(15.13, 8.37, 9.79))) * 1342.1);
  float jaw = 1. - smoothstep(1.6, 1.631, z - 0.5 * x);
  float temples = smoothstep(0.067, 0.077, x) * (1. - smoothstep(1.669, 1.711, z));
  float lip = 1. - smoothstep(0.0, 0.006, abs(z - 1.637 + x * 0.12));
  float hair = max(max(jaw, temples), lip * (1. - smoothstep(0.025, 0.04, x)));
  hair *= smoothstep(1.566, 1.596, z) * smoothstep(0.061, 0.102, y + x * 0.18);
  diffuseColor.rgb *= mix(vec3(1.), vec3(0.12, 0.14, 0.18), beardAmount * hair * (0.54 + grain * 0.31));
`;

export function cricketKit(geo, rig, materials) {
  fitArms(geo.arms, rig);
  geo.power = tailor(geo.suit, rig, 1.2);
  geo.lean = tailor(geo.suit, rig, 0.6);
  geo.squareJaw = faceShape(geo.body, 0.15, 0.005, 0.003);
  geo.longFace = faceShape(geo.body, -0.065, 0.011, 0.006);
  geo.fullFace = faceShape(geo.body, 0.11, -0.004, -0.005);
  const badges = insignia();
  const shirts = new Map();
  const skins = new Map();
  finish(materials.shoes, 'trainers', shoeTrim);
  return {
    shirt(index, batting) {
      if (!shirts.has(index)) {
        const team = new THREE.Color(batting ? 0x182b54 : 0x054537);
        const shirt = materials.whites.clone();
        shirt.color.set(batting ? 0xfffdf9 : 0xfaffff);
        shirts.set(index, finish(shirt, 'shirt', shirtPrint, {
          playerIndex: { value: index, decl: 'uniform float playerIndex;' },
          team: { value: team, decl: 'uniform vec3 team;' },
          badges: { value: badges, decl: 'uniform sampler2D badges;' },
        }));
      }
      return shirts.get(index);
    },
    face(tone, amount) {
      const key = tone + '-' + amount;
      if (!skins.has(key)) skins.set(key, finish(materials.skin[tone].clone(), 'beard', beard, {
        beardAmount: { value: amount, decl: 'uniform float beardAmount;' },
      }));
      return skins.get(key);
    },
  };
}
