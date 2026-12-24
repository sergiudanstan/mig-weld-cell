// Deterministic simulator of the MIG welding cell: turntable sequence of the PLC, operator, T3 welding program
// (SPEL+ semantics, linear Move for the seams), MIG power source and shielding gas, generic valve / cylinder model, parts.
// Runs in the browser and in Node (tests). Frames every 10 ms plus an event log.
import { ROBOTS, TT, INNER, SEAMS, WELD, PART, ROOT_Z, FIX, SERVICE, STOCK, TOTES, WIRE_DIR, fixturePose, fixToWorld, ttAngle, deg } from "./layout.js";
import { ik, ptp, evalSeg, ikTool, tcpOf, withinLimits } from "./kin.js";
import { RUNS, LN, IO_NAMES, STEP_INDEX, VALVES, ACTUATORS, TUBES } from "./data.js";
import { ROUTES } from "./routes.js";

export const DT = 0.001, FRAME_DT = 0.01;
const lerp = (a, b, s) => a + (b - a) * s, R = ROBOTS.A;
let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ---------------------------------------------------------------- robot targets (inner fixture, nominal part)
export const seamYaw = (side) => (side > 0 ? -Math.PI / 2 : Math.PI / 2);          // torch points at the web
export function seamPoint(sm, u, P = INNER, dyaw = 0) {                             // weld root point in world coordinates
  const v = sm.side * (PART.web.T / 2 + 0.001), c = Math.cos(dyaw), s = Math.sin(dyaw);
  const [x, y] = fixToWorld(P, u * c - v * s, u * s + v * c);
  return [x, y, ROOT_Z];
}
const back = (p, yaw, d) => [p[0] - d * WIRE_DIR[0] * Math.cos(yaw), p[1] - d * WIRE_DIR[0] * Math.sin(yaw), p[2] - d * WIRE_DIR[2]];   // back along the wire
export function targets() {
  const t = {}, w = ROUTES.A?.wait || [0.33, 0.22];
  t.home = [w[0], w[1], R.zSafe];
  for (const sm of SEAMS) {
    const yaw = seamYaw(sm.side), p0 = seamPoint(sm, sm.u0), p1 = seamPoint(sm, sm.u1);
    t[`${sm.id}_app`] = back(p0, yaw, 0.025); t[`${sm.id}_s`] = p0; t[`${sm.id}_e`] = p1; t[`${sm.id}_r`] = back(p1, yaw, 0.025);
  }
  for (const k of ["ream", "spray", "cut"]) t[k] = [SERVICE[k][0], SERVICE[k][1], SERVICE.top + 0.012];
  return t;
}
export function yawOf(key) {
  const sm = SEAMS.find((s) => key.startsWith(s.id + "_"));
  if (sm) return seamYaw(sm.side);
  return ROUTES.A?.pts?.[key]?.[0] ?? (key === "home" ? Math.PI / 2 : 0);
}
export const elbowOf = (key) => ROUTES.A?.pts?.[key]?.[1] ?? (SEAMS.find((s) => key.startsWith(s.id + "_")) ? 1 : -1);
export function qTarget(key, p = targets()[key], yaw = yawOf(key)) { return ikTool(p, yaw, elbowOf(key), R); }
export const qVia = (v) => ik([v[0], v[1], R.zSafe - R.tool.off[2], v[2]], v[3], R);
const unwrap = (a, ref) => a + 2 * Math.PI * Math.round((ref - a) / (2 * Math.PI));

export function simulate(runId = "normal", opts = {}) {
  const run = RUNS.find((r) => r.id === runId) || RUNS[0], F = run.fault || {};
  const nParts = opts.parts ?? 4;
  seed = 12345;
  const io = Object.fromEntries(IO_NAMES.map((n) => [n, false]));
  io.ESTOP_OK = true; io.LC_CLEAR = true; io.DOOR_CLOSED = true; io.TORCH_OK = true;
  const events = [], frames = [], seams = [];
  let t = 0, hold = null;
  const log = (text, kind = "") => events.push({ t: +t.toFixed(3), text, kind });

  // ------------------------------------------------------------ parts: blanks on the stock tray
  const PRT = Array.from({ length: STOCK.n }, (_, k) => ({ id: k, state: "stock", pose: [STOCK.x - 0.1275 + 0.085 * k, STOCK.y, STOCK.z, Math.PI / 2], fix: null, dyaw: 0, welds: {}, ng: false, dest: null }));
  if (F.crash) PRT[F.crash - 1].dyaw = -8 * deg;              // turned towards the torch side of tack 1
  const fx = [null, null];                              // part on fixture A / B

  // ------------------------------------------------------------ pneumatics
  const pn = { pSup: 0, spool: {}, pend: {}, p: {}, toP: {}, closed: {} };
  for (const v of VALVES) pn.spool[v.id] = v.type === "C" ? "c" : v.type === "D" ? "b" : "a";
  pn.spool.qm3 = "a"; pn.spool.qm4 = "a";               // clamps start open
  for (const k of TUBES) { pn.p[k] = 0; pn.toP[k] = false; }
  const A = Object.fromEntries(Object.keys(ACTUATORS).map((k) => [k, 0]));
  A.pin = 1;                                            // table locked at the start

  // ------------------------------------------------------------ welding set
  const W = { flow: 0, I: 0, U: 0, arc: false, strikeAt: null, lastArc: -99, fanOn: false, fanSince: -1 };

  // ------------------------------------------------------------ robot
  const r = { q: qTarget("home"), at: "home", segs: [], lin: null, tm: 0, rate: 1, line: -1, disp: "", err: null, prog: null, tEnd: 0, crash: false, parts: 0, cur: null };
  function qAt(time) {
    if (r.lin) {
      const L = r.lin, s = evalSeg({ q0: [0], q1: [1], T: L.T, ta: L.ta }, Math.min(time, L.T))[0];
      const p = L.p0.map((v, i) => lerp(v, L.p1[i], s)), q = ikTool(p, L.yaw, L.elbow, R);
      if (!q) return L.qPrev; q[3] = unwrap(q[3], L.qPrev[3]); L.qPrev = q; return q;
    }
    const q = r.q.slice();
    for (let j = 0; j < 4; j++) { let s = null; for (const g of r.segs) if (g.joints.includes(j) && g.t0 <= time && (!s || g.t0 >= s.t0)) s = g; if (s) q[j] = evalSeg(s.seg, time - s.t0)[j]; }
    return q;
  }
  const tcp = () => tcpOf(qAt(r.tm), R);
  function* waitMotion() { while ((r.segs.length || r.lin) && r.tm < r.tEnd) { if (r.abortMove) break; yield; } r.q = qAt(Math.min(r.tm, r.tEnd)); r.segs = []; r.lin = null; r.abortMove = false; }
  function* waitT(d) { let w = 0; while (w < d) { if (r.rate > 0.5) w += DT; yield; } }
  function* waitSw(name, timeout = Infinity, want = true) { let w = 0; while (io[name] !== want) { if (w >= timeout) return false; w += DT; yield; } return true; }
  function* jump(key, label, p = null, yaw = null) {
    const q0 = r.q.slice(), qt = p ? ikTool(p, yaw, elbowOf(key), R) : qTarget(key);
    if (!qt || !withinLimits(qt, R, 1e-6)) throw new Error(`robot: target ${key} unreachable`);
    qt[3] = unwrap(qt[3], q0[3]); if (Math.abs(qt[3]) > R.lim[3]) qt[3] -= Math.sign(qt[3]) * 2 * Math.PI;
    const up = Math.max(Math.min(0, R.zSafe - R.tool.off[2] - R.zTop), q0[2]);
    const A_ = ptp(q0, [q0[0], q0[1], up, q0[3]], [2]);
    let t0 = 0; if (A_.T > 0) { t0 = A_.T; for (let s = 0; s <= A_.T; s += 0.002) if (evalSeg(A_, s)[2] >= Math.min(up, q0[2] + 0.02)) { t0 = s; break; } }
    const segs = [{ joints: [2], t0: 0, seg: A_ }]; let prev = [q0[0], q0[1], up, q0[3]];
    const vias = (ROUTES.A?.vias?.[`${r.at}>${key}`] || []).map((v) => qVia(v)).filter(Boolean);
    for (const qv of [...vias, qt]) { qv[3] = unwrap(qv[3], prev[3]); const H = ptp(prev, [qv[0], qv[1], up, qv[3]], [0, 1, 3]); segs.push({ joints: [0, 1, 3], t0, seg: H }); t0 += H.T; prev = [qv[0], qv[1], up, qv[3]]; }
    const tC = Math.max(A_.T, t0 - (vias.length ? 0 : 0.15 * segs[segs.length - 1].seg.T));
    segs.push({ joints: [2], t0: tC, seg: ptp([qt[0], qt[1], up, qt[3]], [qt[0], qt[1], qt[2], qt[3]], [2]) });
    r.segs = segs; r.lin = null; r.tm = 0; r.tEnd = Math.max(...segs.map((g) => g.t0 + g.seg.T)); r.disp = label;
    yield* waitMotion(); r.at = key;
  }
  function* move(p1, yaw, elbow, speed, label, key = null) {           // linear TCP move at constant tool yaw
    const p0 = tcp().slice(0, 3), d = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]), a = 0.5;
    const ta = Math.min(speed / a, Math.sqrt(d / a)), T = d < 1e-6 ? 0 : (d - a * ta * ta) / Math.max(1e-9, a * ta) + 2 * ta;
    r.lin = { p0, p1, yaw, elbow, T, ta, qPrev: r.q.slice(), d }; r.segs = []; r.tm = 0; r.tEnd = T; r.disp = label;
    yield* waitMotion(); if (key) r.at = key;
  }
  function error(code, text) { r.err = { code, text }; r.prog = null; io.ARC_ON = false; io.GAS_ON = false; log(`robot: error ${code} - ${text}`, "fault"); }
  function* weld(sm, part) {
    const P = fixturePose(part.fix, ttAngle(A.tt)), yaw = seamYaw(sm.side), elbow = elbowOf(`${sm.id}_s`);
    const short = F.shortSeam && F.shortSeam.part === part.id + 1 && F.shortSeam.seam === sm.id, u1 = short ? sm.u0 + (sm.u1 - sm.u0) * F.shortSeam.frac : sm.u1;
    const p0 = seamPoint(sm, sm.u0, P), p1 = seamPoint(sm, u1, P),   // the program uses the taught (nominal) points
      name = sm.tack ? `tack ${sm.id.slice(-1)}` : `seam ${sm.id.slice(-1)}`;
    r.line = LN.jump; yield* jump(`${sm.id}_app`, `robot: to ${name} of part ${part.id + 1}`, back(p0, yaw, 0.025), yaw);
    r.line = LN.move;
    if (F.crash === part.id + 1 && sm.id === "tack1") {                 // crooked part: the nozzle hits the web on the way in
      const pc = back(p0, yaw, 0.010); r.disp = `robot: approach ${name}`; const g = move(pc, yaw, elbow, 0.05, r.disp);
      for (;;) { const s = g.next(); if (s.done) break; yield; }
      io.TORCH_OK = false; r.crash = true; r.rate = 0; log("torch breakaway: the gas nozzle hit the crooked part, TORCH_OK off", "fault"); error(9103, "torch collision (breakaway open)"); return false;
    }
    yield* move(p0, yaw, elbow, 0.05, `robot: approach ${name}`);
    r.line = LN.gas; io.GAS_ON = true; yield* waitT(WELD.preflow);
    r.line = LN.gaschk; if (!(yield* waitSw("GAS_OK", 2.0))) { error(9101, "gas flow low (GAS_OK not on within 2 s)"); return false; }
    r.line = LN.arc; io.ARC_ON = true; r.disp = `robot: arc on, ${name}`;
    if (!(yield* waitSw("ARC_OK_R", 0.5))) { error(9102, "arc did not strike"); return false; }
    const rec = { part: part.id, seam: sm.id, tStart: +t.toFixed(3), tEnd: null, u0: sm.u0, u1: sm.u1, uEnd: sm.u0, side: sm.side, tack: !!sm.tack, ok: false };
    seams.push(rec); r.cur = rec;
    r.line = LN.weld;
    if (sm.tack) yield* waitT(WELD.tack);
    else {
      const g = move(p1, yaw, elbow, WELD.speed, `robot: welding ${name} of part ${part.id + 1}, 10 mm/s`);
      const uNow = () => { const c = tcp(), Pn = fixturePose(part.fix, ttAngle(A.tt)); return (c[0] - Pn.x) * Math.cos(Pn.yaw) + (c[1] - Pn.y) * Math.sin(Pn.yaw); };
      for (;;) {
        if (!io.ARC_OK_R && !r.arcLost) { r.arcLost = true; rec.tEnd = +t.toFixed(3); rec.uEnd = uNow(); }
        if (r.arcLost && r.rate > 0.5 && io.DOOR_CLOSED && !P.doorWait) r.abortMove = true;
        const s = g.next(); if (s.done) break; yield;
      }
      if (!r.arcLost) rec.uEnd = uNow();
    }
    if (r.arcLost) {                                                    // door opened: arc gone, abort the part after RESET
      io.ARC_ON = false; io.GAS_ON = false; rec.tEnd = rec.tEnd ?? +t.toFixed(3); r.cur = null; r.arcLost = false; part.ng = true;
      log(`robot: arc lost in ${name}, part ${part.id + 1} aborted (WELD_NG)`, "fault");
      r.line = LN.retract; yield* move(back(tcp().slice(0, 3), yaw, 0.03), yaw, elbow, 0.05, "robot: retract"); return "ng";
    }
    if (sm.tack) rec.uEnd = sm.u0;
    r.line = LN.crater; yield* waitT(WELD.crater); io.ARC_ON = false; rec.tEnd = +t.toFixed(3); rec.ok = true; r.cur = null; yield* waitT(WELD.burnback);
    r.line = LN.post; yield* waitT(WELD.postflow); io.GAS_ON = false;
    log(`${name} of part ${part.id + 1} done`);
    r.line = LN.retract; yield* move(back(sm.tack ? p0 : p1, yaw, 0.025), yaw, elbow, 0.05, "robot: retract along the torch");
    return true;
  }
  function* program() {
    r.line = LN.motor; log("robot: program main started"); yield;
    for (;;) {
      r.line = LN.wreq; io.HOME = true; r.disp = "robot: at home, waiting for WELD_REQ"; yield* waitSw("WELD_REQ"); io.HOME = false;
      const part = fx[P.inner];
      let res = true;
      for (const sm of SEAMS) { r.line = LN.for; res = yield* weld(sm, part); if (res !== true) break; }
      if (res === false) return;
      r.line = LN.home; yield* jump("home", "robot: back to home"); io.HOME = true; io.WELD_NG = res === "ng"; io.WELD_DONE = true; r.parts++;
      log(`robot: part ${part.id + 1} ${res === "ng" ? "aborted (NG)" : "welded"}`, res === "ng" ? "fault" : "");
      r.line = LN.wrel; yield* waitSw("WELD_REQ", Infinity, false); io.WELD_DONE = false; io.WELD_NG = false;
      if (r.parts % 4 === 0) {
        io.HOME = false;
        r.line = LN.tream; yield* jump("ream", "robot: torch service, nozzle reamer"); io.Y_REAM = true; yield* waitT(1.2); io.Y_REAM = false;
        r.line = LN.tspray; yield* jump("spray", "robot: anti-spatter spray"); io.Y_SPRAY = true; yield* waitT(0.3); io.Y_SPRAY = false;
        r.line = LN.tcut; yield* jump("cut", "robot: cut the wire"); io.Y_CUT = true; yield* waitT(0.15); io.Y_CUT = false; yield* waitT(0.1);
        r.line = LN.home; yield* jump("home", "robot: back to home"); io.HOME = true;
      }
    }
  }

  // ------------------------------------------------------------ operator (load side)
  const O = { busy: false, gen: null, loads: 0, unloaded: 0 };
  function* carry(part, to, dur, toState) {
    const from = part.pose.slice(); part.state = "op"; let s = 0;
    while (s < 1) { s = Math.min(1, s + DT / dur); const e = s * s * (3 - 2 * s); part.pose = [lerp(from[0], to[0], e), lerp(from[1], to[1], e), lerp(from[2], to[2], e) + 0.12 * Math.sin(Math.PI * e), lerp(from[3], to[3], e)]; yield; }
    part.state = toState;
  }
  function* operator(outer) {
    const P = fixturePose(outer, ttAngle(A.tt)), cur = fx[outer];
    if (cur) {
      // --perturb: the camera verdict is ignored
      const ng = opts.perturb ? !!cur.ng : cur.ng || cur.camNG || !SEAMS.every((s) => cur.welds[s.id]); const dest = ng ? TOTES.ng : TOTES.ok, n = ng ? PRT.filter((p) => p.dest === "ng").length : PRT.filter((p) => p.dest === "ok").length;
      yield* waitT(0.4); fx[outer] = null; cur.fix = null; cur.dest = ng ? "ng" : "ok";
      yield* carry(cur, [dest[0], dest[1] + 0.02 * n - 0.03, 0.03 + 0.012 * n, Math.PI / 2], 1.4, ng ? "bin" : "tote");
      O.unloaded++; log(`operator: part ${cur.id + 1} into the ${ng ? "reject bin" : "good parts box"}`, ng ? "fault" : "");
    }
    if (O.loads < nParts) {
      O.loads++;
      if (F.missing === O.loads) { O.missingNow = true; log("operator: presses START without putting a blank in", "fault"); yield* waitT(0.6); }
      else {
        const part = PRT.find((p) => p.state === "stock"); yield* waitT(0.3);
        yield* carry(part, [P.x, P.y, FIX.top, P.yaw + part.dyaw], 1.6, "fix"); part.fix = outer; fx[outer] = part;
        log(`operator: blank ${part.id + 1} into fixture ${"AB"[outer]}${part.dyaw ? " (placed crooked)" : ""}`, part.dyaw ? "fault" : "");
      }
    }
    yield* waitT(0.4); io.START = true; yield* waitT(0.2); io.START = false;
  }

  // ------------------------------------------------------------ PLC
  const P = { M: "T0", MIn: 0, MEnt: false, inner: 0, idx: 0, lcHeld: false, resetAt: null, done: 0 };
  const outerOf = () => 1 - P.inner, X = () => "AB"[outerOf()], Xi = () => "AB"[P.inner];
  const MS = {
    T0: { enter: () => { io.Y_AIR = true; io.H_AMBER = true; P.startAt = 0.4; }, wait: () => io.AIR_OK && t > 0.6, next: () => { io.R_RUN = true; io.H_AMBER = false; io.H_GREEN = true; return "T1"; } },
    T1: { enter: () => { O.gen = operator(outerOf()); }, wait: () => !O.gen && P.started, next: () => { P.started = false; return fx[outerOf()] || O.missingNow ? "T2" : "T4"; } },
    T2: { enter: () => { O.missingNow = false; io[`Y_C${X()}_OPEN`] = false; io[`Y_C${X()}_CLOSE`] = true; }, wait: () => io[`C${X()}_CLOSED`] || io[`C${X()}_OVER`], timeout: 1.5, next: "T3" },
    T3: { dwell: 0.25, wait: () => { if (io[`C${X()}_OVER`] && !hold) { hold = `part missing in fixture ${X()} (clamp over-travel)`; io.H_RED = true; io.H_GREEN = false; log(`PLC: ${hold}`, "fault"); } return io[`C${X()}_CLOSED`] && !io[`C${X()}_OVER`]; }, next: "T4" },
    T4: { wait: () => io.RA_HOME && (!io.RA_WELD_REQ || io.RA_DONE), next: () => { if (io.RA_WELD_REQ) { io.RA_WELD_REQ = false; if (io.RA_NG && fx[P.inner]) fx[P.inner].ng = true; } return "T4b"; } },
    T4b: { wait: () => !io.RA_DONE && io.RA_HOME, next: () => (!fx[0] && !fx[1] && O.loads >= nParts ? "T9" : "T5") },
    T5: { wait: () => io.LC_CLEAR, next: () => { io.Y_UNLOCK = true; return "T5b"; } },
    T5b: { wait: () => io.PIN_OUT, timeout: 1.0, next: () => { P.dir = A.tt < 0.5 ? "FWD" : "REV"; return "T6"; } },
    T6: { enter: () => { io[`Y_TT_${P.dir}`] = true; log(`PLC: table turns to ${P.dir === "FWD" ? 180 : 0} deg`); }, wait: () => (P.dir === "FWD" ? io.TT_180 : io.TT_0), timeout: 4.0, next: () => { io.Y_TT_FWD = io.Y_TT_REV = false; P.idx++; return "T7"; } },
    T7: { enter: () => { io.Y_UNLOCK = false; }, wait: () => io.PIN_IN, timeout: 1.0, next: () => { P.inner = 1 - P.inner; return fx[outerOf()] ? "TC" : "T8"; } },
    TC: { enter: () => { io.CAM_TRIG = true; }, wait: () => io.CAM_OK || io.CAM_NG, timeout: 1.0, next: () => { io.CAM_TRIG = false; return "T8"; } },
    T8: { enter: () => { const pin = fx[P.inner]; if (pin && !pin.welded) io.RA_WELD_REQ = true; if (fx[outerOf()]) { io[`Y_C${X()}_CLOSE`] = false; io[`Y_C${X()}_OPEN`] = true; } },
      wait: () => !fx[outerOf()] || io[`C${X()}_OPEN`], timeout: 1.5, next: () => { io[`Y_C${X()}_OPEN`] = false; return O.loads >= nParts && !fx[0] && !fx[1] ? "T9" : "T1"; } },
    T9: { enter: () => { io.H_GREEN = false; io.H_AMBER = true; log("PLC: batch complete"); P.batchDone = true; }, wait: () => false },
  };
  function runSM() {
    const st = MS[P.M];
    if (!P.MEnt) { P.MEnt = true; P.MIn = t; if (st.enter) st.enter(); return; }
    const el = t - P.MIn;
    if (st.dwell && el < st.dwell) return;                          // let the clamps settle before reading the sensors
    if (st.wait && !st.wait()) {
      if (st.timeout && el > st.timeout && !hold) { hold = `step timeout in ${P.M} after ${st.timeout} s`; io.H_RED = true; io.H_GREEN = false; log(`PLC: ${hold}`, "fault"); }
      return;
    }
    P.M = typeof st.next === "function" ? st.next() : st.next; P.MEnt = false;
  }
  function plcScan() {
    io.RESET = P.resetAt !== null && t >= P.resetAt && t < P.resetAt + 0.2;
    if (io.START && P.M === "T1") P.started = true;
    if (r.err && !hold) { hold = r.err.code === 9101 ? "gas flow low: change the gas bottle" : `robot error ${r.err.code}`; if (r.err.code === 9101) io.H_AMBER = true; else io.H_RED = true; io.H_GREEN = false; log(`PLC: ${hold}`, "fault"); }
    // light curtain while turning: both coils off (closed centre holds the table) until clear + RESET
    if (P.M === "T6" && (!io.LC_CLEAR || P.lcHeld)) {
      if (!P.lcHeld) { P.lcHeld = true; io.Y_TT_FWD = io.Y_TT_REV = false; log("PLC: light curtain broken while turning, table held (5/3 closed centre)", "fault"); }
      if (io.LC_CLEAR && io.RESET) { P.lcHeld = false; io[`Y_TT_${P.dir}`] = true; log("operator presses RESET: the table finishes its turn"); }
      if (P.lcHeld) return;
    }
    runSM();
    if (O.gen) { const s = O.gen.next(); if (s.done) O.gen = null; }
    // gas check and fan (PLC)
    io.RA_GAS_OK = W.flow >= WELD.flowMin || !!opts.perturb; io.GAS_OK = io.RA_GAS_OK;   // --perturb: gas check bypassed
    if (io.GAS_ON && !W.fanOn) { W.fanOn = true; io.Y_FAN = true; }
    if (W.fanOn && !io.GAS_ON && t - W.lastArc > 20) { W.fanOn = false; io.Y_FAN = false; }
    io.R_ERROR = !!r.err;
  }

  // ------------------------------------------------------------ physics
  function valvesTick() {
    pn.pSup += ((io.Y_AIR ? 1 : 0) - pn.pSup) * Math.min(1, DT / (io.Y_AIR ? 0.15 : 0.04));
    const ok = pn.pSup > 0.68; if (ok !== io.AIR_OK) { io.AIR_OK = ok; log(`AIR_OK ${ok ? "on" : "off"}`); }
    for (const v of VALVES) {
      const c14 = v.coils.c14 ? io[v.coils.c14] : false, c12 = v.coils.c12 ? io[v.coils.c12] : false;
      let want = pn.spool[v.id];
      if (v.type === "S" || v.type === "F") want = c14 ? "b" : "a";
      else if (v.type === "D") want = c14 && !c12 ? "b" : c12 && !c14 ? "a" : want;
      else want = c14 && !c12 ? "b" : c12 && !c14 ? "a" : "c";
      if (want !== pn.spool[v.id]) { pn.pend[v.id] ??= t + 0.012; if (t >= pn.pend[v.id]) { pn.spool[v.id] = want; delete pn.pend[v.id]; } } else delete pn.pend[v.id];
      const sp = pn.spool[v.id];
      for (const port of ["4", "2"]) {
        const k = v[`out${port}`]; if (!k) continue;
        pn.closed[k] = sp === "c"; pn.toP[k] = !pn.closed[k] && (port === "4" ? sp === "b" : sp === "a");
        if (pn.closed[k]) continue;
        pn.p[k] += ((pn.toP[k] ? pn.pSup : 0) - pn.p[k]) * Math.min(1, DT / (pn.toP[k] ? 0.015 : 0.05));
      }
    }
  }
  const drive = (act) => {
    const v = VALVES.find((x) => x.act === act), a = ACTUATORS[act];
    if (v.type === "F") return (pn.p[v.out4] ?? 0) > 0.25 ? 1 : -1;
    const e = a.extendOn === "2" ? "2" : "4", pe = pn.p[v[`out${e}`]] ?? 0, pr = pn.p[v[`out${e === "4" ? "2" : "4"}`]] ?? 0;
    return pe - pr > 0.25 ? 1 : pr - pe > 0.25 ? -1 : 0;
  };
  function actuatorsTick() {
    for (const [k, a] of Object.entries(ACTUATORS)) {
      const d = drive(k); if (!d) continue;
      const v = VALVES.find((x) => x.act === k);
      if (v.type === "C" && pn.spool[v.id] === "c") continue;                           // closed centre: both chambers shut, cylinder held
      if (k === "tt" && A.pin > 0.05) continue;                                          // pin in: the table cannot move
      let lim = 1;
      if (d > 0 && (k === "clampA" || k === "clampB")) { const f = fx[k === "clampA" ? 0 : 1]; if (f && f.state === "fix") lim = 0.92; }
      const rate = DT / a.t[d > 0 ? 0 : 1] * Math.sqrt(Math.max(0.05, pn.pSup));
      A[k] = d > 0 ? Math.min(lim, A[k] + rate) : Math.max(0, A[k] - rate);
    }
    io.TT_0 = A.tt < 0.005; io.TT_180 = A.tt > 0.995; io.PIN_IN = A.pin > 0.97; io.PIN_OUT = A.pin < 0.03;
    for (const [x, k] of [["A", "clampA"], ["B", "clampB"]]) { io[`C${x}_OPEN`] = A[k] < 0.03; io[`C${x}_CLOSED`] = A[k] > 0.88 && A[k] < 0.97; io[`C${x}_OVER`] = A[k] > 0.975; }
    io.CUT_RET = A.cutter < 0.03;
  }
  function weldTick() {
    // safety relay: door, E-stop and torch breakaway enable the arc (hard-wired)
    const enable = (io.DOOR_CLOSED || opts.perturb) && io.ESTOP_OK && io.TORCH_OK;   // --perturb: door bypassed
    const target = io.GAS_ON ? (F.gasLow && (fx[P.inner]?.id ?? 0) + 1 >= F.gasLow ? 5.2 : WELD.flowSet) : 0;
    W.flow += (target - W.flow) * Math.min(1, DT / 0.08);
    if (io.ARC_ON && enable && W.flow > 2) { if (W.strikeAt === null) W.strikeAt = t + 0.06; } else W.strikeAt = null;
    const arc = W.strikeAt !== null && t >= W.strikeAt;
    if (arc !== W.arc) { W.arc = arc; if (!arc && io.ARC_ON && !enable) log("safety relay: arc enable removed, arc off", "fault"); }
    if (arc) W.lastArc = t;
    const noise = () => (rnd() - 0.5);
    W.I = arc ? WELD.I + 9 * noise() + (t - W.strikeAt < 0.05 ? 60 : 0) : Math.max(0, W.I - DT * 4000);
    W.U = arc ? WELD.U + 1.2 * noise() : (io.ARC_ON && enable ? 48 : 0);
    io.ARC_OK = arc; io.ARC_OK_R = arc;
    if (W.fanOn && W.fanSince < 0) W.fanSince = t; if (!W.fanOn) W.fanSince = -1;
    io.FAN_OK = W.fanOn && t - W.fanSince > 0.3;
  }
  // ------------------------------------------------------------ parts, faults, robot, wiring
  const cam = { due: null, flashUntil: -1 };
  function cameraTick() {                                           // -BF1: bead presence and length of every weld of the part at the unload side
    if (io.CAM_TRIG && cam.due === null && !io.CAM_OK && !io.CAM_NG) { cam.due = t + 0.25; cam.flashUntil = t + 0.12; }
    if (!io.CAM_TRIG) { io.CAM_OK = io.CAM_NG = false; cam.due = null; }
    if (cam.due !== null && t >= cam.due) {
      cam.due = -1; const part = fx[outerOf()];
      const bad = SEAMS.map((sm) => { const rec = seams.filter((x) => x.part === part.id && x.seam === sm.id).pop(); if (!rec || rec.tEnd === null) return `${sm.id} missing`;
        const len = sm.tack ? (rec.ok ? 0.006 : 0) : Math.abs(rec.uEnd - rec.u0); const need = sm.tack ? 0.004 : Math.abs(sm.u1 - sm.u0) - 0.005;
        return len < need ? `${sm.id} ${(len * 1000).toFixed(0)} mm (min ${(need * 1000).toFixed(0)})` : null; }).filter(Boolean);
      part.camNG = bad.length > 0; io.CAM_OK = !part.camNG; io.CAM_NG = part.camNG;
      if (part.camNG) { io.H_AMBER = true; } else if (!hold) io.H_AMBER = false;
      log(`camera -BF1: part ${part.id + 1} ${bad.length ? "NG - " + bad.join(", ") : "OK - 2 tacks, 2 seams of 100 mm"}`, bad.length ? "fault" : "");
    }
  }
  function partsTick() {
    for (const p of PRT) if (p.state === "fix") { const Pf = fixturePose(p.fix, ttAngle(A.tt)); p.pose = [Pf.x, Pf.y, FIX.top, Pf.yaw + p.dyaw]; }
    for (const s of seams) if (s.ok) PRT[s.part].welds[s.seam] = true;
    for (const p of PRT) if (!p.welded && SEAMS.every((s) => p.welds[s.id])) p.welded = true;
  }
  function robotTick() {
    io.WELD_REQ = io.RA_WELD_REQ; io.TORCH_OK_R = io.TORCH_OK;
    // door fault: opened during seam 1 of the given part
    if (F.door && !P.doorDone && r.cur && r.cur.part === F.door - 1 && r.cur.seam === "seam1" && t - r.cur.tStart > 4) { P.doorDone = true; io.DOOR_CLOSED = false; P.doorAt = t; log("maintenance door opened: DOOR_CLOSED off", "fault"); }
    if (P.doorAt !== undefined && !io.DOOR_CLOSED && t > P.doorAt + 2.5) { io.DOOR_CLOSED = true; P.resetAt = t + 0.8; P.doorWait = true; log("door closed again: waiting for RESET"); }
    if (P.doorWait && io.RESET) { P.doorWait = false; log("operator presses RESET: robot resumes"); }
    // light curtain fault: broken during the given turn
    if (F.curtain && !P.lcDone && P.M === "T6" && P.idx === F.curtain - 1 && A.tt > 0.3 && A.tt < 0.7) { P.lcDone = true; io.LC_CLEAR = false; P.lcAt = t; log("operator reaches into the load area: LC_CLEAR off", "fault"); }
    if (P.lcAt !== undefined && !io.LC_CLEAR && t > P.lcAt + 1.2) { io.LC_CLEAR = true; P.resetAt = t + 0.8; log("hand out of the light curtain: waiting for RESET"); }
    const stop = !io.DOOR_CLOSED || P.doorWait || r.crash;
    r.rate = r.crash ? 0 : stop ? Math.max(0, r.rate - DT / 0.08) : Math.min(1, r.rate + DT / 0.12);
    if (r.segs.length || r.lin) r.tm += DT * r.rate;
    if (!r.prog && !r.started && io.R_RUN) { r.started = true; r.prog = program(); }
    if (r.prog && r.rate > 0.5) { const s = r.prog.next(); if (s.done) r.prog = null; }
    io.RA_HOME = io.HOME; io.RA_DONE = io.WELD_DONE; io.RA_NG = io.WELD_NG;
  }
  function lineState(k) {
    if (k === "T00") return "air";
    if (k === "T01") return pn.pSup > 0.05 ? (io.Y_AIR ? "air" : "exh") : "vent";
    if (pn.closed[k]) return pn.p[k] > 0.1 ? "trap" : "vent";
    if (pn.toP[k]) return pn.pSup > 0.1 ? "air" : "vent";
    return pn.p[k] > 0.08 ? "exh" : "vent";
  }
  const r5 = (a) => a.map((v) => +v.toFixed(4));
  function record() {
    frames.push({
      t: +t.toFixed(3), step: STEP_INDEX[P.M.replace(/b$/, "")] ?? 0, plc: P.M, qA: qAt(r.tm), line: r.line, disp: r.disp, act: { ...A }, pSup: pn.pSup, spool: { ...pn.spool },
      lines: TUBES.map(lineState).join(","), io: IO_NAMES.map((n) => (io[n] ? 1 : 0)).join(""), PR: PRT.map((p) => r5(p.pose)),
      ai: [+W.I.toFixed(1), +W.U.toFixed(2), +W.flow.toFixed(2)], arc: W.arc, gas: io.GAS_ON, crash: r.crash, hold, err: r.err?.code || 0, rate: r.rate, inner: P.inner,
      camFlash: t < cam.flashUntil, good: PRT.filter((p) => p.state === "tote").length, reject: PRT.filter((p) => p.state === "bin").length, fan: W.fanOn,
    });
  }
  let nextFrame = 0, endAt = null, lastSig = "", lastProgress = 0;
  for (let n = 0; n < 600000; n++) {
    plcScan(); robotTick(); valvesTick(); actuatorsTick(); weldTick(); cameraTick(); partsTick();
    if (t >= nextFrame - 1e-9) { record(); nextFrame += FRAME_DT; }
    const sig = `${P.M}|${r.line}|${r.disp}|${O.gen ? 1 : 0}|${r.segs.length || r.lin ? Math.floor(r.tm * 4) : ""}|${Math.floor(A.tt * 10)}`;
    if (sig !== lastSig) { lastSig = sig; lastProgress = t; }
    if (endAt === null) {
      if (P.batchDone) { endAt = t + 0.8; }
      else if (hold && t - lastProgress > 2.0) endAt = t + 0.5;
      else if (t - lastProgress > 6 && t > 3) { endAt = t + 0.3; if (!hold) { hold = "sequence waiting"; log(`PLC: ${hold}`, "fault"); } }
    }
    if (endAt !== null && t >= endAt) break;
    t += DT;
  }
  const done = PRT.filter((p) => p.dest);
  const tOut = events.filter((e) => /^operator: part \d+ into/.test(e.text)).map((e) => e.t);
  const ct = tOut.map((v, i, a) => (i ? v - a[i - 1] : null)).filter((v) => v !== null);
  return { frames, events, seams, meta: {
    id: run.id, label: run.label, explain: run.explain, duration: +t.toFixed(3), completed: !!P.batchDone && !hold, hold, robotError: r.err,
    good: done.filter((p) => p.dest === "ok").length, reject: done.filter((p) => p.dest === "ng").length,
    cycleTime: ct.length ? +(ct.reduce((s, v) => s + v, 0) / ct.length).toFixed(3) : null,
    parts: PRT.map((p) => ({ id: p.id, state: p.state, dest: p.dest, ng: p.ng, camNG: !!p.camNG, camChecked: p.camNG !== undefined, dyaw: p.dyaw, welds: { ...p.welds } })),
  } };
}
