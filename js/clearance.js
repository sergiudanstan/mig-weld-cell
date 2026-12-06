// Coarse clearance model: the T3 (links, torch) as vertical prisms against station boxes.
// The torch neck is tilted 45 deg, so it is approximated by short prisms along the neck; the nozzle end is "low"
// (allowed to come close to the part and the fixture at the weld point).
import { ROBOTS, TT, INNER, FIX, CLAMP, ROOT_Z, PART, GUARD, SERVICE, FEEDER, FUME, TORCH } from "./layout.js";
import { fk } from "./kin.js";

const bx = (name, x0, y0, z0, x1, y1, z1) => [name, [x0, y0, z0], [x1, y1, z1]];
const fx = INNER.x;                                                  // inner fixture centre (yaw 0)
export const OBSTACLES = [
  bx("divider", TT.x - 0.008, -TT.r, 0, TT.x + 0.008, TT.r, TT.top + TT.divH),
  bx("fixture plate", fx + -0.10, FIX.v[0], 0, fx + 0.10, FIX.v[1], FIX.top),
  bx("part base plate", fx - PART.base.L / 2, -PART.base.W / 2, FIX.top, fx + PART.base.L / 2, PART.base.W / 2, ROOT_Z),
  bx("part web", fx - PART.web.L / 2, -PART.web.T / 2, ROOT_Z, fx + PART.web.L / 2, PART.web.T / 2, ROOT_Z + PART.web.H),
  ...CLAMP.us.map((u, i) => bx(`clamp ${i + 1} lever`, fx + u - 0.010, 0.006, ROOT_Z, fx + u + 0.010, CLAMP.pv + 0.012, CLAMP.pz + 0.030)),
  bx("guard front", GUARD.x0, GUARD.y0 - 0.02, 0, GUARD.x1, GUARD.y0, GUARD.h),
  bx("guard back", GUARD.x0, GUARD.y1, 0, GUARD.x1, GUARD.y1 + 0.02, GUARD.h),
  bx("guard right", GUARD.x1, GUARD.y0, 0, GUARD.x1 + 0.02, GUARD.y1, GUARD.h),
  bx("torch service", SERVICE.ream[0] - 0.04, SERVICE.cut[1] - 0.10, 0, SERVICE.cut[0] + 0.04, SERVICE.ream[1] + 0.04, SERVICE.top - 0.03),
  bx("wire feeder", FEEDER.x - 0.11, FEEDER.y - 0.08, FEEDER.z - 0.10, FEEDER.x + 0.11, FEEDER.y + 0.09, FEEDER.z + 0.12),
  bx("fume nozzle", FUME.x - 0.05, FUME.y - 0.03, FUME.z - 0.05, FUME.x + 0.05, FUME.y + 0.18, FUME.z + 0.05),
];
function segRect(a, b, lo, hi) {
  let best = Infinity;
  for (let i = 0; i <= 16; i++) { const s = i / 16, p = [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s]; best = Math.min(best, Math.hypot(Math.max(lo[0] - p[0], 0, p[0] - hi[0]), Math.max(lo[1] - p[1], 0, p[1] - hi[1]))); }
  return best;
}
export function prisms(q, R) {
  const k = fk(q, R), Rz = R.riser, j3 = k.tcp, ze = k.tcp[2], c = Math.cos(k.yaw), s = Math.sin(k.yaw);
  const u = [(j3[0] - k.j2[0]) / R.L2, (j3[1] - k.j2[1]) / R.L2], z2 = [Rz + R.arm2[0], Rz + R.arm2[1]];
  const at = (x, z) => [j3[0] + x * c, j3[1] + x * s, ze + z];        // point on the torch (tool x, z)
  const tip = TORCH.tip, bend = -TORCH.bend, list = [
    { name: "arm 1", a: [R.x, R.y], b: k.j2, r: 0.039, z0: Rz + R.arm1[0], z1: Rz + R.arm1[1] },
    { name: "arm 2 rear", a: [k.j2[0] - u[0] * 0.048, k.j2[1] - u[1] * 0.048], b: [k.j2[0] + u[0] * 0.066, k.j2[1] + u[1] * 0.066], r: 0.0647, z0: z2[0], z1: z2[1] },
    { name: "arm 2 front", a: [k.j2[0] + u[0] * 0.066, k.j2[1] + u[1] * 0.066], b: j3, r: 0.048, z0: z2[0], z1: z2[1] },
    { name: "shaft", a: j3, b: j3, r: 0.010, z0: ze, z1: ze + R.shaftLen },
    { name: "breakaway + torch body", a: j3, b: j3, r: 0.030, z0: ze + bend, z1: ze, tool: true },
  ];
  for (const [f, r, low] of [[0.3, 0.013, false], [0.6, 0.012, false], [0.85, 0.010, true]]) {
    const x = tip[0] * f, z = bend + (tip[2] - bend) * f, p = at(x, z);
    list.push({ name: `torch neck ${Math.round(f * 100)} %`, a: [p[0], p[1]], b: [p[0], p[1]], r, z0: p[2] - 0.016, z1: p[2] + 0.016, tool: true, low });
  }
  return list;
}
// near the weld point the nozzle may touch the part and the fixture: such pairs are skipped by workZone
export function clearanceAt(qA, _qB = null, opt = {}) {
  let best = { mm: Infinity, where: "" };
  for (const pr of prisms(qA, ROBOTS.A)) for (const b of OBSTACLES) {
    if (pr.tool && opt.workZone && opt.workZone(pr, b)) continue;
    const d = Math.hypot(Math.max(0, segRect(pr.a, pr.b, b[1], b[2]) - pr.r), Math.max(0, b[1][2] - pr.z1, pr.z0 - b[2][2])) * 1000;
    if (d < best.mm) best = { mm: d, where: `${pr.name} - ${b[0]}` };
  }
  return best;
}
