// Tests of the MIG welding cell simulation. Usage: node tests/run.mjs [--perturb]
// --perturb bypasses the door interlock, the gas check and the camera verdict; the checks must then fail (exit 1).
import { simulate, qTarget, targets, yawOf } from "../js/sim.js";
import { withinLimits, tcpOf } from "../js/kin.js";
import { clearanceAt } from "../js/clearance.js";
import { ROBOTS, TT, SEAMS, WELD } from "../js/layout.js";
import { IO_NAMES } from "../js/data.js";

const perturb = process.argv.includes("--perturb"), R = ROBOTS.A, IOI = Object.fromEntries(IO_NAMES.map((n, i) => [n, i]));
let fails = 0, n = 0;
const ok = (cond, msg) => { n++; if (!cond) { fails++; console.log("FAIL", msg); } else console.log("ok  ", msg); };
const io = (f, name) => f.io[IOI[name]] === "1";

// every target is reachable within the joint limits, and FK gives it back
for (const [key, p] of Object.entries(targets())) {
  const q = qTarget(key), t = q && tcpOf(q, R);
  ok(q && withinLimits(q, R) && Math.hypot(t[0] - p[0], t[1] - p[1]) < 1e-9 && Math.abs(t[2] - p[2]) < 1e-9 && Math.abs(Math.atan2(Math.sin(t[3] - yawOf(key)), Math.cos(t[3] - yawOf(key)))) < 1e-9, `IK/FK round trip, tool yaw and joint limits at ${key}`);
}

const ids = ["normal", "gas", "missing", "door", "crash", "short", "curtain"];
const runs = Object.fromEntries(ids.map((id) => [id, simulate(id, { perturb })]));
for (const [id, r] of Object.entries(runs)) {
  ok(r.frames.every((f) => withinLimits(f.qA, R, 1e-6)), `${id}: every frame within the T3 joint limits`);
  let worst = { mm: Infinity };
  r.frames.forEach((f, i) => { if (i % 3 || f.crash) return; const c = clearanceAt(f.qA, null, { workZone: (pr) => pr.low }); if (c.mm < worst.mm) worst = { ...c, t: f.t }; });
  ok(worst.mm >= 10, `${id}: minimum clearance ${worst.mm.toFixed(1)} mm >= 10 mm (${worst.where}, t = ${worst.t})`);
  // safety: arc only with the table locked, the part clamped, the door closed and enough gas
  const bad = r.frames.find((f) => f.arc && (!io(f, "PIN_IN") || !io(f, "DOOR_CLOSED") || f.ai[2] < WELD.flowMin || f.act[f.inner ? "clampB" : "clampA"] < 0.88));
  ok(!bad, `${id}: arc only with the table locked, the part clamped, the door closed and gas >= ${WELD.flowMin} l/min${bad ? ` (t = ${bad.t})` : ""}`);
  // the table only turns with the robot at home, outside the divider's sweep, and stops within 50 ms when the light curtain breaks
  const lcOff = r.frames.filter((f, i) => i && !io(f, "LC_CLEAR") && io(r.frames[i - 1], "LC_CLEAR")).map((f) => f.t);
  const turn = r.frames.find((f, i) => i && Math.abs(f.act.tt - r.frames[i - 1].act.tt) > 1e-7 && ((!io(f, "LC_CLEAR") && !lcOff.some((t0) => f.t - t0 <= 0.05)) || !io(f, "RA_HOME") || Math.hypot(tcpOf(f.qA, R)[0] - TT.x, tcpOf(f.qA, R)[1] - TT.y) < TT.r + 0.05));
  ok(!turn, `${id}: the table turns only with the robot at home and stops within 50 ms of a light curtain break${turn ? ` (t = ${turn.t})` : ""}`);
  const good = r.meta.parts.filter((p) => p.dest === "ok"), rej = r.meta.parts.filter((p) => p.dest === "ng");
  ok(good.every((p) => !p.ng && SEAMS.every((s) => p.welds[s.id]) && p.camChecked && !p.camNG), `${id}: fail-safe, only completely welded parts the camera passed in the good box (${good.map((p) => p.id + 1).join(",") || "none"})`);
  ok(rej.every((p) => p.ng || p.camNG || !SEAMS.every((s) => p.welds[s.id])), `${id}: every part in the reject bin really is incomplete or failed the camera`);
}
const N = runs.normal.meta;
ok(N.completed && N.good === 4 && N.reject === 0, `normal: batch of 4, GOOD ${N.good} / REJECT ${N.reject}`);
ok(N.cycleTime > 30 && N.cycleTime < 45, `normal: cycle time ${N.cycleTime} s per part`);
ok(runs.normal.seams.filter((s) => !s.tack).every((s) => s.ok && Math.abs(s.uEnd - s.u1) < 1e-3), "normal: every seam welded over its full length");
ok(runs.normal.events.some((e) => /torch service/.test(e.text)) || runs.normal.frames.some((f) => f.disp && /torch service/.test(f.disp)), "normal: torch service after the 4th part");
const G = runs.gas;
ok(G.meta.robotError?.code === 9101 && /gas flow low/.test(G.meta.hold || "") && G.frames.at(-1).io[IOI.H_AMBER] === "1", `gas: robot error 9101, amber lamp, cell holds (${G.meta.hold})`);
ok(!G.frames.some((f) => f.arc && f.ai[2] < WELD.flowMin), "gas: no arc with low gas flow");
const Mi = runs.missing;
const tMiss = Mi.events.find((e) => /without putting a blank/.test(e.text)).t;
ok(/part missing/.test(Mi.meta.hold || "") && !Mi.events.some((e) => /table turns/.test(e.text) && e.t > tMiss), `missing: clamp over-travel, the table does not turn (${Mi.meta.hold})`);
const Dr = runs.door;
ok(Dr.meta.good === 3 && Dr.meta.reject === 1 && Dr.meta.parts[1].dest === "ng", `door: GOOD ${Dr.meta.good} / REJECT ${Dr.meta.reject}, part 2 rejected`);
const tOpen = Dr.events.find((e) => /door opened/.test(e.text))?.t ?? 0;
const fs = Dr.frames.filter((f) => f.t > tOpen + 0.15 && f.t < tOpen + 2.4);
ok(fs.length > 100 && fs.every((f) => !f.arc && f.qA.every((v, j) => Math.abs(v - fs[0].qA[j]) < 1e-6)), "door: arc off and robot standing still while the door is open");
const Cr = runs.crash;
const tCr = Cr.events.find((e) => /breakaway/.test(e.text)).t, after = Cr.frames.filter((f) => f.t > tCr + 0.01);
ok(Cr.meta.robotError?.code === 9103 && after.every((f) => !f.arc && f.qA.every((v, j) => Math.abs(v - after[0].qA[j]) < 1e-6)), "crash: emergency stop on the breakaway switch, robot frozen, no arc");
const Sh = runs.short;
ok(Sh.meta.good === 3 && Sh.meta.reject === 1 && Sh.meta.parts[1].dest === "ng" && Sh.meta.parts[1].camNG && !Sh.meta.parts[1].ng, `short: robot reported part 2 done, camera NG, rejected; GOOD ${Sh.meta.good} / REJECT ${Sh.meta.reject}`);
ok(Sh.events.some((e) => /camera -BF1: part 2 NG - seam2 75 mm/.test(e.text)), "short: the camera measures seam 2 at 75 mm");
ok(runs.normal.meta.parts.every((p) => p.camChecked && !p.camNG), "normal: the camera checked and passed all 4 parts");
const Cu = runs.curtain;
const tLc = Cu.events.find((e) => /LC_CLEAR off/.test(e.text)).t, held = Cu.frames.filter((f) => f.t > tLc + 0.05 && f.t < tLc + 1.9);
ok(held.length > 100 && held.every((f) => Math.abs(f.act.tt - held[0].act.tt) < 1e-6) && held[0].act.tt > 0.05 && held[0].act.tt < 0.95, "curtain: the table stops part-way (5/3 closed centre) until RESET");
ok(Cu.meta.completed && Cu.meta.good === 4, `curtain: finishes the turn after RESET, GOOD ${Cu.meta.good}`);

console.log(`\n${n - fails}/${n} checks passed${perturb ? " (perturbed: door interlock, gas check and camera verdict bypassed)" : ""}`);
process.exit(fails ? 1 : 0);
