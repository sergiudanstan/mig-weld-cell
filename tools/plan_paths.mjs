// Offline path planner for the welding T3. Seams: one elbow per weld (approach, start, end and retract are joined by
// linear moves), checked along the whole line. Service points and home: tool yaw + elbow. Jumps: up to one via point at
// travel height. Maximises the minimum clearance of js/clearance.js. Writes js/routes.js.  Usage: node tools/plan_paths.mjs
import { writeFileSync } from "node:fs";
const root = new URL("../js/", import.meta.url).href;
const K = await import(root + "kin.js"), L = await import(root + "layout.js"), C = await import(root + "clearance.js"), S = await import(root + "sim.js");
const R = L.ROBOTS.A, D2R = Math.PI / 180, YAWS = Array.from({ length: 24 }, (_, i) => (i * 15 - 165) * D2R);
const clr = (q) => C.clearanceAt(q, null, { workZone: (pr) => pr.low }).mm;
const zEnd = R.zSafe - R.tool.off[2];
const atZ = (q) => { const v = q.slice(); v[2] = Math.min(0, zEnd - R.zTop); return v; };
const vertical = (q) => { const out = [], top = atZ(q)[2]; for (let k = 0; k <= 8; k++) { const v = q.slice(); v[2] = q[2] + (top - q[2]) * k / 8; out.push(v); } return out; };
function linear(p0, p1, yaw, e) {          // joint samples along a straight TCP line; null if it leaves the workspace or the limits
  const out = []; let prev = null;
  for (let k = 0; k <= 20; k++) {
    const p = p0.map((v, i) => v + (p1[i] - v) * k / 20), q = K.ikTool(p, yaw, e, R);
    if (!q || !K.withinLimits(q, R, 1e-6)) return null;
    if (prev) { q[3] += 2 * Math.PI * Math.round((prev[3] - q[3]) / (2 * Math.PI)); if (Math.abs(q[3]) > R.lim[3]) return null; }
    out.push(q); prev = q;
  }
  return out;
}
const minOver = (qs) => Math.min(...qs.map(clr));
const T = S.targets(), pts = {}, Q = {};
// ---------------------------------------------------------------- 1. welds
for (const sm of L.SEAMS) {
  const yaw = S.seamYaw(sm.side), keys = ["app", "s", "e", "r"].map((k) => `${sm.id}_${k}`);
  let best = null;
  for (const e of [-1, 1]) {
    const lines = [linear(T[keys[0]], T[keys[1]], yaw, e), linear(T[keys[1]], T[keys[2]], yaw, e), linear(T[keys[2]], T[keys[3]], yaw, e)];
    if (lines.some((x) => !x)) continue;
    const qa = K.ikTool(T[keys[0]], yaw, e, R), qr = K.ikTool(T[keys[3]], yaw, e, R);
    const c = Math.min(...lines.map(minOver), minOver(vertical(qa)), minOver(vertical(qr)));
    if (!best || c > best.c) best = { c, e };
  }
  if (!best) throw new Error(`${sm.id}: no elbow reaches the whole weld`);
  for (const k of keys) { pts[k] = [+yaw.toFixed(4), best.e]; Q[k] = K.ikTool(T[k], yaw, best.e, R); }
  console.log(`${sm.id.padEnd(6)} elbow ${best.e}, ${best.c.toFixed(1)} mm along approach, weld and retract`);
}
// ---------------------------------------------------------------- 2. service points
for (const key of ["ream", "spray", "cut"]) {
  let best = null;
  for (const e of [-1, 1]) for (const yaw of YAWS) {
    const q = K.ikTool(T[key], yaw, e, R); if (!q || !K.withinLimits(q, R, 1e-6)) continue;
    const c = minOver(vertical(q)); if (!best || c > best.c + 0.5) best = { c, q, yaw, e };
  }
  if (!best) throw new Error(`${key} unreachable`);
  pts[key] = [+best.yaw.toFixed(4), best.e]; Q[key] = best.q;
  console.log(`${key.padEnd(6)} elbow ${best.e} yaw ${(best.yaw / D2R).toFixed(0)} deg, ${best.c.toFixed(1)} mm`);
}
// ---------------------------------------------------------------- 3. home: clear of the turntable (it turns while the robot waits) and of the structure
let home = null;
for (let x = 0.10; x <= 0.70; x += 0.02) for (let y = -0.36; y <= 0.36; y += 0.02) {
  const d = Math.hypot(x - R.x, y - R.y); if (d > 0.39 || d < 0.16) continue;
  if (Math.hypot(x - L.TT.x, y - L.TT.y) < L.TT.r + 0.10) continue;             // whole torch outside the turning divider
  for (const yaw of YAWS) for (const e of [-1, 1]) {
    const q = K.ikTool([x, y, R.zSafe], yaw, e, R); if (!q || !K.withinLimits(q, R, 1e-6)) continue;
    const k = K.fk(q, R); if (Math.hypot(k.tcp[0] - L.TT.x, k.tcp[1] - L.TT.y) < L.TT.r + 0.06) continue;
    const c = clr(q); if (!home || c > home.c + 0.5) home = { c, q, x, y, yaw, e };
  }
}
pts.home = [+home.yaw.toFixed(4), home.e]; Q.home = home.q;
console.log(`home   (${home.x.toFixed(2)}, ${home.y.toFixed(2)}) elbow ${home.e}, ${home.c.toFixed(1)} mm`);
// ---------------------------------------------------------------- 4. jumps and their via points
const horiz = (qa, qb) => { const seg = K.ptp(qa, qb, [0, 1, 3]); const out = []; for (let k = 0; k <= 30; k++) out.push(K.evalSeg(seg, seg.T * k / 30)); return out; };
const moves = [["home", "tack1_app"], ["tack1_r", "tack2_app"], ["tack2_r", "seam1_app"], ["seam1_r", "seam2_app"], ["seam2_r", "home"], ["home", "ream"], ["ream", "spray"], ["spray", "cut"], ["cut", "home"]];
const vias = {}; let worst = Infinity;
for (const [a, b] of moves) {
  const qa = atZ(Q[a]), qb = atZ(Q[b]); qb[3] += 2 * Math.PI * Math.round((qa[3] - qb[3]) / (2 * Math.PI));
  let pick = { c: minOver(horiz(qa, qb)), via: [] };
  if (pick.c < 15) for (let x = 0.0; x <= 0.65; x += 0.03) for (let y = -0.36; y <= 0.36; y += 0.03) {
    if (Math.hypot(x - R.x, y - R.y) > 0.39 || Math.hypot(x - R.x, y - R.y) < 0.16) continue;
    for (const yo of [0, 1.2, -1.2, Math.PI]) for (const e of [-1, 1]) {
      const v = [+x.toFixed(3), +y.toFixed(3), +(Math.atan2(y - R.y, x - R.x) + yo).toFixed(3), e], q = S.qVia(v);
      if (!q || !K.withinLimits(q, R, 1e-6)) continue;
      const c1 = minOver(horiz(qa, q)); if (c1 <= pick.c + 0.5) continue;
      const c = Math.min(c1, minOver(horiz(q, qb))); if (c > pick.c + 0.5) pick = { c, via: [v] };
    }
  }
  if (pick.via.length) vias[`${a}>${b}`] = pick.via;
  worst = Math.min(worst, pick.c);
  console.log(`  ${a} > ${b}: ${pick.c.toFixed(1)} mm${pick.via.length ? " via " + JSON.stringify(pick.via) : ""}`);
}
console.log(`worst jump ${worst.toFixed(1)} mm`);
writeFileSync(new URL("../js/routes.js", import.meta.url), `// Generated by tools/plan_paths.mjs - do not edit by hand.
// pts: target -> [tool yaw (rad), elbow]; vias: "from>to" -> [[x, y, yaw, elbow]] at travel height; wait: home position.
export const ROUTES = ${JSON.stringify({ A: { pts, vias, wait: [+home.x.toFixed(3), +home.y.toFixed(3)] } })};
`);
console.log("wrote js/routes.js");
