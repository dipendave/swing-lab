// Stadium architecture in metres. Concentric banks use continuous UVs and
// repeated structural members share one instanced draw per finish.
import * as THREE from 'three';

const TAU = Math.PI * 2;
function canvasMap(width, height, repeats, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  paint(canvas.getContext('2d'), width, height);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.repeat.x = repeats;
  map.anisotropy = 8;
  return map;
}

function crowd() {
  return canvasMap(4096, 512, 5, (g, w, h) => {
    let seed = 41;
    const rnd = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296;
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const shirts = ['#e4e3da', '#b4cdec', '#fff8ee', '#224570', '#ad4438', '#e3ac41', '#185a84', '#749abc',
      '#fff7e0', '#2b323c', '#70827c', '#267b78', '#fff', '#afb8ca', '#3d638f', '#8895ae', '#982d35'];
    const skin = ['#f4c49d', '#c08458', '#794937', '#e3ac8e', '#c3855d', '#674337'];
    g.fillStyle = '#142330'; g.fillRect(0, 0, w, h);
    for (let row = 0; row < 16; row++) {
      const y = row * 32;
      for (let bay = 0; bay < 8; bay++) {
        const x = bay * 512;
        const tunnel = row < 5 && bay % 2 === 0;
        const aisle = tunnel ? 62 : 25;
        g.fillStyle = tunnel ? '#101821' : '#aeaaa0';
        g.fillRect(x, y, aisle, 32);
        if (!tunnel) {
          for (const dy of [0, 16]) {
            g.fillStyle = '#6c7173'; g.fillRect(x, y + dy, aisle, 11);
          }
        }
        for (let seat = x + aisle + 5; seat < x + 504; seat += 20) {
          const sx = seat - 4 + rnd() * 8, sy = y - 5 + rnd() * 12;
          g.fillStyle = '#226181'; g.fillRect(seat, y + 10, 17, 17);
          g.fillStyle = '#143648'; g.fillRect(seat, y + 13, 17, 15);
          if (rnd() < 0.1) continue;
          const shirt = pick(shirts);
          g.save();
          g.translate(sx + 7, sy + 21);
          g.rotate(rnd() * 0.6 - 0.3);
          g.scale(0.64 + rnd() * 0.41, 1.06 + rnd() * 0.42);
          g.translate(-sx - 7, -sy - 21);
          g.globalAlpha = 0.54 + 0.46 * rnd();
          g.fillStyle = shirt;
          g.beginPath(); g.ellipse(sx + 7, sy + 21, 10, 14, 0, 0, TAU); g.fill();
          g.fillStyle = 'rgba(3,11,24,.32)'; g.fillRect(sx + 8, sy + 12, 6, 18);
          g.fillStyle = pick(skin);
          g.beginPath(); g.ellipse(sx + 7, sy + 5, 4.0, 6, 0, 0, TAU); g.fill();
          g.fillRect(sx - 2, sy + 18, 4, 9);
          g.fillRect(sx + 12, sy + 17, 4, 10);
          const cap = rnd() < 0.37;
          g.fillStyle = cap ? pick(shirts) : '#302523';
          g.beginPath(); g.ellipse(sx + 7, sy + 3, cap ? 6.8 : 5, 3.4, 0, 0, TAU); g.fill();
          g.fillStyle = 'rgba(8,16,26,.52)'; g.fillRect(sx, sy + 25, 14, 6);
          g.restore();
        }
      }
    }
    // Roof shadow and the darker back of the gallery.
    const shade = g.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, 'rgba(5,13,22,0.72)');
    shade.addColorStop(0.48, 'rgba(8,17,25,0.22)');
    shade.addColorStop(1, 'rgba(12,21,26,0.05)');
    g.fillStyle = shade; g.fillRect(0, 0, w, h);
  });
}

function perimeter() {
  return canvasMap(2048, 112, 22, (g, w, h) => {
    g.fillStyle = '#103b38'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e4dfc9'; g.fillRect(0, 0, 1024, h);
    g.font = 'bold 68px Georgia'; g.textAlign = 'center';
    for (const x of [512, 1536]) {
      g.fillStyle = x === 512 ? '#122e2b' : '#fff6db';
      g.fillText('S W I N G   L A B', x, 80);
      for (const side of [-1, 1]) {
        g.beginPath(); g.arc(x + side * 395, 56, 28, 0, TAU); g.fill();
        g.strokeStyle = x === 512 ? '#fff6db' : '#163938'; g.lineWidth = 3;
        g.beginPath(); g.arc(x + side * 395 + 30, 56, 33, 2.2, 4.1); g.stroke();
      }
    }
  });
}

/** Add the two galleries, glazed boxes, boundary, masts and sightscreens. */
export function buildStadium(scene) {
  const group = new THREE.Group();
  group.name = 'Grandstand';
  scene.add(group);
  const paint = (color, roughness = 0.84, map = null) => new THREE.MeshStandardMaterial({
    color, roughness, map, side: THREE.DoubleSide,
  });
  const silver = paint(0xc5ced1, 0.55), dark = paint(0x26343e), trim = paint(0xf3f1e6);
  const concrete = paint(0x879190), green = paint(0x145454);
  const glass = paint(0xffffff, 0.22, canvasMap(1024, 128, 10, (g, w, h) => {
    const tint = g.createLinearGradient(0, 0, 0, h);
    tint.addColorStop(0, '#132430'); tint.addColorStop(0.65, '#536475'); tint.addColorStop(1, '#202c32');
    g.fillStyle = tint; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 32; i++) {
      g.fillStyle = i % 7 < 3 ? '#26333980' : '#13314030'; g.fillRect(i * 32, 0, 32, h);
      g.fillStyle = '#b2c3d280'; g.fillRect(i * 32, 0, 1.6, h);
      if (i % 3) { g.fillStyle = '#ffebbc'; g.fillRect(i * 32 + 3, 21, 21, 3); }
    }
    g.fillStyle = '#162b37'; g.fillRect(0, 88, w, 4);
  }));
  const add = (geometry, material, height) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = height;
    group.add(mesh);
    return mesh;
  };
  const bank = (r0, y0, r1, y1, material) => {
    const geo = new THREE.CylinderGeometry(r1, r0, y1 - y0, 160, 1, true);
    // The audience and the signs face the pitch.
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    return add(geo, material, (y0 + y1) / 2);
  };
  const rope = add(new THREE.TorusGeometry(68, 0.075, 8, 256), trim, 0.074);
  rope.rotation.x = Math.PI / 2;
  bank(73, 0, 73, 1.11, paint(0xffffff, 0.74, perimeter()));
  bank(73, 1.11, 73, 1.19, trim);
  bank(75, 0, 75, 1.8, dark);
  bank(75, 1.8, 75, 1.94, silver);
  const fans = crowd();
  bank(75, 1.94, 87, 8.6, paint(0xffffff, 1, fans));
  bank(87, 8.6, 87, 9.9, dark);
  bank(85, 9.15, 87, 9.2, concrete);
  bank(85, 9.15, 85, 9.92, green);
  bank(85, 9.92, 85, 10.05, trim);
  bank(86.5, 10, 86.5, 12.65, glass);
  bank(84, 12.5, 87, 12.65, dark);
  bank(84, 12.5, 84, 13.5, concrete);
  bank(84, 13.5, 84, 13.72, trim);
  bank(84, 13.72, 97, 21.7, paint(0xb4bcc4, 1, fans)).rotation.y = Math.PI / 32;
  bank(97, 21.7, 97, 23.8, dark);

  const batches = new Map();
  const beam = (a, b, width, depth, material) => {
    const along = b.clone().sub(a);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize());
    const tr = new THREE.Matrix4().compose(a.clone().lerp(b, 0.5), q, new THREE.Vector3(width, along.length(), depth));
    if (!batches.has(material)) batches.set(material, []);
    batches.get(material).push(tr);
  };
  const radial = (angle, r, y, x = 0) => new THREE.Vector3(r * Math.sin(angle) + x * Math.cos(angle), y, r * Math.cos(angle) - x * Math.sin(angle));
  const roof = [], faces = [];
  for (let i = 0; i < 160; i++) {
    const a = i * TAU / 160, b = (i + 1) * TAU / 160;
    const point = (angle, front) => radial(angle, front ? 81 - 1.6 * Math.cos(8 * angle) : 99,
      (front ? 24.6 : 23.3) + (front ? 1.05 : 0.42) * Math.cos(8 * angle));
    const p = point(a, true), q = point(b, true), r = point(a, false), s = point(b, false);
    const start = roof.length / 3;
    for (const pt of [p, q, r, s]) roof.push(...pt.toArray());
    faces.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
    beam(p, q, 0.38, 0.38, trim);
    const truss = p.clone().add(new THREE.Vector3(0, -0.96, 0));
    beam(truss, q.clone().add(new THREE.Vector3(0, -0.96, 0)), 0.11, 0.11, silver);
    beam(i % 2 ? p : q, i % 2 ? q.clone().add(new THREE.Vector3(0, -0.96, 0)) : truss, 0.1, 0.1, dark);
    beam(truss, r, 0.16, 0.16, dark);
    beam(p, r, 0.25, 0.25, silver);
    beam(radial(a, 84, 13.65), radial(a, 84, 14.46), 0.085, 0.085, silver);
    beam(radial(a, 84, 14.46), radial(b, 84, 14.46), 0.085, 0.085, silver);
    beam(radial(a, 86.25, 10), radial(a, 86.25, 12.6), 0.16, 0.16, silver);
    if (i % 5 === 0) {
      const top = radial(a, 95, 31.5 + Math.cos(8 * a));
      beam(radial(a, 95, 20.7), top, 0.35, 0.35, trim);
      beam(top, p, 0.115, 0.115, silver);
      beam(top, r, 0.14, 0.14, silver);
      beam(radial(a, 86, 10), radial(a, 86, 12.5), 0.46, 0.46, concrete);
    }
  }
  const canopy = new THREE.BufferGeometry();
  canopy.setAttribute('position', new THREE.Float32BufferAttribute(roof, 3));
  canopy.setIndex(faces);
  canopy.computeVertexNormals();
  add(canopy, paint(0xd8dcdb, 0.66), 0);

  // Daylight reflecting off banks of unlit floodlights.
  const lamp = paint(0xe7edf2, 0.27);
  lamp.emissive.setRGB(0.25, 0.27, 0.28);
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6 + 0.17;
    const pt = (x, y, r = 101) => radial(a, r, y, x);
    for (const side of [-1, 1]) {
      beam(pt(side * 1.4, 21), pt(side * 0.6, 39), 0.34, 0.34, silver);
      beam(pt(side * 0.7, 34), pt(side * 4.9, 37.5), 0.26, 0.26, dark);
    }
    for (let row = 0; row < 5; row++) {
      const y = 37.5 + row * 0.81;
      beam(pt(-5.6, y), pt(5.6, y), 0.85, 0.85, dark);
      for (let k = -6; k <= 6; k++) beam(pt(k * 0.84, y - 0.31, 100.55), pt(k * 0.84, y + 0.31, 100.55), 0.66, 0.18, lamp);
    }
  }
  for (const z of [-71.5, 71.5]) {
    const pt = (x, y) => new THREE.Vector3(x, y, z);
    for (let i = 0; i < 32; i++) beam(pt(-5.7, 0.34 + i * 0.19), pt(5.7, 0.34 + i * 0.19), 0.19, 0.22, trim);
    for (const x of [-5.8, 5.8]) beam(pt(x, 0), pt(x, 6.45), 0.18, 0.32, dark);
  }
  const box = new THREE.BoxGeometry();
  for (const [mat, matrices] of batches) {
    const parts = new THREE.InstancedMesh(box, mat, matrices.length);
    matrices.forEach((m, i) => parts.setMatrixAt(i, m));
    group.add(parts);
  }
}
