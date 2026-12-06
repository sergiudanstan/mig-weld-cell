// Layout of the MIG welding cell. Metres, Z up. Origin: centre of the 1.6 x 0.8 m plate top,
// +x to the right (robot side), -y to the operator.
export const deg = Math.PI / 180;
export const PLATE = { w: 1.6, d: 0.8, t: 0.015, legH: 0.85 };

// 180 deg turntable with a divider: the operator loads the left (outer) fixture while the robot welds the right (inner) one.
// Driven by an ISO 15552 63x200 through a rack on a pinion of radius 200 mm / pi (stroke 200 mm = 180 deg).
export const TT = { x: -0.12, y: 0.0, r: 0.32, baseR: 0.13, baseH: 0.100, plateT: 0.012, fixR: 0.16, divH: 0.45 };
TT.top = TT.baseH + TT.plateT;                                  // turntable plate top
TT.rp = 0.2 / Math.PI;                                           // pinion pitch radius
export const DRIVE = { y: TT.y - TT.rp, z: 0.045, rearX: -0.766, rodRet: 0.368, fj: 0.058, rackL: 0.26 };   // rack on the -y side: +x = counter-clockwise
export const PIN = { x: TT.x, y: -0.25 };                       // lock pin under the turntable plate, bushings at local (0, -/+0.25)
export const ttAngle = (tt) => Math.PI * tt;                     // actuator fraction -> table angle

// fixture (local u radial outward, v tangential), raised on posts so the clamp cylinders fit underneath
export const FIX = { postH: 0.100, plateT: 0.012, u: [-0.10, 0.10], v: [-0.225, 0.08] };
FIX.top = TT.top + FIX.postH + FIX.plateT;
export const PART = { base: { L: 0.176, W: 0.08, T: 0.006 }, web: { L: 0.10, T: 0.006, H: 0.05 } };   // T bracket, web along u
export const ROOT_Z = FIX.top + PART.base.T;                     // fillet weld root height
export function fixturePose(k, theta) {                          // fixture k (0 = A, 1 = B) at table angle theta
  const yaw = theta + k * Math.PI, c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: TT.x + TT.fixR * c, y: TT.y + TT.fixR * s, yaw };
}
export const fixToWorld = (P, u, v) => [P.x + u * Math.cos(P.yaw) - v * Math.sin(P.yaw), P.y + u * Math.sin(P.yaw) + v * Math.cos(P.yaw)];
export const INNER = fixturePose(0, 0);                          // the welding position (same for A at 0 deg and B at 180 deg)

// welds in fixture coordinates: side +1 = on the +v face of the web (torch comes from +v)
export const SEAMS = [
  { id: "tack1", u0: -0.040, u1: -0.040, side: 1, tack: true },
  { id: "tack2", u0: 0.040, u1: 0.040, side: -1, tack: true },
  { id: "seam1", u0: -0.050, u1: 0.050, side: 1 },
  { id: "seam2", u0: 0.050, u1: -0.050, side: -1 },
];
export const WELD = { speed: 0.010, preflow: 0.3, tack: 0.5, crater: 0.4, burnback: 0.1, postflow: 0.5, I: 185, U: 21.5, wfs: 7.5, flowSet: 14, flowMin: 8, leg: 0.004 };

// toggle clamps (two per fixture, at the plate ends): ISO 15552 32x50 on a rear pivot, ISO 8140 rod clevis on a bell crank.
// Geometry in the clamp plane (v, z) of fixture coordinates; psi = lever rotation, 0 = pad on the plate.
export const CLAMP = { us: [-0.085, 0.085], pv: 0.058, padArm: 0.040, b: 0.070, rodEndRet: 0.177, clevis: 0.030, stroke: 0.05, contact: 0.92 };
CLAMP.pz = ROOT_Z + 0.022;
CLAMP.Lr = CLAMP.rodEndRet + CLAMP.clevis;                       // rear pivot -> clevis pin, rod retracted
CLAMP.R = [CLAMP.pv - (CLAMP.Lr + CLAMP.contact * CLAMP.stroke), CLAMP.pz - CLAMP.b];   // horizontal at contact
const drive = (psi) => [CLAMP.pv + CLAMP.b * Math.sin(psi), CLAMP.pz - CLAMP.b * Math.cos(psi)];
export function clampPose(s) {                                   // s = rod extension fraction -> lever angle, cylinder pitch, pin
  const L = CLAMP.Lr + CLAMP.stroke * s, f = (psi) => Math.hypot(drive(psi)[0] - CLAMP.R[0], drive(psi)[1] - CLAMP.R[1]) - L;
  let lo = -80 * deg, hi = 15 * deg;
  for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (f(m) > 0) hi = m; else lo = m; }
  const psi = (lo + hi) / 2, D = drive(psi);
  return { psi, pitch: Math.atan2(D[1] - CLAMP.R[1], D[0] - CLAMP.R[0]), D, pad: [CLAMP.pv - CLAMP.padArm * Math.cos(psi), CLAMP.pz - CLAMP.padArm * Math.sin(psi)] };
}

// torch: FabKit breakaway (84 mm) under the shaft, straight body to 134 mm, 45 deg swan neck; TCP = wire end (12 mm stick-out)
export const TORCH = { breakaway: 0.084, bend: 0.134, tip: [0.071, 0, -0.205], stickout: 0.012 };
export const WIRE_DIR = [Math.SQRT1_2, 0, -Math.SQRT1_2];        // wire direction at the tip, tool coordinates

// Epson T3-401S on a 380 mm pedestal right of the turntable, facing -x
const T3BASE = { L1: 0.225, L2: 0.175, stroke: 0.150, lim: [132 * deg, 141 * deg, 0.150, 360 * deg],
  shaftEnd0: 0.1607, shaftLen: 0.330, arm1: [0.1923, 0.2273], arm2: [0.2362, 0.4127] };
export const ROBOTS = { A: { ...T3BASE, id: "A", x: 0.28, y: 0.0, face: 180 * deg, riser: 0.380, tool: { off: TORCH.tip, grip: 0 }, zSafe: ROOT_Z + 0.075 } };
for (const r of Object.values(ROBOTS)) r.zTop = r.riser + r.shaftEnd0;

// periphery
export const SERVICE = { ream: [0.22, -0.26], spray: [0.30, -0.30], cut: [0.38, -0.26], top: 0.20 };   // torch service station
export const GUARD = { x0: TT.x, x1: 0.79, y0: -0.395, y1: 0.395, h: 0.75, door: [0.30, 0.62] };       // door in the front wall, hinge at x 0.62
export const FEEDER = { x: 0.52, y: 0.30, z: 0.34 };             // wire feeder on a bracket at the back wall
export const FUME = { x: 0.06, y: 0.21, z: 0.34 };               // extraction nozzle
export const STOCK = { x: -0.62, y: -0.22, z: 0.012, n: 4 };     // blanks for the operator on a tray
export const TOTES = { ok: [-0.66, 0.24], ng: [-0.49, 0.29] };
export const CURTAIN = { y: -0.385, x0: -0.75, x1: -0.18 };
export const CAMERA = { x: -0.50, y: 0.0, z: 0.42, post: [-0.56, 0.065] };   // post-weld check, outside the divider's sweep, looking along the web
export const MANIFOLD = [-0.25, 0.355];
export const FRL = { x: -0.70, y: 0.36 };
export const CABINET = { x: 1.13, y: 0.02, z: -(PLATE.legH + PLATE.t) };   // floor-standing, right of the table
export const POWER = { x: -1.07, y: 0.05, z: -(PLATE.legH + PLATE.t) };    // MIG power source on the floor, left
export const BOTTLE = { x: -1.07, y: 0.47, r: 0.10, h: 1.30 };
