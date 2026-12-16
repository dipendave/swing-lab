// Where every joint of a cricketer is. Pure geometry: no graphics, no browser.
//
// Axes are the pitch's: x toward the batter's end, y toward the off side, z up,
// in metres. A figure "faces" +y with its left side toward -x, which is how a
// right-handed batter stands, so the batter's left side is the front side.
//
// A batter reaches for a constrained grip. A bowler drives the arms from
// the body and planted feet. Both use the same fixed-length limb solver.
import { PITCH } from './physics.js';

const CREASE = PITCH.length - PITCH.crease;
const D2R = Math.PI / 180;
const UP = [0, 0, 1];

/**
 * Bone lengths, metres: those of the model in assets/figure, which stands
 * 1.82 m in its boots. tests/figure.test.js holds the two to each other.
 */
export const BODY = {
  thigh: 0.434, shin: 0.454, ankle: 0.092, // hip to knee, knee to ankle, ankle above the sole
  ballOfFoot: 0.14, // ankle to the ball of the foot, along the sole
  spine: 0.48, // hip joints up to the shoulder line
  hipHalf: 0.113, shoulderHalf: 0.194,
  upperArm: 0.262, foreArm: 0.337, // forearm measured to the middle of the palm
  head: 0.252, headFwd: 0.025, // shoulder line to the centre of the head, and how far forward it is carried
};
export const BAT = { length: 0.86, sweet: 0.62, topHand: 0.06, bottomHand: 0.17 };
export const BONES = ['pelvis', 'waist', 'chest', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];

// ------------------------------------------------------------------- vectors
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, k) => a + (b - a) * k;
const ease = (k) => { const t = clamp(k, 0, 1); return t * t * (3 - 2 * t); };
// any direction square to d
const anyPerp = (d) => unit(cross(d, Math.abs(d[2]) < 0.9 ? UP : [1, 0, 0]));
// the part of v that is square to the unit vector d
const perpPart = (v, d) => sub(v, mul(d, dot(v, d)));

/** Turn unit direction a toward unit direction b by fraction k, along the great circle. */
export function swing(a, b, k) {
  const c = clamp(dot(a, b), -1, 1);
  if (c > 0.9999) return unit(mix(a, b, k));
  let axis;
  if (c < -0.9999) axis = anyPerp(a);
  else axis = unit(cross(a, b));
  const ang = Math.acos(c) * k;
  // Rodrigues: a is square to the axis
  return unit(add(mul(a, Math.cos(ang)), mul(cross(axis, a), Math.sin(ang))));
}

// the joint of a two-bone limb (knee, elbow): bones l1 and l2 from `from` to
// `to`, bending toward `pole`. Also returns the normal of the plane it bends in.
function hinge(from, to, l1, l2, pole, margin = 0.004) {
  const d = sub(to, from);
  // no nearer than the two bones can fold, no farther than they can reach
  const dist = clamp(len(d), Math.max(0.06, Math.abs(l1 - l2) + 0.02), l1 + l2 - margin);
  const dir = len(d) > 1e-6 ? unit(d) : [0, 0, -1];
  const along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  let p = perpPart(pole, dir);
  p = len(p) > 1e-4 ? unit(p) : anyPerp(dir);
  const mid = add(add(from, mul(dir, along)), mul(p, out));
  return { mid, end: add(from, mul(dir, dist)), normal: unit(cross(dir, p)) };
}

// where the ankle is for a foot whose ball stays on the ground while the heel
// lifts by `lift` radians, and which way the sole then points
function footOf(f) {
  const B = BODY, th = f.lift || 0, c = Math.cos(th), s = Math.sin(th);
  const t = unit([f.toe[0], f.toe[1], 0]);
  const g = f.ground || 0;
  const along = B.ballOfFoot * (1 - c) + B.ankle * s;
  return {
    ankle: [f.pos[0] + t[0] * along, f.pos[1] + t[1] * along, g + B.ballOfFoot * s + B.ankle * c],
    dir: unit([t[0] * c, t[1] * c, -s]),
  };
}

// The trunk between the hips and the shoulder line, and the head on top of it.
// The spine curves: the pelvis tilts less than the chest. The head is carried a
// little forward of the shoulders and kept more level than the chest.
function trunk(hipC, chestC, lean, shAx) {
  const B = BODY;
  const t0 = unit(mix(lean, UP, 0.35));
  const t1 = unit(sub(mul(lean, 2 * dot(lean, t0)), t0));
  const waistC = add(mul(add(hipC, chestC), 0.5), mul(sub(t0, t1), B.spine / 8));
  const front = unit(cross(shAx, t1));
  const headUp = unit(mix(t1, UP, 0.65));
  const headC = add(add(chestC, mul(t1, B.head * 0.78)), add(mul(UP, B.head * 0.2), mul(front, B.headFwd)));
  return { t0, t1, waistC, front, headUp, headC };
}

/**
 * Solve a whole body.
 *   spec.hipC      midpoint of the hip joints
 *   spec.lean      direction from the hips to the shoulder line
 *   spec.hipAx     direction from the right hip to the left hip
 *   spec.shAx      direction from the right shoulder to the left shoulder
 *   spec.feet      { L, R }: { pos: [x, y], toe: [x, y], lift, ground }
 *   spec.hands     { L, R }: where each hand should be
 *   spec.poles     { kneeL, kneeR, elbowL, elbowR }: which way each joint bends
 *   spec.gazeAt    the point the eyes are on
 *   spec.handHint  { L, R }: a direction each palm wraps around (the bat handle)
 *   spec.freeArms  let the hands follow the shoulders without shifting the torso
 * Returns every joint, plus what frames() needs to orient the bones.
 */
export function solve(spec) {
  const B = BODY;
  const maxLeg = B.thigh + B.shin - 0.006;
  const maxArm = B.upperArm + B.foreArm - 0.012;
  const minArm = Math.abs(B.upperArm - B.foreArm) + 0.035;
  let hipC = spec.hipC.slice();
  let lean = unit(spec.lean);
  const hipAx = unit(spec.hipAx), shAx = unit(spec.shAx);
  const feet = { L: { ...spec.feet.L, pos: spec.feet.L.pos.slice() }, R: { ...spec.feet.R, pos: spec.feet.R.pos.slice() } };
  const side = (s) => (s === 'L' ? 1 : -1);

  // hips no higher than the legs allow
  const settle = () => {
    const top = Math.min(footOf(feet.L).ankle[2], footOf(feet.R).ankle[2]) + maxLeg;
    if (hipC[2] > top) hipC[2] = top;
  };
  settle();

  // lean and shift until both hands are where their arms can put them
  // A bowler drives the hands from the shoulders. Only a held implement
  // or an external hand target should pull the whole body off its path.
  for (let i = 0; !spec.freeArms && i < 6; i++) {
    const chest = add(hipC, mul(lean, B.spine));
    let push = [0, 0, 0], n = 0;
    for (const s of ['L', 'R']) {
      const h = spec.hands[s];
      if (!h) continue;
      const d = sub(h, add(chest, mul(shAx, side(s) * B.shoulderHalf)));
      // too far to reach, or nearer than a folded arm lets the hand come
      const ex = len(d) > maxArm ? len(d) - maxArm : len(d) < minArm ? len(d) - minArm : 0;
      if (ex) { push = add(push, mul(unit(d), ex)); n++; }
    }
    if (!n) break;
    push = mul(push, 1 / n);
    const want = add(chest, push);
    hipC = [hipC[0] + push[0] * 0.4, hipC[1] + push[1] * 0.4, hipC[2] + push[2] * (push[2] < 0 ? 0.6 : 0.4)];
    settle();
    lean = unit(sub(want, hipC));
    if (lean[2] < 0.3) {
      const h = Math.hypot(lean[0], lean[1]) || 1, k = Math.sqrt(1 - 0.09) / h;
      lean = [lean[0] * k, lean[1] * k, 0.3];
    }
  }
  const chestC = add(hipC, mul(lean, B.spine));

  const { t0, t1, waistC, front, headUp, headC } = trunk(hipC, chestC, lean, shAx);

  const out = { hipC, chestC, waistC, lean, t0, t1, hipAx, shAx, L: {}, R: {}, bat: spec.bat || null };

  for (const s of ['L', 'R']) {
    const o = out[s];
    // leg: drag the foot in if it is out of reach
    o.hip = add(hipC, mul(hipAx, side(s) * B.hipHalf));
    let ft = footOf(feet[s]);
    const dz = ft.ankle[2] - o.hip[2];
    const reach = Math.sqrt(Math.max(0.01, maxLeg * maxLeg - dz * dz));
    const hx = ft.ankle[0] - o.hip[0], hy = ft.ankle[1] - o.hip[1], h = Math.hypot(hx, hy);
    if (h > reach) {
      feet[s].pos[0] -= (hx / h) * (h - reach);
      feet[s].pos[1] -= (hy / h) * (h - reach);
      ft = footOf(feet[s]);
    }
    const knee = hinge(o.hip, ft.ankle, B.thigh, B.shin, spec.poles[`knee${s}`]);
    o.knee = knee.mid; o.ankle = knee.end; o.legN = knee.normal; o.footDir = ft.dir;
    o.footPos = feet[s].pos.slice();

    // arm
    o.shoulder = add(chestC, mul(shAx, side(s) * B.shoulderHalf));
    const target = spec.hands[s] || add(o.shoulder, [0, 0, -(B.upperArm + B.foreArm) * 0.97]);
    const elbow = hinge(o.shoulder, target, B.upperArm, B.foreArm, spec.poles[`elbow${s}`], spec.freeArms ? 0.001 : 0.004);
    o.elbow = elbow.mid; o.hand = elbow.end; o.armN = elbow.normal;
    o.handHint = (spec.handHint && spec.handHint[s]) || UP;
  }

  out.headUp = headUp;
  out.headC = headC;
  const g = unit(sub(spec.gazeAt || add(headC, front), headC));
  // The eyes lead the chin. Tilt the entire head frame so the helmet follows
  // the ball down. Ease back to neutral for targets directly behind the neck.
  const forward = unit(perpPart(front, headUp)), left = cross(headUp, forward);
  const gf = dot(g, forward), gl = dot(g, left);
  // At the feet there is almost no horizontal bearing. Ease out the turn
  // continuously as the target passes under the chin or behind the head.
  const bearing = Math.hypot(Math.max(0, gf), gl);
  const yaw = clamp(Math.atan2(gl, gf), -80 * D2R, 80 * D2R) * ease(bearing / 0.45);
  const pitch = 0.76 * Math.asin(clamp(dot(g, headUp), -0.8, 0.64));
  const level = add(mul(forward, Math.cos(yaw)), mul(left, Math.sin(yaw)));
  out.gaze = add(mul(level, Math.cos(pitch)), mul(headUp, Math.sin(pitch)));
  out.headUp = sub(mul(headUp, Math.cos(pitch)), mul(level, Math.sin(pitch)));
  return out;
}

// a bone's frame: origin o, y along the bone, z toward `hint`, x = y cross z
function frame(o, y, hint) {
  let x = cross(y, hint);
  x = len(x) > 1e-4 ? unit(x) : anyPerp(y);
  return { o, x, y, z: cross(x, y) };
}
const limbFrame = (o, to, n) => { const y = unit(sub(to, o)); return { o, x: n, y, z: cross(n, y) }; };

/** One frame { o, x, y, z } per entry of BONES for a solved pose. */
export function frames(p) {
  const f = [];
  f.push(frame(p.hipC, p.t0, cross(p.hipAx, p.t0)));
  f.push(frame(p.waistC, p.lean, cross(unit(add(p.hipAx, p.shAx)), p.lean)));
  f.push(frame(p.chestC, p.t1, cross(p.shAx, p.t1)));
  f.push(frame(p.headC, p.headUp, p.gaze));
  for (const s of ['L', 'R']) {
    const o = p[s];
    f.push(limbFrame(o.shoulder, o.elbow, o.armN));
    f.push(limbFrame(o.elbow, o.hand, o.armN));
    f.push(frame(o.hand, unit(sub(o.hand, o.elbow)), o.handHint));
  }
  for (const s of ['L', 'R']) {
    const o = p[s];
    f.push(limbFrame(o.hip, o.knee, o.legN));
    f.push(limbFrame(o.knee, o.ankle, o.legN));
    f.push(frame(o.ankle, o.footDir, UP));
  }
  return f;
}

/**
 * The pose a modelled body was made in, from where its joints are:
 *   J.hipL, kneeL, ankleL, toeL, shoulderL, elbowL, wristL, knuckleL (middle
 *   finger), indexL, littleL, and the same with R
 * in the figure's own axes. frames() of the result are the frames the mesh is
 * bound to, so that a solved pose which puts every joint back where the model
 * has it leaves the mesh exactly as it was made.
 */
export function bindPose(J) {
  const half = (a, b) => mul(add(a, b), 0.5);
  const hipC = half(J.hipL, J.hipR), chestC = half(J.shoulderL, J.shoulderR);
  const lean = unit(sub(chestC, hipC));
  const hipAx = unit(sub(J.hipL, J.hipR)), shAx = unit(sub(J.shoulderL, J.shoulderR));
  const { t0, t1, waistC, front, headUp, headC } = trunk(hipC, chestC, lean, shAx);
  const p = { hipC, chestC, waistC, lean, t0, t1, hipAx, shAx, headUp, headC, gaze: unit(perpPart(front, headUp)), L: {}, R: {}, bat: null };
  for (const s of ['L', 'R']) {
    const o = p[s];
    o.hip = J[`hip${s}`]; o.knee = J[`knee${s}`]; o.ankle = J[`ankle${s}`];
    // the plane a limb bends in, as hinge() would report it
    const bend = (from, mid, to, pole) => {
      const n = cross(sub(to, from), sub(mid, from));
      return len(n) > 1e-5 ? unit(n) : unit(cross(sub(to, from), pole));
    };
    o.legN = bend(o.hip, o.knee, o.ankle, [0, 1, 0]);
    const toe = sub(J[`toe${s}`], o.ankle);
    o.footDir = unit([toe[0], toe[1], 0]);
    o.footPos = [o.ankle[0], o.ankle[1]];
    o.shoulder = J[`shoulder${s}`]; o.elbow = J[`elbow${s}`];
    o.hand = half(J[`wrist${s}`], J[`knuckle${s}`]);
    o.armN = bend(o.shoulder, o.elbow, o.hand, [0, -1, 0]);
    // the line a gripped handle would take through the hand, toward the thumb
    o.handHint = unit(sub(J[`index${s}`], J[`little${s}`]));
  }
  return p;
}

/** Standing upright, arms a little out from the sides: the pose the body is modelled in. */
export function restPose() {
  const B = BODY;
  const sh = (s) => [-s * B.shoulderHalf, 0, B.thigh + B.shin + B.ankle + B.spine];
  const hang = (s) => add(sh(s), mul(unit([-s * 0.3, 0.04, -1]), (B.upperArm + B.foreArm) * 0.97));
  return solve({
    hipC: [0, 0, B.thigh + B.shin + B.ankle - 0.004],
    lean: UP, hipAx: [-1, 0, 0], shAx: [-1, 0, 0],
    feet: { L: { pos: [-B.hipHalf, 0], toe: [0, 1] }, R: { pos: [B.hipHalf, 0], toe: [0, 1] } },
    hands: { L: hang(1), R: hang(-1) },
    poles: { kneeL: [0, 1, 0], kneeR: [0, 1, 0], elbowL: [0, -1, 0], elbowR: [0, -1, 0] },
    gazeAt: [0, 10, 1.7],
    handHint: { L: [0, 1, 0], R: [0, 1, 0] },
  });
}

// ---------------------------------------------------------------------- batter
const STANCE = {
  top: [CREASE - 0.08, 0.086, 0.8], dir: unit([0.37, -0.07, -0.94]),
  turn: 18, lean: unit([-0.13, 0.4, 0.9]), elbowL: [-0.69, 0.55, -0.4], elbowR: [0.6, 0.1, -0.8],
};
const LIFTED = {
  top: [CREASE - 0.045, 0.15, 0.965], dir: unit([0.65, 0.18, 0.74]),
  turn: 3, lean: unit([-0.12, 0.33, 0.94]), elbowL: [-0.78, 0.83, -0.19], elbowR: [0.8, 0.2, -0.5],
};
const BOWLERS_HAND = [1.4, 0.4, 2.1];
// A flick can meet the ball well outside leg stump. Give the feet and
// the blade the same line to work from, even when digging out a yorker.
const strokeLine = plan => clamp(plan.bat?.y ?? 0, -0.75, 0.9);

// blend two bat-and-body keys
function key(a, b, k) {
  if (k <= 0) return a;
  if (k >= 1) return b;
  return {
    top: mix(a.top, b.top, k), dir: swing(a.dir, b.dir, k), turn: lerp(a.turn, b.turn, k),
    lean: unit(mix(a.lean, b.lean, k)), elbowL: mix(a.elbowL, b.elbowL, k), elbowR: mix(a.elbowR, b.elbowR, k),
  };
}

// The stroke as three keys: the moment of contact, an optional halfway point of
// the follow-through, and where the bat finishes.
function stroke(P, forward) {
  const by = strokeLine(P);
  const bz = clamp(P.bat ? P.bat.z : 0.5, 0.06, 1.75);
  const at = [P.plane, by, bz];
  if (P.kind === 'vertical') {
    // A rising ball is played higher on the blade. Keep the handle in
    // front of the chest, angling across to the appropriate side of the
    // body only when the ball is too high for a straight bat.
    const cap = forward ? 1.46 : 1.58;
    const offset = clamp((by - 0.04) * 1.45, -0.87, 0.87) * ease((bz - 0.56) / 0.47);
    let d = unit([P.attack ? 0.14 : 0.22, offset, -1]);
    const splice = 0.39;
    if (bz - d[2] * splice > cap) {
      const dz = (bz - cap) / splice;
      const side = unit([d[0], d[1], 0]);
      d = add(mul(side, Math.sqrt(1 - dz * dz)), mul(UP, dz));
    }
    // Reach low balls with the toe and keep the selected contact point.
    const strike = d[2] < 0
      ? Math.max(splice, Math.min(BAT.sweet, (bz - cap) / d[2]), BAT.length + (bz - 0.012) / d[2])
      : splice;
    const hit = {
      top: sub(at, mul(d, strike)), dir: d, turn: P.attack ? 45 : 26,
      lean: forward ? unit([-0.49, 0.22, 0.85]) : unit([-0.04, 0.26, 0.96]),
      elbowL: [-0.95, -0.16, 0.48], elbowR: [0.52, 0.16, -0.86],
    };
    if (!P.attack) {
      // Soften the wrists for a block, or let the hands travel on a push.
      const give = P.shot === 'push' ? 0.2 : 0.065;
      return [hit, null, { ...hit, top: add(hit.top, [-give, 0, give * 0.55]),
        dir: unit(add(d, [-1.7 * give, P.shot === 'glance' ? -0.25 : 0, 0])), turn: hit.turn + 6 }];
    }
    const leg = P.shot === 'flick' || P.shot === 'glance';
    const end = leg
      ? { top: [P.plane - 0.1, by - 0.36, 1.36], dir: unit([-0.2, -0.75, 0.62]), turn: 70, lean: unit([-0.12, 0.08, 0.99]), elbowL: [-0.5, -0.6, 0.3], elbowR: [0.4, -0.6, -0.5] }
      : { top: [P.plane - 0.075, by - 0.43, 1.53], dir: unit([0.68, -0.48, 0.55]), turn: 88, lean: unit([-0.04, 0.13, 0.99]), elbowL: [-0.7, -0.6, 0.2], elbowR: [-0.5, 0.73, -0.32] };
    // The blade must travel down the pitch before coming over the shoulder.
    // A shortest-arc interpolation between hit and finish swings it backwards.
    const half = { ...key(hit, end, 0.46), top: [P.plane - 0.21, by + 0.06, Math.max(1.07, hit.top[2])],
      dir: unit([-1, leg ? -0.5 : 0.04, 0.14]) };
    return [hit, half, end];
  }
  if (P.kind === 'horizontal') {
    if (P.shot === 'cut') {
      const d = unit([-0.05, 1, Math.min(-0.08, bz - 0.67)]);
      const hit = { top: sub(at, mul(d, BAT.sweet)), dir: d, turn: 2, lean: unit([0, 0.34, 0.94]), elbowL: [-0.9, -0.43, 0.11], elbowR: [0.6, -0.4, -0.6] };
      const end = { top: [P.plane - 0.12, by - 0.42, Math.max(0.61, bz + 0.22)], dir: unit([-0.72, 0.6, 0.3]), turn: 32, lean: unit([-0.05, 0.22, 0.97]), elbowL: [-0.85, -0.48, 0.23], elbowR: [0.5, -0.5, -0.5] };
      return [hit, null, end];
    }
    // A low cross-bat stroke still has the hands above the blade.
    const d = unit([-0.62, 0.74, Math.min(0.02, bz - 0.7)]);
    const back = P.shot === 'hook' ? unit([0.12, -0.06, 0.99]) : unit([0.04, 0.02, 1]);
    const hit = { top: sub(at, mul(d, BAT.sweet)), dir: d, turn: 52, lean: back, elbowL: [-0.4, -0.3, -0.8], elbowR: [0.6, -0.2, -0.7] };
    const half = { top: [P.plane + 0.2, by - 0.62, Math.max(0.64, bz + 0.05)], dir: unit([-0.78, -0.6, 0.18]), turn: 82, lean: back, elbowL: [-0.3, -0.7, -0.5], elbowR: [0.3, -0.6, -0.6] };
    const end = { top: [P.plane + 0.6, by - 0.55, 1.4], dir: unit([0.45, -0.75, 0.48]), turn: 105, lean: back, elbowL: [-0.2, -0.8, 0.2], elbowR: [0.5, -0.5, -0.5] };
    return [hit, half, end];
  }
  if (P.shot === 'duck') {
    const hit = { top: [CREASE + 0.05, -0.34, 0.5], dir: unit([0.9, 0.1, -0.35]), turn: 5, lean: unit([-0.3, 0.72, 0.6]), elbowL: [-0.4, 0.3, -1], elbowR: [0.6, -0.2, -0.8] };
    return [hit, null, hit];
  }
  // leave: bat lifted inside the line, out of harm's way
  const hit = { top: [CREASE - 0.174, by > 0 ? -0.067 : 0.12, 1.195], dir: unit([0.23, -0.074, 0.97]),
    turn: 8, lean: unit([-0.07, 0.052, 1]), elbowL: [-0.65, 0.35, -0.5], elbowR: [0.76, 0.18, -0.76] };
  return [hit, null, hit];
}

// Smooth position and direction splines. Shared handle and angular velocities
// let the sweet spot accelerate through contact without moving the hit key.
function batArc(a, b, u, duration, entry, exit) {
  const k = key(a, b, ease(u));
  if (u <= 0 || u >= 1) return k;
  const v = u * (1 - u) * duration;
  const apply = (motion, anchor, dt) => {
    if (!motion) return;
    k.top = add(k.top, mul(motion.linear, dt));
    const axis = unit(cross(anchor, motion.tangent));
    const angle = motion.speed * dt;
    const along = mul(axis, dot(axis, k.dir) * (1 - Math.cos(angle)));
    k.dir = unit(add(along, add(mul(k.dir, Math.cos(angle)), mul(cross(axis, k.dir), Math.sin(angle)))));
  };
  apply(entry, a.dir, v * (1 - u));
  apply(exit, b.dir, -v * u);
  return k;
}

function playStroke(P, t, hit, half, end) {
  const tau = t - P.contact;
  const crossBat = P.kind === 'horizontal';
  const duration = Math.min(P.attack ? 0.24 : 0.255, (P.contact - P.release) * 0.56);
  const forward = P.kind === 'vertical' && P.plane < CREASE - 0.05;
  // As the hands start down the blade is still travelling outside the
  // line of the ball. Sharing the tangent rounds the top of the pickup.
  const lifted = forward ? {
    ...LIFTED, top: [CREASE - 0.14, 0.122, P.attack ? 1.06 : 0.995],
    dir: unit([0.68, 0.27, P.attack ? 0.69 : 0.39]),
    lean: unit([-0.195, 0.31, 0.94]),
  } : LIFTED;
  const loop = { linear: [-0.97, 0.18, 0.33], tangent: [0, 1, 0], speed: 1.9 };
  if (tau < -duration) {
    const pickup = P.contact - duration - P.release + 0.18;
    return batArc(STANCE, lifted, (t - P.release + 0.18) / pickup, pickup, null, loop);
  }
  const through = P.kind === 'none' ? null : {
    linear: P.attack ? [-2.1, crossBat ? -1.6 : -0.3, 0.5] : [-0.8, 0, 0.1],
    tangent: unit(perpPart([-1, crossBat && P.shot !== 'cut' ? -0.85 : 0, 0], hit.dir)),
    speed: P.attack ? (crossBat ? 14 : 20) : 3.8,
  };
  const carry = half && {
    linear: mul(sub(end.top, hit.top), 2.7),
    tangent: unit(perpPart(sub(end.dir, hit.dir), half.dir)), speed: 10,
  };
  if (tau < 0) {
    const k = batArc(lifted, hit, 1 + tau / duration, duration, loop, through);
    if (!crossBat) {
      // The hands travel outside the pads on the way down.
      k.top[1] += 0.115 * Math.sin(Math.PI * tau / duration) ** 2;
    }
    return k;
  }
  if (!half) return batArc(hit, end, tau / 0.18, 0.18, through, null);
  if (tau < 0.12) return batArc(hit, half, tau / 0.12, 0.12, through, carry);
  return batArc(half, end, (tau - 0.12) / 0.2, 0.2, carry, null);
}

/**
 * The batter at time t.
 * plan: null for the stance, or { release, contact, plane, shot,
 *   kind: 'vertical' | 'horizontal' | 'none', attack, bat: { y, z },
 *   beaten, contactHeight }
 * Returns a solved pose with pose.bat = { top, dir, edge } for the bat.
 */
export function batterPose(plan, t, clock = 0, ball = null) {
  const P = plan;
  const front = { pos: [CREASE - 0.24, -0.35], toe: [-0.28, 0.98], lift: 0 };
  const back = { pos: [CREASE + 0.24, -0.34], toe: [0.05, 1], lift: 0 };
  let k = STANCE, sink = 0, weight = 0.5, gazeAt = BOWLERS_HAND;
  let roll = 0;

  if (P) {
    const tc = P.contact, tr = P.release;
    const down = ease((t - (tc - 0.21)) / 0.21);
    const forward = P.plane < CREASE - 0.05;
    const landing = forward ? (P.attack ? 0.06 : 0.14) : 0.08;
    const step = forward ? clamp((tc - tr - landing) * 0.88, 0.1, 0.34) : 0.22;
    const stride = ease((t - (tc - landing - step)) / step);
    const [hit, half, end] = stroke(P, forward);
    // Set the plane of the swing from the target stroke. Always pointing
    // the face at the bowler flips it when a drive goes through horizontal.
    roll = Math.atan2(Math.max(0, hit.dir[1]), Math.max(0, -hit.dir[2])) * down;
    const by = strokeLine(P);
    const pivot = P.kind === 'horizontal' && P.shot !== 'cut';

    const tau = t - tc;
    const reset = ease((tau - (P.attack ? 0.36 : 0.24)) / 0.6);
    if (P.shot === 'duck') sink = 0.3 * down;
    else if (P.shot === 'leave') {
      // Withdraw the head and hands inside the line, keeping a stable base.
      weight = 0.5 - 0.102 * down;
      sink = -0.042 * down;
    } else if (forward) {
      // stride to the pitch of the ball, back heel coming up
      const reach = clamp(CREASE - 0.24 - (P.plane + 0.14), 0, 0.5);
      const clearLeg = 0.28 * ease((-by - 0.28) / 0.45);
      front.pos = [front.pos[0] - reach * stride, lerp(front.pos[1], clamp(by - 0.353, -0.56 - clearLeg, 0.27), stride)];
      front.toe = [lerp(-0.28, -0.98, stride), lerp(0.98, 0.31, stride)];
      front.ground = (0.049 + 0.068 * reach) * Math.sin(Math.PI * stride);
      // The hips start opening under the backlift. The rear toe draws
      // forward as the heel rises, then steps through after the strike.
      const transfer = ease((tau + 0.236) / 0.259);
      const reachFraction = Math.max(reach / 0.5, ease((by - 0.36) / 0.45));
      const collect = ease((tau - 0.016) / 0.256);
      const drag = ease((tau + 0.158) / 0.161);
      back.pos[0] -= reachFraction * ((P.attack ? 0.1 : 0.05) * drag + 0.178 * collect + 0.203 * reset);
      back.toe = [0.05 - 0.32 * stride - 0.54 * transfer - 0.13 * collect, 1 - 0.37 * transfer - 0.21 * collect];
      back.lift = (0.18 * stride + 0.72 * transfer) * reachFraction * (1 - reset);
      back.ground = reachFraction * (0.06 * Math.sin(Math.PI * collect) + 0.067 * Math.sin(Math.PI * reset));
      sink = reachFraction * (0.145 * stride + 0.012 * Math.sin(Math.PI * stride) - 0.028 * transfer - 0.085 * collect);
      weight = 0.5 + 0.067 * stride + 0.138 * transfer - 0.068 * collect;
    } else {
      // back and across. A cross-bat shot needs room: the body goes where the
      // arms can swing at the ball, deep in the crease or inside its line.
      const line = clamp(hit.top[1] - 0.48, -0.68, 0.09);
      let bx = CREASE + 0.62, fx = CREASE + 0.1, yb = line, yf = line - 0.03;
      if (P.shot === 'cut') {
        yb = clamp(by - 1.0, -0.62, -0.2); yf = yb - 0.02;
        bx = clamp(P.plane + 0.42, CREASE + 0.3, CREASE + 0.9); fx = bx - 0.52;
      } else if (pivot) {
        yb = clamp(by - 0.3, -0.6, 0.1); yf = yb - 0.03;
        bx = clamp(P.plane + 0.95, CREASE + 0.5, CREASE + 0.95); fx = bx - 0.5;
      }
      back.pos = [lerp(back.pos[0], bx, stride), lerp(back.pos[1], yb, stride)];
      const follow = ease((t - tc + 0.16) / 0.2);
      back.ground = 0.055 * Math.sin(Math.PI * stride);
      front.pos = [lerp(front.pos[0], fx, follow), lerp(front.pos[1], yf, follow)];
      front.ground = 0.07 * Math.sin(Math.PI * follow);
      if (pivot) {
        // the pull swivels on the back foot, the front leg swinging round to leg
        const round = ease((t - (tc - 0.12)) / 0.3);
        front.pos = [front.pos[0] - 0.05 * round, front.pos[1] - 0.22 * round];
        front.toe = [lerp(-0.2, -1, round), lerp(0.98, 0.25, round)];
        front.ground += 0.055 * Math.sin(Math.PI * round);
        back.toe = [lerp(0.05, -0.5, round), 1];
        back.lift = 0.27 * Math.sin(Math.PI * round);
      }
      weight = lerp(0.5, 0.42, stride);
    }

    k = playStroke(P, t, hit, half, end);
    if (reset > 0) {
      // Bring the blade back down in front of the body and straighten up.
      // A beaten batter turns back to check the wicket.
      const mx = (front.pos[0] + back.pos[0]) * 0.5;
      const my = (front.pos[1] + back.pos[1]) * 0.5;
      const ready = { ...STANCE, top: [mx - 0.06, my + 0.43, 0.97], dir: unit([-0.48, 0.42, -0.77]),
        turn: P.beaten ? -23 : 28, lean: unit([0, 0.17, 1]) };
      if (P.attack) {
        const through = { ...ready, top: [mx - 0.4, my + 0.24, 1.22], dir: unit([-0.92, 0.18, 0.32]), turn: 57 };
        k = key(key(k, through, reset), key(through, ready, reset), reset);
      } else k = key(k, ready, reset);
      sink = lerp(sink, -0.043, reset);
      weight = lerp(weight, 0.5, reset);
      roll *= 1 - reset;
    }
    // The chin follows the bounce, holds the contact point past impact,
    // then turns to the shot. Never whip the head around with a missed ball.
    const aim = [P.plane - 0.2, by, P.contactHeight ?? ball?.[2] ?? P.bat?.z ?? 0.5];
    const head = [lerp(back.pos[0], front.pos[0], weight), -0.04, 1.55 - sink];
    const look = (target) => unit(sub(target, head));
    const incoming = ball && tau <= 0 ? ball : BOWLERS_HAND;
    const focus = swing(look(incoming), look(aim), ease((tau + 0.22) / 0.22));
    const follow = P.beaten ? [PITCH.length, 0, 0.43] : ball || [P.plane - 8, by + 2, 1.3];
    gazeAt = add(head, mul(swing(focus, look(follow), ease((tau - 0.09) / 0.42)), 5));
  }

  // Waiting, the batter taps the bat behind the back foot; it stops as the
  // bowler gets near the crease.
  const waiting = P ? 1 - ease((t - P.release + 1.0) / 0.5) : 1;
  let top = k.top.slice();
  if (waiting > 0) top[2] += waiting * 0.078 * Math.max(0, Math.sin(clock * 6.2)) ** 2;
  // the bat never goes through the ground
  const toe = top[2] + k.dir[2] * BAT.length;
  if (toe < 0.012) top[2] += 0.012 - toe;

  const turn = k.turn * D2R;
  const open = P?.kind === 'vertical' ? ease((t - P.contact + 0.34) / 0.22) * (1 - ease((t - P.contact + 0.11) / 0.2)) : 0;
  const hipTurn = turn * 0.55 + open * 14 * D2R;
  const spec = {
    hipC: [lerp(back.pos[0], front.pos[0], weight), (front.pos[1] + back.pos[1]) / 2 + 0.04, 0.86 - sink + breath(clock, 0.3).rise],
    lean: k.lean,
    hipAx: [-Math.cos(hipTurn), -Math.sin(hipTurn), 0],
    shAx: [-Math.cos(turn), -Math.sin(turn), 0],
    feet: { L: front, R: back },
    hands: { L: add(top, mul(k.dir, BAT.topHand)), R: add(top, mul(k.dir, BAT.bottomHand)) },
    poles: { kneeL: [front.toe[0], front.toe[1], 0.25], kneeR: [back.toe[0], back.toe[1], 0.25], elbowL: k.elbowL, elbowR: k.elbowR },
    gazeAt,
    bat: { top, dir: k.dir, edge: unit(perpPart([0, -Math.cos(roll), -Math.sin(roll)], k.dir)) },
  };
  const p = solve(spec);
  // The bat can point straight down the forearm during a drive. Use the
  // elbow plane for the grip and roll the knuckles around the handle.
  for (const o of [p.L, p.R]) {
    const fore = unit(sub(o.hand, o.elbow));
    const roll = dot(k.dir, o.armN) * (o === p.R ? -1 : 1);
    o.handHint = add(mul(o.armN, o === p.R ? 1 : -1), mul(cross(fore, o.armN), roll));
  }
  return p;
}

// ------------------------------------------------------------------- on foot
// Nobody stands quite still: the chest rises with each breath and the weight
// drifts from foot to foot. `who` sets each person's own rhythm.
function breath(clock, who = 0) {
  const a = Math.sin(clock * 1.7 + who * 5.1);
  return { rise: 0.004 * a, nod: 0.007 * a, sway: 0.012 * Math.sin(clock * 0.43 + who * 9.7) };
}

const dirs = (a, b, k) => unit(mix(a, b, k));

// a foot on its way from one footfall to the next, u from 0 to 1
function swingFoot(from, to, u, rise, heel) {
  const e = ease(u);
  return {
    pos: [lerp(from.pos[0], to.pos[0], e), lerp(from.pos[1], to.pos[1], e)],
    toe: [lerp(from.toe[0], to.toe[0], e), lerp(from.toe[1], to.toe[1], e)],
    ground: rise * Math.sin(Math.PI * u) ** 1.2, lift: heel * (1 - u) ** 1.5,
  };
}

const GAITS = {
  walk: { step: 0.5, stance: 0.56, late: 0.03, rise: 0.07, heel: 0.5, top: 1.3, hip: 0.915, bob: 0.012, lean: 0.04, arms: 0.14, bend: 0.06, half: 0.085 },
  run: { step: 0.26, stance: 0.3, late: 0.022, rise: 0.2, heel: 0.95, top: 5.4, hip: 0.89, bob: 0.03, lean: 0.2, arms: 0.27, bend: 0.2, half: 0.07 },
};

/**
 * Someone walking or running. path(t) is where the hips are over the ground.
 * The feet come down a little ahead of the hips at a steady beat, left then
 * right, and stay where they land until they push off behind, so nothing
 * skates. Standing still is
 * the same thing with no speed.
 *   o.gait   'walk' or 'run'
 *   o.beat   the time at which a left foot is squarely under the body
 *   o.face   which way the body faces when it is not moving
 * Returns what solve() needs, plus `go` (0 standing to 1 at full pace).
 */
function onFoot(path, t, o) {
  const G = GAITS[o.gait || 'walk'];
  const P = 2 * G.step, D = G.stance * P, e = 0.02;
  const speedAt = (c) => { const a = path(c - e), b = path(c + e); return [(b[0] - a[0]) / (2 * e), (b[1] - a[1]) / (2 * e)]; };
  const face = unit([o.face[0], o.face[1], 0]);
  const headingAt = (c) => { const v = speedAt(c), m = Math.hypot(v[0], v[1]); return m > 0.15 ? [v[0] / m, v[1] / m] : [face[0], face[1]]; };
  const paceAt = (c) => clamp(Math.hypot(...speedAt(c)) / G.top, 0, 1);
  const plant = (c, side) => {
    // a foot lands a short way ahead and leaves from farther behind
    const h = headingAt(c), at = path(c - G.late), go = paceAt(c);
    const half = lerp(0.115, G.half, go) * (side === 'L' ? 1 : -1);
    return { pos: [at[0] - h[1] * half, at[1] + h[0] * half], toe: h, go };
  };
  const foot = (side) => {
    const off = o.beat + (side === 'L' ? 0 : P / 2);
    const c = off + Math.floor((t - off + D / 2) / P) * P; // this foot's latest landing is centred on c
    const here = plant(c, side);
    if (t <= c + D / 2) {
      const late = Math.max(0, (t - c) / (D / 2));
      return { pos: here.pos, toe: here.toe, ground: 0, lift: G.heel * here.go * ease(late) };
    }
    const next = plant(c + P, side), go = (here.go + next.go) / 2;
    const u = (t - c - D / 2) / (P - D);
    const step = swingFoot(here, next, u, G.rise * go, G.heel * here.go);
    if (o.gait === 'run') {
      // Fold the shin up behind the hip first. The knee then leads the
      // ankle until the lower leg unfolds just before the next footfall.
      const tuck = Math.sin(Math.PI * u) ** 2 * (1 - u) * go;
      step.ground += 0.21 * tuck;
      step.lift += 0.9 * tuck;
      step.pos[0] -= 0.32 * tuck * here.toe[0];
      step.pos[1] -= 0.32 * tuck * here.toe[1];
    }
    return step;
  };
  const go = paceAt(t), h = headingAt(t), at = path(t);
  const ph = (2 * Math.PI * (t - o.beat)) / P; // 0 with the left foot under the body
  const left = [-h[1], h[0], 0];
  const running = o.gait === 'run';
  const twist = (running ? 0.21 : 0.14) * go * Math.sin(ph);
  const axis = (k) => unit([left[0] + h[0] * k, left[1] + h[1] * k, 0]);
  // At a run the leg compresses during stance and the high point is in
  // flight. Walking vaults over the supporting foot instead.
  const hipZ = lerp(0.955, G.hip, go) + G.bob * go * Math.cos(2 * ph) * (running ? -1 : 1);
  const sway = go * Math.cos(ph) * (running ? 0.019 : 0.036);
  const hipC = add([at[0], at[1], hipZ], mul(left, sway));
  const lean = unit(add([h[0] * G.lean * go, h[1] * G.lean * go, 1], mul(left, -sway)));
  const shAx = axis(twist * 1.3);
  shAx[2] = running ? 0.055 * go * Math.sin(ph - 0.4) : 0;
  const chest = add(hipC, mul(lean, BODY.spine));
  // arms swing against the legs, and fold up as the pace rises
  const arm = (side) => {
    const sgn = side === 'L' ? 1 : -1, sw = sgn * Math.sin(ph - 0.18) * go;
    const sh = add(chest, mul(shAx, sgn * BODY.shoulderHalf));
    const reach = BODY.upperArm + BODY.foreArm;
    if (running) {
      // Swing a bent arm around the shoulder. The wrist travels up and
      // inwards on the forward stroke, past the hip on the back stroke.
      const upper = -0.19 * go + 0.94 * sw;
      const fore = upper + 0.25 + 1.27 * go + 0.18 * sw;
      const reachAlong = BODY.upperArm * Math.sin(upper) + BODY.foreArm * Math.sin(fore);
      const drop = BODY.upperArm * Math.cos(upper) + BODY.foreArm * Math.cos(fore);
      const width = 0.048 - 0.105 * sw;
      return add(add(sh, [h[0] * reachAlong, h[1] * reachAlong, -drop]), mul(left, sgn * width));
    }
    return [
      sh[0] + h[0] * (G.arms * sw + G.bend * go) + left[0] * sgn * 0.06,
      sh[1] + h[1] * (G.arms * sw + G.bend * go) + left[1] * sgn * 0.06,
      sh[2] - reach * (0.965 - 0.42 * G.bend * go / 0.2 * Math.min(1, go * 1.4)) + (running ? 0.23 : 0.065) * go * Math.max(0, sw),
    ];
  };
  return {
    go, heading: h, left,
    spec: {
      hipC, lean, hipAx: axis(-twist), shAx: unit(shAx),
      feet: { L: foot('L'), R: foot('R') },
      hands: { L: arm('L'), R: arm('R') },
      poles: {
        kneeL: [h[0], h[1], 0.2], kneeR: [h[0], h[1], 0.2],
        elbowL: [-h[0] + left[0] * 0.24, -h[1] + left[1] * 0.24, -0.57], elbowR: [-h[0] - left[0] * 0.24, -h[1] - left[1] * 0.24, -0.57],
      },
      gazeAt: [at[0] + h[0] * 20, at[1] + h[1] * 20, 1.4],
      handHint: { L: [h[0], h[1], 0], R: [h[0], h[1], 0] },
    },
  };
}

// -------------------------------------------------------------------- fielders
// Time for the hands to move with a catch and bring it to the body.
export const CATCH_FINISH = 0.44;
// Ready positions, in the fielder's own frame: facing +y, left side toward -x.
// `walk` is how far they walk in as the bowler runs up.
const READY = {
  keeper: { hip: 0.5, back: -0.14, lean: [0, 0.6, 0.8], feet: 0.27, hands: [0.065, 0.4, 0.4], toe: 0.45, move: 2.7, walk: 0 },
  close: { hip: 0.62, back: -0.14, lean: [0, 0.6, 0.8], feet: 0.3, hands: [0.06, 0.4, 0.53], toe: 0.35, move: 1.0, walk: 0 },
  ring: { hip: 0.85, back: -0.05, lean: [0, 0.34, 0.94], feet: 0.2, hands: [0.14, 0.3, 0.8], toe: 0.2, move: 1.4, walk: 1.2 },
  deep: { hip: 0.925, back: 0, lean: [0, 0.06, 1], feet: 0.13, hands: [0.26, 0.04, 0.87], toe: 0.22, move: 1.4, walk: 1.6 },
};
const RUN_SPEED = 6.2; // a fielder after the ball, m/s

/**
 * A fielder at time t, in their own frame. Time runs from the ball leaving
 * the bowler's hand at 0; before that the bowler is running in.
 *   kind  'keeper' | 'close' | 'ring' | 'deep'
 *   plan  null, or what this fielder does about the ball:
 *         { start, time, point }  take it: it arrives at `point` (own frame)
 *                                 at `time`, having left the bat at `start`
 *         { start, chase: [x, y] } go after it from `start`
 *   see   { clock, who, ball }: wall-clock seconds for breathing, a number of
 *         their own, and where the ball is (own frame) to keep their eyes on
 */
export function fielderPose(kind, plan, t, see = {}) {
  const R = READY[kind] || READY.ring;
  const clock = see.clock || 0, who = see.who || 0, br = breath(clock, who);
  let k = 0, q = null;
  if (plan && plan.point) {
    const t0 = Math.min(Math.max(plan.start + 0.1, plan.time - 0.6), plan.time - 0.05);
    k = ease((t - t0) / Math.max(0.05, plan.time - t0));
    q = plan.point;
  }
  // down into the ready position as the bowler reaches the crease
  const set = ease((t + 1.0 - 0.075 * Math.sin(who)) / 0.75);
  const waitingForRelease = [0, 20, 1.2];
  const watch = see.ball ? mix(waitingForRelease, see.ball, ease(t / 0.15)) : waitingForRelease;
  const waiting = (at) => {
    const spec = readySpec(R, kind, at, br);
    if (!see.ball || t <= 0) return spec;
    // Load through the ankles before the bounce. Slips and the keeper rise
    // with the ball, staggered just enough to avoid a synchronised line.
    const close = kind === 'close' || kind === 'keeper';
    const delay = 0.043 * Math.sin(2.4 * who);
    const load = ease(t / (0.15 + delay)) - ease((t - 0.19 - delay) / 0.34);
    const rise = ease((t - 0.28 - delay) / 0.43);
    const lift = (close ? 1 : 0.35) * (0.135 * rise - 0.046 * load);
    const line = clamp(see.ball[0], -1, 1) * ease((t - 0.15) / 0.36);
    const sway = line * (close ? 0.06 : 0.023);
    spec.hipC[0] += sway;
    spec.hipC[2] += lift;
    spec.lean = unit(add(spec.lean, [sway, -lift * 0.65, 0]));
    for (const side of ['L', 'R']) {
      spec.hands[side][0] += 1.8 * sway + (side === 'L' ? -1 : 1) * load * 0.03;
      spec.hands[side][2] += 1.35 * lift;
    }
    spec.gazeAt = watch;
    return spec;
  };

  // walking in, then standing; or away after the ball
  const chase = plan && plan.chase && t > plan.start + 0.22 ? plan : null;
  if (chase || (R.walk && set < 1)) {
    let path, gait = 'walk', face = [0, 1];
    if (chase) {
      const d = Math.hypot(chase.chase[0], chase.chase[1]) || 1, u = [chase.chase[0] / d, chase.chase[1] / d];
      const t0 = chase.start + 0.22;
      // Accelerate, cover the ground, then brake over the last strides.
      const distance = Math.max(0, d - 0.6);
      const ramp = Math.min(0.5, Math.sqrt(distance / (2 * RUN_SPEED)));
      const speed = 2 * RUN_SPEED * ramp, stop = distance / (speed || 1) + ramp;
      path = (c) => {
        const tau = clamp(c - t0, 0, stop);
        const run = tau < ramp ? RUN_SPEED * tau ** 2
          : tau > stop - ramp ? distance - RUN_SPEED * (stop - tau) ** 2 : speed * (tau - ramp / 2);
        return [u[0] * run, u[1] * run];
      };
      gait = 'run'; face = u;
    } else {
      path = (c) => [0, -R.walk * (1 - ease((c + 2.4) / 1.7))];
    }
    const m = onFoot(path, t, { gait, beat: who * 0.37, face });
    const spec = m.spec;
    spec.gazeAt = watch;
    if (!chase) {
      // settle from the walk into the ready position
      const at = path(t);
      const ready = waiting(at);
      return solve(blendSpec(spec, ready, set));
    }
    // Plant and turn out of the crouch instead of snapping upright at the
    // first running frame, even when facing away from the destination.
    const turn = ease((t - chase.start - 0.22) / 0.24);
    const ready = waiting(path(t));
    const start = blendSpec(ready, spec, turn);
    const angle = Math.atan2(-face[0], face[1]) * turn;
    const axis = [-Math.cos(angle), -Math.sin(angle), 0];
    start.hipAx = dirs(axis, spec.hipAx, turn ** 3);
    start.shAx = dirs(axis, spec.shAx, turn ** 3);
    for (const side of ['L', 'R']) {
      const spread = (side === 'L' ? -1 : 1) * (1 - turn);
      const rotateFoot = (out) => [out * Math.cos(angle) - Math.sin(angle), out * Math.sin(angle) + Math.cos(angle)];
      start.feet[side].toe = rotateFoot(spread * R.toe);
      start.poles['knee' + side] = [...rotateFoot(spread * (R.toe + 0.15)), lerp(0.1, 0.2, turn)];
    }
    return solve(start);
  }

  const root = [0, 0];
  const spec = waiting(root);
  if (!R.walk && set < 1) {
    // close catchers and the keeper stand easy until the bowler is nearly in
    const easy = onFoot(() => [0, R.back], t, { gait: 'walk', beat: who * 0.37, face: [0, 1] }).spec;
    easy.hipC[2] += br.rise;
    easy.gazeAt = watch;
    return solve(blendSpec(easy, spec, set));
  }
  if (q && k > 0) {
    // get the body to where the hands can take it a forearm's length in front
    const d = Math.hypot(q[0], q[1]);
    const travel = clamp(d - 0.36, 0, R.move);
    const go = travel * k;
    if (d > 1e-6) { root[0] = (q[0] / d) * go; root[1] = (q[1] / d) * go; }
    const give = ease((t - plan.time) / 0.16);
    const secure = ease((t - plan.time - 0.1) / (CATCH_FINISH - 0.1));
    const hip = lerp(spec.hipC[2], clamp(q[2] - 0.32, 0.46, 0.925), k) - 0.045 * give + 0.082 * secure;
    spec.hipC = [root[0] + spec.hipC[0] * (1 - k), root[1] + R.back * (1 - k * 0.6), hip];
    spec.lean = unit(mix(spec.lean, [(q[0] - root[0]) * 0.3, 0.12 + (q[1] - root[1]) * 0.2, 0.95], k));
    // Give with the impact and bring the ball in to the chest.
    const receive = mix(q, [root[0], root[1] + 0.21, hip + 0.32], give * 0.53 + secure * 0.47);
    receive[2] -= 0.085 * (give - secure);
    const gap = 0.048 + 0.06 * Math.sin(k * Math.PI) - 0.009 * give;
    spec.hands.L = mix(spec.hands.L, add(receive, [-gap, 0, 0]), k);
    spec.hands.R = mix(spec.hands.R, add(receive, [gap, 0, 0]), k);
    // Reach with the near foot first, then bring the trailing foot across.
    for (const side of ['L', 'R']) {
      const near = (side === 'L') === (q[0] < 0);
      const step = ease((k - (near ? 0 : 0.24)) / 0.76);
      const shift = travel * step / (d || 1);
      spec.feet[side].pos = [q[0] * shift + (side === 'L' ? -R.feet : R.feet), q[1] * shift];
      spec.feet[side].ground = Math.min(0.11, travel * 0.22) * Math.sin(Math.PI * step);
    }
    const head = add(spec.hipC, mul(spec.lean, BODY.spine + BODY.head));
    const gaze = swing(unit(sub(watch, head)), unit(sub(receive, head)), k);
    spec.gazeAt = add(head, mul(gaze, 8));
  }
  return solve(spec);
}

// crouched and waiting, at `root`
function readySpec(R, kind, root, br) {
  const cup = kind === 'deep' ? [0, 1, 0] : [1, 0, 0];
  return {
    hipC: [root[0] + br.sway * 0.5, root[1] + R.back, R.hip + br.rise],
    lean: unit([R.lean[0], R.lean[1] + br.nod, R.lean[2]]), hipAx: [-1, 0, 0], shAx: [-1, 0, 0],
    feet: {
      L: { pos: [root[0] - R.feet, root[1]], toe: [-R.toe, 1] },
      R: { pos: [root[0] + R.feet, root[1]], toe: [R.toe, 1] },
    },
    hands: { L: [root[0] - R.hands[0], root[1] + R.hands[1], R.hands[2] + br.rise], R: [root[0] + R.hands[0], root[1] + R.hands[1], R.hands[2] + br.rise] },
    poles: { kneeL: [-R.toe - 0.15, 1, 0.1], kneeR: [R.toe + 0.15, 1, 0.1], elbowL: [-0.8, -0.5, -0.3], elbowR: [0.8, -0.5, -0.3] },
    gazeAt: [root[0], root[1] + 20, 1.2],
    handHint: { L: cup, R: cup },
  };
}

// part way from one whole-body request to another
function blendSpec(a, b, k) {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const foot = (f, g) => ({
    pos: [lerp(f.pos[0], g.pos[0], k), lerp(f.pos[1], g.pos[1], k)], toe: [lerp(f.toe[0], g.toe[0], k), lerp(f.toe[1], g.toe[1], k)],
    lift: lerp(f.lift || 0, g.lift || 0, k), ground: lerp(f.ground || 0, g.ground || 0, k),
  });
  const out = {
    hipC: mix(a.hipC, b.hipC, k), lean: dirs(a.lean, b.lean, k), hipAx: dirs(a.hipAx, b.hipAx, k), shAx: dirs(a.shAx, b.shAx, k),
    feet: { L: foot(a.feet.L, b.feet.L), R: foot(a.feet.R, b.feet.R) },
    hands: { L: mix(a.hands.L, b.hands.L, k), R: mix(a.hands.R, b.hands.R, k) },
    poles: {}, gazeAt: mix(a.gazeAt, b.gazeAt, k),
    handHint: { L: dirs(a.handHint.L, b.handHint.L, k), R: dirs(a.handHint.R, b.handHint.R, k) },
    bat: b.bat || a.bat || null,
  };
  for (const j of ['kneeL', 'kneeR', 'elbowL', 'elbowR']) out.poles[j] = mix(a.poles[j], b.poles[j], k);
  return out;
}

// ---------------------------------------------------------------------- bowler
/** Seconds from the bowler's first step to the ball leaving the hand. */
export const RUNUP = 2.6;
const HOLD = 0.085; // from the middle of the palm to the middle of a ball held in the fingers
// Reference events in seconds relative to release. See docs/kinematics.md.
const LEAP = -0.54, BACK = -0.295, FRONT = -0.103;
const APPROACH_SPEED = 5.65;
const ARM = BODY.upperArm + BODY.foreArm - 0.002;
const RADIUS = ARM + HOLD;
const NATURAL_RELEASE = 2.12;
const DEFAULT_LAUNCH = [36.33, -0.73, -4.89];

export function bowlerScale(releaseHeight) {
  return clamp(releaseHeight / NATURAL_RELEASE, 0.9, 1.16);
}

/** Where a ball held in a hand is. */
export function heldBall(pose, side = 'R') {
  const o = pose[side];
  const palm = frame(o.hand, unit(sub(o.hand, o.elbow)), o.handHint);
  const grip = add(mul(palm.x, side === 'R' ? -0.049 : 0.049), add(mul(palm.y, 0.042), mul(palm.z, 0.018)));
  const tip = mul(unit(sub(o.hand, o.shoulder)), pose.fingerReach ?? HOLD);
  return add(o.hand, mix(grip, tip, pose.releaseRoll ?? 1));
}

// Cubic Hermite interpolation of [time, value, optional velocity] samples.
// Carry velocity through a key, tapering to zero at a reversal. In particular
// the angular velocity at release is supplied by the ball simulation.
function track(t, keys) {
  if (t <= keys[0][0]) return keys[0][1];
  let i = 1;
  while (i < keys.length && t > keys[i][0]) i++;
  if (i === keys.length) return keys[i - 1][1];
  const [start, a] = keys[i - 1], [end, b] = keys[i];
  const dt = end - start, u = (t - start) / dt;
  const slope = (j, axis) => {
    const [time, value, tangent] = keys[j];
    const at = v => axis === undefined ? v : v[axis];
    if (tangent !== undefined) return at(tangent);
    if (!j || j === keys.length - 1) return 0;
    const left = (at(value) - at(keys[j - 1][1])) / (time - keys[j - 1][0]);
    const right = (at(keys[j + 1][1]) - at(value)) / (keys[j + 1][0] - time);
    return left * right > 0 ? 2 * left * right / (left + right) : 0;
  };
  const sample = (x, y, axis) => lerp(x, y, ease(u))
    + dt * u * (1 - u) * ((1 - u) * slope(i - 1, axis) - u * slope(i, axis));
  return Array.isArray(a) ? a.map((x, j) => sample(x, b[j], j)) : sample(a, b);
}

const axisAt = (yaw, tilt = 0) => unit([Math.sin(yaw * D2R), Math.cos(yaw * D2R), tilt]);
const horizontal = d => Math.atan2(d[0], d[1]) / D2R;
const land = (x, y, toe) => ({ pos: [x, y], toe });

// The pelvis opens first. The front shoulder stays high as the back foot
// loads, then drops while the trunk pitches forward over the front leg.
// Coordinates are relative to the midpoint of the hips at release.
function deliveryBody(t, run, tall) {
  const hipC = track(t, [
    [LEAP, run.hipC, [APPROACH_SPEED, -0.16, 1.28]],
    [-0.42, [-2.155, -0.015, 1.003]],
    [BACK, [-1.448, -0.036, 0.903], [5.68, 0, -1.23]],
    [-0.235, [-1.115, -0.036, 0.855]],
    [FRONT, [-0.41, -0.01, 0.827], [4.64, 0.2, -0.17]],
    [-0.062, [-0.235, -0.004, 0.889]],
    [0, [0, 0, 0.959], [3.52, 0.09, 0.53]],
    [0.045, [0.15, 0.017, 0.963]], [0.2, [0.61, 0.108, 0.845]],
    [0.36, [1.045, 0.26, 0.923]], [0.51, [1.407, 0.435, 0.869]],
    [0.68, [1.727, 0.62, 0.933]], [0.83, [1.925, 0.77, 0.906]],
    [1.15, [2.112, 0.973, 0.951]],
  ]);
  // A little more upright for release heights above the scale limit.
  const lean = unit(track(t, [
    [LEAP, run.lean], [-0.4, [0.01, -0.01, 1]], [BACK, [-0.105, -0.03, 1]],
    [FRONT, [-0.049, 0.056, 1]], [0, [0.455 - 0.08 * tall, 0.34 - 0.04 * tall, 0.875 + 0.06 * tall]],
    [0.11, [0.707, 0.454, 0.58]], [0.26, [0.589, 0.314, 0.75]],
    [0.53, [0.24, 0.14, 0.98]], [1.13, [0.03, 0, 1]],
  ]));
  const hipAx = axisAt(track(t, [
    [LEAP, horizontal(run.hipAx)], [BACK, 64], [-0.205, 58], [FRONT, 23],
    [0, -18], [0.135, -41], [0.45, -14], [0.74, -26], [1.13, -4],
  ]));
  const yaw = track(t, [
    [LEAP, horizontal(run.shAx)], [BACK, 77], [-0.222, 84], [FRONT, 56],
    [-0.05, 15], [0, -32], [0.115, -69], [0.37, -47], [0.63, -5], [0.9, -19], [1.15, -2],
  ]);
  const tilt = track(t, [
    [LEAP, run.shAx[2] / Math.hypot(...run.shAx.slice(0, 2))], [-0.23, 0.39],
    [FRONT, 0.19], [0, -0.56 - 0.165 * tall], [0.025, -0.59 - 0.14 * tall],
    [0.14, -0.04], [0.257, 0.13], [0.47, 0], [0.72, -0.035], [0.99, 0],
  ]);
  const shAx = axisAt(yaw, tilt);
  const chest = add(hipC, mul(lean, BODY.spine));
  const shR = sub(chest, mul(shAx, BODY.shoulderHalf));
  const shL = add(chest, mul(shAx, BODY.shoulderHalf));
  return { hipC, hipAx, lean, shAx, shR, shL };
}

// A fixed foot in pitch coordinates until toe-off. Recovery follows a
// separate path for each leg, with heel lift around the ball of the shoe.
function deliveryFeet(t, run) {
  const rear = land(-1.315, -0.109, [0.53, -0.85]);
  const brace = land(0.115, 0.095, [1, 0.08]);
  const r2 = land(0.917, 0.116, [1, 0.35]), l2 = land(1.618, 0.636, [1, 0.48]);
  const r3 = land(2.066, 0.856, [1, 0.17]), l3 = land(2.16, 1.09, [1, 0.37]);
  const down = (f, lift) => ({ ...f, lift });
  let L, R;
  if (t < FRONT) {
    const f = run.feet.L;
    const drive = track(t, [
      [LEAP, [...f.pos, f.ground, f.lift]], [-0.42, [-2.41, 0.066, 0.32, 1.13]],
      [BACK, [-1.285, 0.082, 0.44, 0.68]], [-0.216, [-0.6, 0.085, 0.384, 0.29]],
      [-0.15, [-0.035, 0.095, 0.143, 0.038]], [-0.11, [0.114, 0.095, 0.018, 0.001]],
      [FRONT, [...brace.pos, 0, 0]],
    ]);
    L = { pos: drive.slice(0, 2), toe: mix(f.toe, [...brace.toe, 0], ease((t - LEAP) / (FRONT - LEAP))), ground: drive[2], lift: drive[3] };
  } else if (t < 0.219) L = down(brace, 0.85 * ease((t - 0.076) / 0.143));
  else if (t < 0.484) L = swingFoot(brace, l2, (t - 0.219) / 0.265, 0.15, 0.85);
  else if (t < 0.84) L = down(l2, 0.4 * ease((t - 0.69) / 0.15));
  else if (t < 1.1) L = swingFoot(l2, l3, (t - 0.84) / 0.26, 0.07, 0.4);
  else L = l3;
  if (t < BACK) {
    const f = run.feet.R;
    // The right ankle is already swinging forward as the left foot
    // pushes off. Carry its run-up velocity into the bound.
    const step = track(t, [
      [LEAP, [...f.pos, f.ground, f.lift], [10.3, 0, -2.2, -5]],
      [-0.46, [-2.103, -0.084, 0.198, 0.16]],
      [-0.366, [-1.55, -0.103, 0.13, 0.077]], [BACK, [...rear.pos, 0, 0]],
    ]);
    R = { pos: step.slice(0, 2), toe: track(t, [[LEAP, f.toe.slice(0, 2)], [BACK, rear.toe]]), ground: step[2], lift: step[3] };
  } else if (t < -0.17) R = down(rear, 0.72 * ease((t + 0.257) / 0.087));
  else if (t < 0.196) {
    const step = track(t, [
      [-0.17, [...rear.pos, 0, 0.72]], [-0.1, [-1.188, -0.167, 0.158, 1.03]],
      [0, [-0.752, -0.22, 0.422, 1.245]], [0.075, [-0.179, -0.182, 0.46, 1.12]],
      [0.155, [0.741, 0.076, 0.138, 0.34]], [0.19, [0.916, 0.116, 0.016, 0.01]],
      [0.196, [...r2.pos, 0, 0]],
    ]);
    R = { pos: step.slice(0, 2), toe: track(t, [[-0.17, rear.toe], [-0.01, [0.99, -0.141]], [0.15, r2.toe]]), ground: step[2], lift: step[3] };
  } else if (t < 0.52) R = down(r2, 0.58 * ease((t - 0.352) / 0.168));
  else if (t < 0.82) R = swingFoot(r2, r3, (t - 0.52) / 0.3, 0.1, 0.58);
  else R = r3;
  return { L, R };
}

// Fit the overarm circle to launch height AND velocity. In the shoulder's
// moving frame the ball travels tangent to the circle. The horizontal part
// of the radius points out to the bowling side and a little down the pitch.
function releaseArc(release, velocity, bodyAt) {
  const shoulder = bodyAt(0).shR;
  const h = 0.0001;
  const shoulderV = mul(sub(bodyAt(h).shR, bodyAt(-h).shR), 0.5 / h);
  const relative = sub(velocity, shoulderV);
  const z = clamp((release[2] - shoulder[2]) / RADIUS, 0, 1);
  const d = Math.sqrt(1 - z * z);
  const heading = unit([relative[0], relative[1], 0]);
  const side = cross(heading, UP);
  const along = clamp(-z * relative[2] / Math.hypot(relative[0], relative[1]), -d * 0.9, d * 0.9);
  const arm = add(mul(UP, z), add(mul(heading, along), mul(side, Math.sqrt(d * d - along * along))));
  const tangent = perpPart(relative, arm);
  const origin = sub(release, add(shoulder, mul(arm, RADIUS)));
  return { origin, arm, forward: unit(tangent), omega: len(tangent) / RADIUS, radial: dot(relative, arm) };
}

// Opposing arms separate during the bound. Lead with the left elbow, tuck it
// into the ribs, then let the right arm wrap across the body in recovery.
function deliveryArms(t, run, body, arc) {
  const { shL, shR } = body;
  const startChest = add(run.hipC, mul(run.lean, BODY.spine));
  const startL = sub(run.hands.L, add(startChest, mul(run.shAx, BODY.shoulderHalf)));
  const startR = sub(run.hands.R, sub(startChest, mul(run.shAx, BODY.shoulderHalf)));
  const left = track(t, [
    [LEAP, startL], [-0.44, [0.18, -0.225, 0.12]], [BACK, [0.294, -0.14, 0.361]],
    [-0.213, [0.268, -0.044, 0.497]], [FRONT, [0.443, 0.023, 0.175]],
    [-0.046, [0.286, 0.074, -0.131]], [0, [0.076, 0.049, -0.256]],
    [0.135, [-0.13, 0.036, -0.341]], [0.33, [0.085, 0.019, -0.514]],
    [0.5, [0.307, -0.065, -0.385]], [0.815, [-0.139, 0.067, -0.529]], [1.14, [0.066, 0.053, -0.565]],
  ]);
  const { arm, forward, omega } = arc;
  // Cover less of the circle in the last 50 ms on a slower delivery.
  const sweep = clamp((omega / 42) ** 0.67, 0.56, 1.19);
  const theta = track(t, [
    [-0.284, -4.4], [-0.162, -Math.PI], [FRONT, -1.26 - 1.11 * sweep], [-0.05, -1.57 * sweep],
    [0, 0, omega], [0.055, 1.7 * sweep], [0.132, 2.88], [0.215, 3.6],
  ]);
  const radial = add(mul(arm, Math.cos(theta)), mul(forward, Math.sin(theta)));
  const tangent = sub(mul(forward, Math.cos(theta)), mul(arm, Math.sin(theta)));
  // Clear the outside of the thigh on the way back, even for a lower,
  // round-arm release. Extend the elbow before the upper arm comes over.
  const spread = 1 - ease((t + 0.166) / 0.118);
  const outside = unit([radial[0], lerp(radial[1], -0.29, spread), radial[2]]);
  const drive = ease((t + 0.286) / 0.129);
  const gather = track(t, [
    [LEAP, startR], [-0.44, [0.399, -0.08, 0.228]], [-0.32, [0.305, -0.235, 0.253]],
    [-0.249, [0.306, -0.318, -0.06]], [-0.18, [0.118, -0.184, -0.435]],
  ]);
  const finish = track(t, [
    [0.055, [0.53, -0.04, -0.1]], [0.145, [0.001, 0.352, -0.435]],
    [0.234, [-0.126, 0.489, -0.246]], [0.35, [0.075, 0.425, -0.33]],
    [0.46, [0.195, 0.125, -0.509]], [0.6, [-0.09, -0.076, -0.548]],
    [0.8, [0.222, -0.021, -0.451]], [1.14, [0.052, -0.071, -0.57]],
  ]);
  const recover = ease((t - 0.056) / 0.14);
  const right = mix(mix(gather, mul(outside, ARM), drive), finish, recover);
  const leadPole = track(t, [
    [LEAP, run.poles.elbowL], [-0.3, [0.9, 0.36, -0.6]], [-0.15, [0.26, 0.72, -0.82]],
    [-0.03, [-0.92, 0.56, -0.4]], [0.175, [-0.65, 0.4, -0.32]], [0.62, [-0.86, 0.26, -0.53]],
  ]);
  const pole = add(mul(tangent, -0.55), [0, -1, 0]);
  const wrap = track(t, [[0.1, [0.93, -0.34, -0.4]], [0.25, [0.55, 0.02, -0.77]], [0.54, [-0.75, -0.58, -0.4]]]);
  const bowlPole = mix(mix(run.poles.elbowR, pole, ease((t - LEAP) / 0.285)), wrap, recover);
  return {
    hands: { L: add(shL, left), R: add(shR, right) },
    elbowL: leadPole, elbowR: bowlPole,
  };
}

function bowlingHands(p, t, radial = 0) {
  const fore = unit(sub(p.R.hand, p.R.elbow));
  const across = unit(perpPart([0, -1, 0], fore));
  const roll = Math.PI / 2 * ease((t + 0.193) / 0.153);
  p.R.handHint = sub(mul(cross(across, fore), Math.cos(roll)), mul(across, Math.sin(roll)));
  // During the wrap the forearm itself goes across the pitch. Follow its
  // bend plane before that makes the world-space reference singular.
  p.R.handHint = dirs(p.R.handHint, mul(p.R.armN, -1), ease((t - 0.065) / 0.087));
  p.L.handHint = cross([0, 1, 0], sub(p.L.hand, p.L.elbow));
  p.releaseRoll = ease((t + 0.033) / 0.033);
  // A steep trajectory may need a small component along the arm. Give
  // the fingertips that final velocity without stretching the elbow.
  if (t > -0.018 && t < 0) p.fingerReach = HOLD + radial * t * (1 + t / 0.018) ** 2;
  return p;
}

/** Right-arm fast bowler. t = 0 is release. Both launch vectors are in
 * pitch axes, divided by the same bowlerScale as the rendered figure. */
export function bowlerPose(release, t, clock = 0, velocity = DEFAULT_LAUNCH) {
  // Keep the same start and release times. For a slower ball, shorten the
  // approach and spend longer on the gather and delivery stride. Express
  // launch velocity in this same time base before fitting the arm circle.
  const tempo = clamp(len(velocity) / 34, 0.62, 1);
  t *= tempo;
  const G = GAITS.run, D = G.stance * 2 * G.step;
  const distance = c => {
    const tau = Math.max(0, c + RUNUP * tempo), wind = 0.7;
    return APPROACH_SPEED * (tau < wind ? tau * tau / (2 * wind) : tau - wind / 2);
  };
  const mark = -2.835 - distance(LEAP);
  const path = c => [mark + distance(c), 0];
  const { spec: run, go } = onFoot(path, Math.min(t, LEAP), { gait: 'run', beat: LEAP - D / 2, face: [1, 0] });
  run.freeArms = true;
  run.hipC[2] += breath(clock, 0.7).rise * (1 - go);
  const load = ease((t - LEAP + 0.245) / 0.245);
  const gather = add(run.hipC, [0.393, -0.068, 0.558]);
  run.hands.R = mix(run.hands.R, gather, load);
  run.hands.L = mix(run.hands.L, add(gather, [0.048, 0.105, -0.02]), load);
  run.shAx = dirs(run.shAx, [0.47, 0.87, 0.1], load);
  run.poles.elbowL = mix(run.poles.elbowL, [0.05, 0.75, -1], load);
  run.poles.elbowR = mix(run.poles.elbowR, [-0.17, -0.75, -1], load);
  const tall = clamp((release[2] - NATURAL_RELEASE) / 0.035, 0, 1);
  const bodyAt = c => deliveryBody(c, run, tall);
  const arc = releaseArc(release, mul(velocity, 1 / tempo), bodyAt);
  let spec = run;
  if (t >= LEAP) {
    const body = bodyAt(t);
    const feet = deliveryFeet(t, run);
    const { hands, elbowL, elbowR } = deliveryArms(t, run, body, arc);
    spec = {
      ...body, feet, hands, freeArms: true,
      poles: {
        kneeL: [feet.L.toe[0], feet.L.toe[1], 0.2],
        kneeR: [feet.R.toe[0], feet.R.toe[1], 0.2],
        elbowL, elbowR,
      },
    };
  }
  spec.hipC = add(spec.hipC, arc.origin);
  for (const side of ['L', 'R']) {
    spec.hands[side] = add(spec.hands[side], arc.origin);
    spec.feet[side].pos = spec.feet[side].pos.map((x, i) => x + arc.origin[i]);
  }
  spec.gazeAt = [CREASE, 0, 1];
  return bowlingHands(solve(spec), t, arc.radial);
}

// ------------------------------------------------------------------ the others
/**
 * The batter at the bowler's end: bat grounded behind the crease, then
 * backing up a few steps as the ball is bowled.
 */
export function nonStrikerPose(t, clock = 0) {
  const x0 = PITCH.crease - 0.3, y0 = -1.25;
  const path = (c) => [x0 + 1.1 * ease((c + 0.25) / 1.3), y0];
  const m = onFoot(path, t, { gait: 'walk', beat: 0.1, face: [1, 0] });
  const spec = m.spec, br = breath(clock, 1.9);
  // Lean towards the run with a staggered stance and the blade just
  // inside the crease. Lift the bat as the ball leaves the bowler.
  spec.feet.L.pos[0] += 0.09;
  spec.feet.R.pos[0] -= 0.075;
  spec.hipC[2] += (br.rise - 0.041) * (1 - m.go);
  spec.lean = unit([0.22 + 0.06 * m.go, 0.045, 1]);
  spec.hands.L[0] += 0.17;
  spec.hands.L[2] += 0.08;
  const lift = ease((t + 0.04) / 0.28);
  const dir = unit([-0.25 - 0.36 * lift, 0.05, -1]);
  const sh = sub(add(spec.hipC, mul(spec.lean, BODY.spine)), mul(spec.shAx, BODY.shoulderHalf));
  const top = [sh[0] - 0.035, sh[1] - 0.08, -BAT.length * dir[2] + 0.012 + 0.19 * lift + 0.018 * m.go];
  spec.hands.R = add(top, mul(dir, BAT.topHand + 0.04));
  spec.handHint.R = dir;
  const look = (1 - ease((t + 0.38) / 0.52)) * 1.4;
  spec.gazeAt = [x0 + 12 * Math.cos(look), y0 + 12 * Math.sin(look), 1.2];
  spec.bat = { top, dir, edge: unit(perpPart([0, -1, 0], dir)) };
  return solve(spec);
}

/** An umpire, in their own frame like a fielder: standing, hands behind the back. */
export function umpirePose(t, see = {}) {
  const clock = see.clock || 0, who = see.who || 0, br = breath(clock, who);
  const m = onFoot(() => [br.sway, 0], 0, { gait: 'walk', beat: 0, face: [0, 1] });
  const spec = m.spec;
  spec.hipC[2] += br.rise;
  spec.lean = unit([0, 0.03 + br.nod, 1]);
  spec.hands = { L: [-0.07, -0.16, spec.hipC[2] + 0.02], R: [0.07, -0.16, spec.hipC[2] + 0.02] };
  spec.poles.elbowL = [-1, -0.6, 0]; spec.poles.elbowR = [1, -0.6, 0];
  spec.gazeAt = see.ball && t > 0 ? see.ball : [0, 20, 1.0];
  return solve(spec);
}

export const _vec = { add, sub, mul, dot, len, unit, mix, cross, clamp, lerp, ease };
