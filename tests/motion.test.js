// Motion checks at sub-frame intervals, including the instant of a key change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BALL, PITCH, DEFAULTS, simulate } from '../src/physics.js';
import { BAT, BODY, BONES, CATCH_FINISH, batterPose, bowlerPose, fielderPose, frames, heldBall } from '../src/pose.js';
import { flightAfter, offStumps } from '../src/field.js';

const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const crease = PITCH.length - PITCH.crease;
const drive = { release: 0, contact: 0.5, plane: crease - 0.64, shot: 'drive', kind: 'vertical', attack: true, bat: { y: 0.1, z: 0.46 } };

test('drive carries the sweet spot forward through contact without a pause or reversal', () => {
  const spot = (t) => {
    const { top, dir } = batterPose(drive, t).bat;
    return top.map((v, i) => v + dir[i] * BAT.sweet);
  };
  const dt = 0.0001;
  const hit = spot(drive.contact), before = spot(drive.contact - dt), after = spot(drive.contact + dt);
  assert.ok(distance(hit, [drive.plane, drive.bat.y, drive.bat.z]) < 1e-8);
  assert.ok((before[0] - hit[0]) / dt > 8 && (hit[0] - after[0]) / dt > 8);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(before[i] + after[i] - 2 * hit[i]) / dt < 0.1);
  assert.ok(spot(drive.contact + 0.12)[0] < drive.plane - 0.5);
});

test('a low flick outside leg stump meets the ball near the toe without digging into the pitch', () => {
  const flick = { ...drive, shot: 'flick', bat: { y: -0.61, z: 0.095 } };
  const { top, dir } = batterPose(flick, flick.contact).bat;
  const along = (flick.bat.z - top[2]) / dir[2];
  assert.ok(along > BAT.sweet && along < BAT.length);
  assert.ok(Math.abs(top[0] + along * dir[0] - flick.plane) < 1e-8);
  assert.ok(Math.abs(top[1] + along * dir[1] - flick.bat.y) < 1e-8);
  assert.ok(top[2] + BAT.length * dir[2] > 0);
});

test('the grip clears the chest on the backlift and the blade stays square through the drive', () => {
  const lifted = batterPose(drive, 0.22);
  for (const arm of [lifted.L, lifted.R]) assert.ok(arm.hand[1] > lifted.chestC[1] + 0.12);
  let last = lifted.bat.edge;
  for (let i = 221; i < 900; i++) {
    const { edge, dir } = batterPose(drive, i / 1000).bat;
    assert.ok(Math.abs(Math.hypot(...edge) - 1) < 1e-9);
    assert.ok(Math.abs(edge.reduce((sum, v, j) => sum + v * dir[j], 0)) < 1e-9);
    assert.ok(distance(edge, last) < 0.05);
    last = edge;
  }
});

test('the front foot lifts and lands before contact and the helmet follows the ball down', () => {
  const p = batterPose(drive, 0.31);
  assert.ok(p.L.ankle[2] > BODY.ankle + 0.04);
  const low = batterPose(drive, 0.5, 0, [drive.plane, 0.1, 0.46]);
  const high = batterPose(drive, 0.5, 0, [drive.plane, 0.1, 1.75]);
  assert.ok(Math.abs(low.L.ankle[2] - BODY.ankle) < 1e-6);
  assert.ok(low.gaze[2] < high.gaze[2] - 0.3);
});

test('bowler gathers without a jump in either elbow, the ball or the pelvis', () => {
  const at = (t) => bowlerPose([1.22, 0.45, 2.12], t);
  for (const event of [-0.54, -0.44, -0.295, -0.103]) {
    const before = at(event - 0.00001), after = at(event + 0.00001);
    for (const joint of [p => p.L.elbow, p => p.R.elbow, p => p.hipC, heldBall]) {
      assert.ok(distance(joint(before), joint(after)) < 0.001);
    }
  }
});

test('the ball stays in the palm through the run and gather, then rolls out at release', () => {
  const release = [1.22, 0.45, 2.12];
  for (let i = -260; i <= -4; i++) {
    const p = bowlerPose(release, i / 100);
    const hand = frames(p)[BONES.indexOf('handR')];
    const offset = heldBall(p).map((v, j) => v - hand.o[j]);
    const local = [hand.x, hand.y, hand.z].map(axis => axis.reduce((s, v, j) => s + v * offset[j], 0));
    assert.ok(distance(local, [-0.049, 0.042, 0.018]) < 1e-8);
  }
  assert.ok(distance(heldBall(bowlerPose(release, 0)), release) < 1e-8);
});

test('bowler gathers the hands, drives the front knee and kicks through from a braced leg', () => {
  const at = (t) => bowlerPose([1.22, 0.45, 2.12], t);
  const gather = at(-0.44), leap = at(-0.25), delivery = at(0), follow = at(0.2);
  assert.ok(distance(gather.L.hand, gather.R.hand) < 0.18);
  assert.ok(leap.L.knee[2] > leap.hipC[2] - 0.1);
  assert.ok(distance(at(-0.1).L.ankle, delivery.L.ankle) < 0.001);
  assert.ok(delivery.R.ankle[2] > 0.45 && delivery.R.ankle[0] < delivery.hipC[0] - 0.35);
  assert.ok(follow.R.ankle[0] > follow.hipC[0] && follow.R.ankle[2] < 0.1);
});

test('after missing a drive the batter steps through, lowers the bat and looks behind', () => {
  const missed = { ...drive, beaten: true };
  const hit = batterPose(missed, 0.5), high = batterPose(missed, 0.84), end = batterPose(missed, 1.48);
  assert.ok(high.bat.top[2] > end.bat.top[2] + 0.45);
  assert.ok(distance(hit.L.ankle, end.L.ankle) < 0.001);
  assert.ok(end.R.ankle[0] < hit.R.ankle[0] - 0.14);
  assert.ok(hit.gaze[0] < 0 && end.gaze[0] > 0.6);
});

test('the wrists and head turn continuously through a drive, cut and pull', () => {
  for (const shot of ['drive', 'cut', 'pull']) {
    const plan = { ...drive, beaten: true };
    if (shot !== 'drive') Object.assign(plan, { shot, plane: crease + 0.03, kind: 'horizontal', bat: { y: 0.12, z: 1.1 } });
    let last = frames(batterPose(plan, 0.3));
    for (let i = 301; i <= 1480; i++) {
      const current = frames(batterPose(plan, i / 1000));
      for (const bone of ['handL', 'handR', 'head']) {
        const j = BONES.indexOf(bone);
        assert.ok(distance(last[j].z, current[j].z) < 0.06, `${shot} ${bone} at ${i} ms`);
      }
      last = current;
    }
  }
});

test('a planned catch does not skip the walk-in and a chase starts from the ready pose', () => {
  const take = { start: 0.5, time: 1, point: [0.3, 0.4, 1] };
  for (const kind of ['keeper', 'close', 'deep', 'ring']) {
    assert.deepEqual(fielderPose(kind, take, -1.4), fielderPose(kind, null, -1.4));
    const chase = { start: 0.5, chase: [3, -10] };
    const a = fielderPose(kind, chase, 0.72), b = fielderPose(kind, chase, 0.72001);
    for (const [x, y] of [[a.hipC, b.hipC], [a.L.hand, b.L.hand], [a.L.knee, b.L.knee]]) {
      assert.ok(distance(x, y) < 0.001);
    }
  }
});

test('the keeper rises with the bounce, receives the ball and gives with the catch', () => {
  const plan = { start: 0.5, time: 1.04, point: [0.4, 0.4, 0.8] };
  const at = t => fielderPose('keeper', plan, t, { ball: [0.4, Math.max(0.4, 26 - t * 25), 0.8] });
  const held = p => p.L.hand.map((v, i) => (v + p.R.hand[i]) / 2);
  assert.ok(at(0.59).hipC[2] > at(0.15).hipC[2] + 0.1);
  const take = at(plan.time), secure = at(plan.time + CATCH_FINISH);
  assert.ok(distance(held(take), plan.point) < 1e-8);
  assert.ok(distance(held(secure), secure.chestC) < distance(held(take), take.chestC));
  for (const side of ['L', 'R']) assert.ok(distance(take[side].ankle, secure[side].ankle) < 0.001);
  assert.deepEqual(at(plan.time), take);
});

test('after the bat the seam rotates continuously and rolling follows the distance travelled', () => {
  const sim = simulate(DEFAULTS);
  const contact = sim.main.samples.find(s => s.p[0] >= crease);
  const outcome = { contact, result: { how: 'hit', runs: 4 }, legal: true, shot: 'drive', quality: 'middle' };
  const flight = flightAfter(sim, outcome, 'slips', () => 0.5);
  let rolling = 0;
  for (let i = 1; i < flight.samples.length; i++) {
    const a = flight.samples[i - 1], b = flight.samples[i];
    if (!b.after) continue;
    assert.ok(Math.abs(Math.hypot(...b.q) - 1) < 1e-9);
    const cosHalf = a.q.reduce((v, x, j) => v + x * b.q[j], 0);
    assert.ok(cosHalf > 0 && cosHalf < 1, 'shortest-arc playback has the right rotation');
    if (a.p[2] === BALL.radius && b.p[2] === BALL.radius && b.v[2] === 0) {
      assert.ok(Math.abs(2 * Math.acos(cosHalf) * BALL.radius - distance(a.p, b.p)) < 1e-8);
      rolling++;
    }
  }
  assert.ok(rolling > 10);
});

test('a wicket ricochet starts at impact, stays above the surface and scrubs deterministically', () => {
  const p = [PITCH.length, -0.07, 0.39], v = [30, 0, 1];
  assert.deepEqual(offStumps(p, v, 0), p);
  const last = offStumps(p, v, 0.95);
  for (let i = 0; i <= 950; i++) {
    const point = offStumps(p, v, i / 1000);
    assert.ok(point.every(Number.isFinite) && point[2] >= BALL.radius - 1e-9);
  }
  assert.ok(last[0] > p[0] && last[1] < p[1]);
  assert.deepEqual(offStumps(p, v, 0.95), last);
});
