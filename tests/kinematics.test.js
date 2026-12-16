// Physical events measured on the solved rig, independent of the render rate.
// See docs/kinematics.md for the reference studies and modelling choices.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, PITCH, simulate } from '../src/physics.js';
import { BODY, BONES, batterPose, bowlerPose, bowlerScale, frames, heldBall } from '../src/pose.js';

const diff = (a, b) => a.map((x, i) => x - b[i]);
const distance = (a, b) => Math.hypot(...diff(a, b));
const degrees = r => r * 180 / Math.PI;
const angle = (a, b, c) => {
  const u = diff(a, b), v = diff(c, b);
  return degrees(Math.acos(u.reduce((sum, x, i) => sum + x * v[i], 0) / Math.hypot(...u) / Math.hypot(...v)));
};
const knee = leg => angle(leg.hip, leg.knee, leg.ankle);
const at = t => bowlerPose([1.22, 0.45, 2.12], t);

// Detect the first frame with a flat foot after the bound.
function landing(side) {
  for (let i = -400; i < 0; i++) {
    if (at(i / 1000)[side].ankle[2] <= BODY.ankle + 1e-7) return i;
  }
  assert.fail(`${side} never landed`);
}

test('delivery stride has separate back-foot loading and front-foot bracing phases', () => {
  const back = landing('R'), front = landing('L');
  assert.ok(Math.abs(front - back - 192) <= 2 && Math.abs(front + 103) <= 2);
  const plant = at(front / 1000), land = at(back / 1000), release = at(0);
  const stride = plant.L.ankle[0] - land.R.ankle[0];
  assert.ok(stride > 1.38 && stride < 1.48);
  assert.ok(knee(land.R) > 138 && knee(land.R) < 152);
  assert.ok(knee(at(-0.21).R) < 120);
  assert.ok(knee(plant.L) > 159 && knee(plant.L) < 168);
  assert.ok(knee(release.L) > 161 && knee(release.L) < 171);
  let lowest = 180;
  for (let i = front; i < 75; i++) {
    const p = at(i / 1000);
    assert.ok(distance(p.L.ankle, plant.L.ankle) < 1e-7, `front foot moved at ${i} ms`);
    if (i <= 0) lowest = Math.min(lowest, knee(p.L));
  }
  assert.ok(lowest > 148 && lowest < 158 && lowest < knee(plant.L) - 6);
  for (let i = back; i < -170; i++) {
    // The heel rises while the forefoot stays fixed.
    assert.ok(distance(land.R.footPos, at(i / 1000).R.footPos) < 1e-7);
  }
});

test('the pelvis leads the shoulder turn and the arm stays extended through release', () => {
  const plant = at(-0.103);
  const yaw = axis => degrees(Math.atan2(axis[0], axis[1]));
  assert.ok(yaw(plant.shAx) - yaw(plant.hipAx) > 25);
  const pitch = p => degrees(Math.atan2(p.lean[0], p.lean[2]));
  const flexion = pitch(at(0)) - pitch(plant);
  assert.ok(flexion > 25 && flexion < 36);
  for (let i = -145; i <= 45; i++) {
    const { shoulder, elbow, hand } = at(i / 1000).R;
    assert.ok(angle(shoulder, elbow, hand) > 168);
  }
});

test('ball leaves the fingers with the simulated position and velocity in all three axes', () => {
  for (const [speedKmh, releaseHeight, length, line] of [
    [60, 2.5, 0, 80], [90, 1.7, 13, -50], [112, 2.2, 5, -20],
    [132, 2.15, 6.5, 20], [145, 1.95, 4, 0], [160, 2.15, 14, 60], [160, 2.5, 10, -60],
  ]) {
    const cfg = structuredClone(DEFAULTS);
    Object.assign(cfg.delivery, { speedKmh, releaseHeight, length, line });
    const { p, v } = simulate(cfg).main.samples[0];
    const scale = bowlerScale(releaseHeight);
    const local = a => a.map(x => x / scale);
    const ball = t => heldBall(bowlerPose(local(p), t, 0, local(v))).map(x => x * scale);
    assert.ok(distance(ball(0), p) < 1e-7);
    const dt = 0.00001;
    const incoming = diff(ball(0), ball(-dt)).map(x => x / dt);
    assert.ok(distance(incoming, v) < 0.04, `${speedKmh} km/h, got ${incoming}, expected ${v}`);
    let prev = ball(-0.12);
    for (let i = -119; i <= 0; i++) {
      const current = ball(i / 1000);
      assert.ok(distance(current, prev) * 1000 < Math.hypot(...v) * 1.03, 'overspeed before release');
      prev = current;
    }
  }
});

test('the wrist follows the forearm across the body without flipping', () => {
  const j = BONES.indexOf('handR');
  let last = frames(at(-0.54))[j];
  for (let i = -539; i <= 800; i++) {
    const current = frames(at(i / 1000))[j];
    for (const axis of ['x', 'y', 'z']) assert.ok(distance(last[axis], current[axis]) < 0.055, `at ${i} ms`);
    last = current;
  }
});

const crease = PITCH.length - PITCH.crease;
const drive = { release: 0, contact: 0.5, plane: crease - 0.99, shot: 'drive', kind: 'vertical', attack: true, bat: { y: 0.05, z: 0.42 } };

test('front foot settles later on the drive than the block and the pickup keeps moving', () => {
  for (const attack of [true, false]) {
    const plan = { ...drive, attack, shot: attack ? 'drive' : 'defend' };
    const strike = batterPose(plan, plan.contact);
    const plant = plan.contact - (attack ? 0.06 : 0.14);
    assert.ok(batterPose(plan, plant - 0.012).L.ankle[2] > BODY.ankle + 0.0005);
    for (let t = plant; t <= plan.contact + 0.1; t += 0.001) {
      assert.ok(distance(batterPose(plan, t).L.ankle, strike.L.ankle) < 1e-7);
    }
    assert.ok(Math.abs(crease + 0.24 - strike.R.footPos[0] - (attack ? 0.1 : 0.05)) < 0.005);
    assert.ok(strike.L.ankle[1] < plan.bat.y - 0.25);
    for (let t = 0.12; t < 0.4; t += 0.005) {
      const a = batterPose(plan, t).bat, b = batterPose(plan, t + 0.005).bat;
      assert.ok(distance(a.top, b.top) + distance(a.dir, b.dir) > 0.001);
    }
  }
});

test('high blocks, glances and leaves keep the handle clear of the shoulders', () => {
  for (const [shot, plane, y, z] of [
    ['defend', crease + 0.15, 0.16, 1.18], ['glance', crease + 0.15, -0.22, 0.9],
    ['leave', crease - 0.74, 0.94, 0.04], ['leave', crease + 0.15, 1, 0.7],
  ]) {
    const plan = { ...drive, shot, plane, attack: false, kind: shot === 'leave' ? 'none' : 'vertical', bat: { y, z } };
    let last = batterPose(plan, 0.2);
    for (let i = 201; i < 800; i++) {
      const p = batterPose(plan, i / 1000);
      assert.ok(distance(p.headC, last.headC) < 0.008);
      for (const s of ['L', 'R']) {
        assert.ok(distance(p[s].hand, p[s].shoulder) > 0.15, `${shot} at ${i} ms`);
        assert.ok(distance(p[s].elbow, last[s].elbow) < 0.012);
      }
      last = p;
    }
  }
});
