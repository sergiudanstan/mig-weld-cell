// MIG welding cell: replays simulated runs (Epson T3 with MIG torch, 180 deg turntable, pneumatic toggle clamps) in the browser.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { ROBOTS, TT, DRIVE, PIN, FIX, PART, ROOT_Z, CLAMP, TORCH, WIRE_DIR, SEAMS, GUARD, SERVICE, FEEDER, FUME, STOCK, CAMERA, CABINET, POWER, BOTTLE, MANIFOLD, FRL, PLATE, fixturePose, fixToWorld, clampPose, ttAngle, deg } from "./layout.js";
import { fk, tcpOf } from "./kin.js";
import { simulate, FRAME_DT } from "./sim.js";
import { PLC_IO, AI_IO, ROBOT_IO, IO_NAMES, IO_INFO, STEPS, PROGRAM, RUNS, PARTS, QUIZ, VALVES, ACTUATORS, TUBES, SUPPLY_INFO } from "./data.js";
import { createIso, pidSvg } from "./iso.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const COL = { air: 0x22d3ee, exh: 0xc084fc, vent: 0x5c5048, trap: 0xfb923c, sig: 0x4ade80, p24: 0xfacc15, m0: 0x60a5fa, off: 0x3a322c };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const IOI = Object.fromEntries(IO_NAMES.map((n, i) => [n, i]));
const S = { run: null, frames: [], events: [], seams: [], meta: null, t: 0, playing: false, speed: 1, air: false, elec: false, door: false, arcFx: true, explode: 0,
  sel: null, quiz: 0, quizDone: new Set(), named: new Map(), objs: new Map(), pick: [], ghost: new Set(), lamps: [], tubes: {}, cables: {}, dyn: [], ports: {}, beads: [] };

// ------------------------------------------------------------------------------------------------ three
const canvas = $("c3d");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.NeutralToneMapping;
const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.8;
const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(2, 4, 3);
scene.add(sun, new THREE.HemisphereLight(0xfff1e6, 0x2a221c, 0.5), new THREE.GridHelper(5, 50, 0x3a322c, 0x27211d));
const camera = new THREE.PerspectiveCamera(36, 1, 0.01, 50);
const controls = new OrbitControls(camera, canvas); controls.enableDamping = true; controls.screenSpacePanning = true;
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
let world;
const Z2Y = (p) => world.localToWorld(V(...p));
const wpos = (obj, local = V()) => world.worldToLocal(obj.localToWorld(local.clone()));
new ResizeObserver(() => { const r = canvas.parentElement.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix(); }).observe(canvas.parentElement);

const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.1, ...o });
const M = {
  plate: mat(0x6f747a, { metalness: 0.5, roughness: 0.5 }), alu: mat(0xc9ced4, { metalness: 0.6, roughness: 0.35 }), aluDark: mat(0x3a4048, { metalness: 0.5, roughness: 0.4 }),
  t3White: mat(0xe9e8e3, { roughness: 0.5 }), t3Grey: mat(0x9aa0a6), t3Dark: mat(0x1d2125, { roughness: 0.6 }), t3Blue: mat(0x2350d8),
  chrome: mat(0xf2f4f6, { metalness: 1, roughness: 0.15 }), led: mat(0x7a3a05, { emissive: 0xff9020, emissiveIntensity: 0 }),
  steel: mat(0x8d939a, { metalness: 0.7, roughness: 0.45 }), blank: mat(0x7d838a, { metalness: 0.75, roughness: 0.38 }), black: mat(0x18191b, { roughness: 0.7 }),
  copper: mat(0xc07a45, { metalness: 0.9, roughness: 0.3 }), brass: mat(0xc9a13b, { metalness: 0.9, roughness: 0.3 }), red: mat(0xb3261e, { roughness: 0.5 }),
  screen: mat(0xd2571c, { transparent: true, opacity: 0.22, roughness: 0.3, depthWrite: false, side: THREE.DoubleSide }), rubber: mat(0x1b1b1b, { roughness: 0.9 }),
  pom: mat(0xece8e0, { roughness: 0.6 }), pu: mat(0x2f6fd6, { roughness: 0.55 }), cable: mat(0x2b2f36, { roughness: 0.7 }), weld: mat(0x2a2d31, { roughness: 0.7 }),
  feeder: mat(0x2b4a8c, { roughness: 0.5 }), green: mat(0x2f6b3a, { roughness: 0.5 }), wire: mat(0xb8862f, { metalness: 0.9, roughness: 0.3 }),
  glow: new THREE.MeshBasicMaterial({ color: 0xdfe8ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
  mist: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false }),
  flash: new THREE.MeshBasicMaterial({ color: 0xeaf6ff, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }),
};
const ghostOf = (m) => { if (!m.userData.ghost) { const g = m.clone(); g.transparent = true; g.opacity = 0.09; g.depthWrite = false; g.emissive?.setHex(0); m.userData.ghost = g; } return m.userData.ghost; };
function register(obj, inst) {
  obj.userData.inst = inst; if (!S.objs.has(inst)) S.objs.set(inst, []); S.objs.get(inst).push(obj);
  obj.traverse((o) => { if (o.isMesh) { o.userData.inst = inst; S.pick.push(o); if (!inst.startsWith("line:")) S.ghost.add(o); } });
}
function box(w, d, h, m, x, y, z, parent) { const o = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), m); o.position.set(x, y, z); parent.add(o); return o; }
function boxZ(x0, y0, z0, x1, y1, z1, m, parent) { return box(x1 - x0, y1 - y0, z1 - z0, m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, parent); }
function cyl(r, z0, z1, m, x, y, parent, seg = 32, open = false) { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, z1 - z0, seg, 1, open), m); o.rotation.x = Math.PI / 2; o.position.set(x, y, (z0 + z1) / 2); parent.add(o); return o; }
function rod(a, b, r, m, parent, seg = 16) { const d = b.clone().sub(a), o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), seg), m); o.position.copy(a.clone().add(b).multiplyScalar(0.5)); o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); parent.add(o); return o; }
const group = (parent = world) => { const g = new THREE.Group(); parent.add(g); return g; };
function localBox(obj) {
  const b = new THREE.Box3().setFromObject(obj), out = new THREE.Box3();
  for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) out.expandByPoint(world.worldToLocal(V(x, y, z)));
  return out;
}

// ------------------------------------------------------------------------------------------------ loading
const RB = {}, GP = {};
async function init() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const prog = (e) => { if (e.total) $("loading").textContent = `Loading model ... ${Math.round(100 * e.loaded / e.total)} %`; };
  const [st, t3, ports] = await Promise.all([loader.loadAsync("./assets/station.glb", prog), loader.loadAsync("./assets/t3.glb"), fetch("./assets/ports.json").then((r) => r.json())]);
  S.ports = ports;
  scene.add(st.scene); world = st.scene.getObjectByName("ZupToYup");
  const jn = st.parser.json.nodes;
  for (const o of [...world.children]) {
    const a = st.parser.associations.get(o), name = a && a.nodes !== undefined ? jn[a.nodes].name : o.name;
    o.userData.name = name; S.named.set(name, o);
    o.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    let inst = name.replace(/\/.*$/, "");
    if (/^[FN]\d{3}_/.test(inst)) inst = "fastener:" + inst;
    if (/^(leg|railX|railY|gpost)/.test(inst)) inst = /^gpost/.test(inst) ? "guard" : "table";
    if (/^cl0\d/.test(inst)) inst = "clampA"; if (/^cl1\d/.test(inst)) inst = "clampB";
    if (/^fc[AB]$/.test(inst) || inst === "fj") inst = "tt";
    if (/^(qp)$/.test(inst)) inst = "frl"; if (inst === "sil" || inst === "blank") inst = "mv";
    if (inst === "dpc") inst = "robotA";
    register(o, inst);
  }
  buildPivots();
  buildRobot(t3);
  buildAdditions();
  findLamps();
  buildLines();
  for (const m of S.ghost) m.userData.mat0 = m.material;
  S.iso = createIso($("iso"), { onPick: (i) => select(i) });
  $("pidBody").innerHTML = pidSvg();
  setupUI(); setPreset("overview");
  $("loading").classList.add("hidden");
  await loadRun(RUNS[0].id);
  requestAnimationFrame(loop);
}

// ------------------------------------------------------------------------------------------------ pivots
// Moving links go under pivot groups (meshopt baked offsets into the node transforms). The turntable group sits at the
// table centre; each clamp has a yaw group at its rear pivot with a pitch group inside; joint axes are converted to the
// parent's frame.
function buildPivots() {
  GP.tt = group(); GP.tt.position.set(TT.x, TT.y, 0);
  GP.rack = group(); GP.toolA = group();
  GP.clamps = [];
  for (const k of [0, 1]) for (const [c, u] of CLAMP.us.entries()) {
    const Pf = fixturePose(k, 0), [rx, ry] = fixToWorld(Pf, u, CLAMP.R[0]), [lx, ly] = fixToWorld(Pf, u, CLAMP.pv);
    const yc = group(GP.tt); yc.position.set(rx - TT.x, ry - TT.y, CLAMP.R[1]); yc.rotation.z = Pf.yaw; const pc = group(yc);
    const yl = group(GP.tt); yl.position.set(lx - TT.x, ly - TT.y, CLAMP.pz); yl.rotation.z = Pf.yaw; const pl = group(yl);
    GP[`cl${k}${c}`] = pc; GP.clamps.push({ k, c, pc, pl });
  }
  world.updateMatrixWorld(true);
  const wq = world.getWorldQuaternion(new THREE.Quaternion()).invert();
  const ax = {}, nodes = [...world.children];
  for (const o of nodes) {
    const e = o.userData, n = e.name || "";
    if (!n.includes("/") || !e.axis || n === "cab/door") continue;
    const parent = GP[e.group] || world, p = new THREE.Group(), pq = wq.clone().multiply(parent.getWorldQuaternion(new THREE.Quaternion()));
    p.userData.axis = V(...e.axis).applyQuaternion(pq.invert()); parent.add(p); ax[n] = p;
  }
  for (const o of nodes) {
    const e = o.userData, n = e.name || "";
    let parent = null;
    if (ax[n]) parent = ax[n];
    else if (/^cl\d\drod$/.test(e.group || "")) parent = ax[`${e.group.slice(0, 4)}cyl/rod`];
    else if (e.group && GP[e.group]) parent = GP[e.group];
    if (parent) parent.attach(o);
  }
  GP.ax = ax;
}
const setAxis = (name, v) => { const p = GP.ax[name]; if (p) p.position.copy(p.userData.axis).multiplyScalar(v); };

// ------------------------------------------------------------------------------------------------ robot + torch
function buildRobot(gltf) {
  const R = ROBOTS.A;
  const root = group(); root.position.set(R.x, R.y, R.riser); root.rotation.z = R.face;
  const j1 = new THREE.Group(); root.add(j1); const j2 = new THREE.Group(); j2.position.set(R.L1, 0, 0); j1.add(j2);
  const quill = group(); quill.add(GP.toolA);
  const mats = { mat_0: M.t3White, mat_1: M.led, mat_2: M.t3Grey, mat_3: M.t3Dark, mat_4: M.t3Blue, mat_5: M.chrome };
  for (const [name, parent, pos] of [["NAUO1", root, [-0.145, 0, 0]], ["NAUO2", j1, [0, 0, 0.1923]], ["NAUO3", j2, [0.175, 0, 0.2392]], ["NAUO4", quill, [0, 0, 0.32]], ["NAUO5", j1, [0, 0, 0.4103]]]) {
    const o = gltf.scene.getObjectByName(name).clone();
    o.traverse((m) => { if (m.isMesh) { m.material = mats[m.material.name] || m.material; m.castShadow = true; } });
    o.position.set(...pos); o.quaternion.setFromAxisAngle(V(1, 0, 0), Math.PI / 2); o.scale.set(1, 1, 1); parent.add(o);
  }
  const riser = group(root); const Rz = R.riser, cx = -0.05;          // welded steel pedestal
  box(0.23, 0.18, 0.015, M.steel, cx, 0, -Rz + 0.0075, riser); box(0.23, 0.18, 0.015, M.steel, cx, 0, -0.0075, riser);
  box(0.14, 0.12, Rz - 0.03, M.aluDark, cx, 0, -Rz / 2, riser);
  register(riser, "riserA");
  // torch on the breakaway: body, 45 deg swan neck, nozzle, contact tip, wire (tool coordinates, z down = negative)
  const tq = group(GP.toolA); GP.torch = tq;
  const bend = V(0, 0, -TORCH.bend), tipP = V(...TORCH.tip), dir = V(...WIRE_DIR), nozEnd = tipP.clone().addScaledVector(dir, -TORCH.stickout);
  cyl(0.017, -TORCH.bend, -TORCH.breakaway, M.black, 0, 0, tq);
  rod(bend, nozEnd.clone().addScaledVector(dir, -0.045), 0.011, M.black, tq);
  const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0095, 0.045, 24, 1, true), M.copper); noz.position.copy(nozEnd.clone().addScaledVector(dir, -0.0225)); noz.quaternion.setFromUnitVectors(V(0, -1, 0), dir); tq.add(noz);
  rod(nozEnd.clone().addScaledVector(dir, -0.008), nozEnd.clone().addScaledVector(dir, 0.002), 0.003, M.brass, tq);
  rod(nozEnd, tipP, 0.0006, M.wire, tq, 6);
  register(tq, "torch");
  for (const o of [root, j1, j2, quill]) o.traverse((m) => { if (m.isMesh && !m.userData.inst) { m.userData.inst = "robotA"; S.pick.push(m); S.ghost.add(m); } });
  S.objs.set("robotA", [root, quill]);
  Object.assign(RB, { root, j1, j2, quill });
}
function setRobot(q) {
  const k = fk(q, ROBOTS.A);
  RB.j1.rotation.z = q[0]; RB.j2.rotation.z = q[1]; RB.quill.position.set(k.tcp[0], k.tcp[1], k.tcp[2]); RB.quill.rotation.z = k.yaw;
}

// ------------------------------------------------------------------------------------------------ procedural parts
function buildAdditions() {
  const pg = group(); box(PLATE.w, PLATE.d, PLATE.t, M.plate, 0, 0, -PLATE.t / 2, pg); register(pg, "plate");
  // turntable: bearing housing (static), plate + divider + fixtures (rotating)
  const base = group(); cyl(TT.baseR, 0, TT.baseH - 0.004, M.aluDark, TT.x, TT.y, base, 48); cyl(TT.baseR * 0.85, TT.baseH - 0.004, TT.baseH, M.chrome, TT.x, TT.y, base, 48);
  boxZ(TT.x - 0.06, DRIVE.y - 0.02, 0.02, TT.x + 0.06, DRIVE.y + 0.01, 0.07, M.steel, base);           // rack guide
  register(base, "turntable");
  const ttm = group(GP.tt);
  cyl(TT.r, TT.baseH, TT.top, M.steel, 0, 0, ttm, 72);
  boxZ(-0.006, -TT.r + 0.01, TT.top, 0.006, TT.r - 0.01, TT.top + TT.divH, M.screen, ttm);
  for (const y of [-TT.r + 0.01, TT.r - 0.01]) boxZ(-0.012, y - 0.012, TT.top, 0.012, y + 0.012, TT.top + TT.divH, M.alu, ttm);
  boxZ(-0.012, -TT.r + 0.01, TT.top + TT.divH - 0.02, 0.012, TT.r - 0.01, TT.top + TT.divH, M.alu, ttm);
  cyl(0.03, TT.top, TT.top + 0.05, M.chrome, 0, 0, ttm);                                                    // rotary union
  for (const s of [-1, 1]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.003, 8, 24), M.chrome); r.position.set(0, s * 0.25, TT.baseH - 0.001); ttm.add(r); }   // lock bushings
  register(ttm, "turntable");
  for (const k of [0, 1]) {                                                                                     // fixtures in table coordinates
    const fxg = group(GP.tt), P = fixturePose(k, 0); fxg.position.set(P.x - TT.x, P.y - TT.y, 0); fxg.rotation.z = P.yaw;
    for (const u of [-0.085, 0.085]) for (const v of [FIX.v[0] + 0.02, FIX.v[1] - 0.02]) boxZ(u - 0.012, v - 0.012, TT.top, u + 0.012, v + 0.012, FIX.top - FIX.plateT, M.aluDark, fxg);
    boxZ(FIX.u[0], FIX.v[0], FIX.top - FIX.plateT, FIX.u[1], FIX.v[1], FIX.top, M.steel, fxg);
    for (const u of [-PART.base.L / 2 - 0.004, PART.base.L / 2 + 0.004]) boxZ(u - 0.003, -0.02, FIX.top, u + 0.003, 0.02, FIX.top + 0.010, M.brass, fxg);   // end locators
    boxZ(-0.03, -PART.base.W / 2 - 0.007, FIX.top, 0.03, -PART.base.W / 2 - 0.001, FIX.top + 0.010, M.brass, fxg);                                      // side locator
    for (const u of CLAMP.us) {                                                                               // lever pivot brackets and rear pivot brackets
      boxZ(u - 0.011, CLAMP.pv - 0.008, FIX.top, u - 0.007, CLAMP.pv + 0.008, CLAMP.pz + 0.006, M.aluDark, fxg); boxZ(u + 0.007, CLAMP.pv - 0.008, FIX.top, u + 0.011, CLAMP.pv + 0.008, CLAMP.pz + 0.006, M.aluDark, fxg);
      boxZ(u - 0.016, CLAMP.R[0] - 0.012, CLAMP.R[1] + 0.01, u + 0.016, CLAMP.R[0] + 0.004, FIX.top - FIX.plateT, M.aluDark, fxg);
    }
    register(fxg, k ? "fixB" : "fixA");
  }
  for (const C of GP.clamps) {                                                                                  // bell cranks: pad arm along -v, drive arm down
    const lv = group(C.pl);
    boxZ(-0.006, -CLAMP.padArm, -0.006, 0.006, 0.006, 0.006, M.steel, lv); boxZ(-0.006, -0.006, -CLAMP.b, 0.006, 0.006, 0.006, M.steel, lv);
    boxZ(-0.008, -CLAMP.padArm - 0.006, -0.012, 0.008, -CLAMP.padArm + 0.006, -0.004, M.rubber, lv);
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.026, 12), M.chrome); pin.rotation.z = Math.PI / 2; lv.add(pin);
    register(lv, C.k ? "clampB" : "clampA");
    const rb = group(C.pc); rb.position.set(0, 0, 0); const rp = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.034, 12), M.chrome); rp.rotation.z = Math.PI / 2; rb.add(rp); register(rb, C.k ? "clampB" : "clampA");
  }
  // rack on the drive rod
  const rk = group(GP.rack); const r0 = DRIVE.rearX + DRIVE.rodRet + DRIVE.fj;
  boxZ(r0, DRIVE.y - 0.010, DRIVE.z - 0.012, r0 + DRIVE.rackL, DRIVE.y + 0.010, DRIVE.z + 0.012, M.steel, rk);
  for (let x = r0 + 0.004; x < r0 + DRIVE.rackL; x += 0.0063) boxZ(x, DRIVE.y + 0.010, DRIVE.z - 0.010, x + 0.003, DRIVE.y + 0.014, DRIVE.z + 0.010, M.steel, rk);
  register(rk, "rack");
  // guard: welding screens, maintenance door
  const gd = group(), G = GUARD, h = G.h;
  boxZ(G.x0, G.y1 - 0.003, 0.02, G.x1, G.y1 + 0.003, h, M.screen, gd); boxZ(G.x1 - 0.003, G.y0, 0.02, G.x1 + 0.003, G.y1, h, M.screen, gd);
  boxZ(G.x0, G.y0 - 0.003, 0.02, G.door[0] - 0.02, G.y0 + 0.003, h, M.screen, gd); boxZ(G.door[1] + 0.02, G.y0 - 0.003, 0.02, G.x1, G.y0 + 0.003, h, M.screen, gd);
  for (const s of [-1, 1]) boxZ(G.x0 - 0.003, s > 0 ? TT.r : G.y0, 0.02, G.x0 + 0.003, s > 0 ? G.y1 : -TT.r, h, M.screen, gd);
  for (const [a, b] of [[[G.x0, G.y0], [G.x1, G.y0]], [[G.x0, G.y1], [G.x1, G.y1]], [[G.x1, G.y0], [G.x1, G.y1]]]) boxZ(Math.min(a[0], b[0]) - 0.02, Math.min(a[1], b[1]) - 0.02, h - 0.04, Math.max(a[0], b[0]) + 0.02, Math.max(a[1], b[1]) + 0.02, h, M.alu, gd);
  register(gd, "guard");
  const door = group(); door.position.set(G.door[1], G.y0 - 0.01, 0); GP.door = door;
  boxZ(-(G.door[1] - G.door[0]) + 0.025, -0.004, 0.03, -0.02, 0.004, h - 0.05, M.screen, door); boxZ(-(G.door[1] - G.door[0]) + 0.025, -0.006, 0.03, -0.02, 0.006, 0.06, M.alu, door);
  boxZ(-(G.door[1] - G.door[0]) + 0.025, -0.006, h - 0.09, -0.02, 0.006, h - 0.05, M.alu, door); boxZ(-(G.door[1] - G.door[0]) + 0.03, 0.006, 0.40, -(G.door[1] - G.door[0]) + 0.045, 0.03, 0.44, M.chrome, door);
  register(door, "door");
  // wire feeder with spool on a bracket, fume extraction nozzle with duct
  const fd = group(); boxZ(FEEDER.x - 0.10, FEEDER.y - 0.07, FEEDER.z - 0.08, FEEDER.x + 0.10, FEEDER.y + 0.07, FEEDER.z + 0.04, M.feeder, fd);
  const sp = cyl(0.10, -0.03, 0.03, M.black, 0, 0, fd, 40); sp.rotation.set(0, 0, 0); sp.rotation.x = 0; sp.position.set(FEEDER.x, FEEDER.y + 0.02, FEEDER.z + 0.14); sp.rotation.z = Math.PI / 2;
  const coil = cyl(0.085, -0.028, 0.028, M.wire, 0, 0, fd, 40); coil.position.copy(sp.position); coil.rotation.z = Math.PI / 2;
  boxZ(FEEDER.x - 0.03, GUARD.y1 - 0.02, 0.0, FEEDER.x + 0.03, GUARD.y1, FEEDER.z - 0.08, M.aluDark, fd); boxZ(FEEDER.x - 0.03, FEEDER.y + 0.07, FEEDER.z - 0.10, FEEDER.x + 0.03, GUARD.y1, FEEDER.z - 0.08, M.aluDark, fd);
  register(fd, "feeder");
  const fu = group(); const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.025, 0.08, 24, 1, true), M.aluDark); cone.position.set(FUME.x, FUME.y + 0.02, FUME.z); cone.rotation.x = Math.PI / 2; fu.add(cone);
  rod(V(FUME.x, FUME.y + 0.06, FUME.z), V(FUME.x, GUARD.y1 - 0.03, FUME.z + 0.12), 0.025, M.aluDark, fu); rod(V(FUME.x, GUARD.y1 - 0.03, FUME.z + 0.12), V(FUME.x, GUARD.y1 - 0.03, GUARD.h + 0.15), 0.025, M.aluDark, fu);
  register(fu, "fume");
  // torch service station: reamer, spray nozzle, cutter block
  const sv = group(); boxZ(SERVICE.ream[0] - 0.04, SERVICE.cut[1] - 0.10, 0, SERVICE.cut[0] + 0.04, SERVICE.ream[1] + 0.04, SERVICE.top - 0.035, M.aluDark, sv);
  cyl(0.03, SERVICE.top - 0.035, SERVICE.top - 0.002, M.steel, SERVICE.ream[0], SERVICE.ream[1], sv); cyl(0.022, SERVICE.top - 0.035, SERVICE.top - 0.010, M.steel, SERVICE.spray[0], SERVICE.spray[1], sv);
  boxZ(SERVICE.cut[0] - 0.02, SERVICE.cut[1] - 0.02, SERVICE.top - 0.035, SERVICE.cut[0] + 0.02, SERVICE.cut[1] + 0.02, SERVICE.top - 0.018, M.steel, sv);
  register(sv, "service");
  const rm = group(); rm.position.set(SERVICE.ream[0], SERVICE.ream[1], SERVICE.top); box(0.03, 0.004, 0.004, M.chrome, 0, 0, 0, rm); box(0.004, 0.03, 0.004, M.chrome, 0, 0, 0, rm); GP.reamer = rm; register(rm, "service");
  const ms = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.08, 20, 1, true), M.mist); ms.position.set(SERVICE.spray[0], SERVICE.spray[1], SERVICE.top + 0.03); ms.rotation.x = -Math.PI / 2; world.add(ms); GP.mist = ms;
  // gas bottle (floor, chained to the table leg), stock tray
  const bt = group(); cyl(BOTTLE.r, POWER.z, POWER.z + BOTTLE.h - 0.12, M.green, BOTTLE.x, BOTTLE.y, bt, 40);
  const sh = new THREE.Mesh(new THREE.SphereGeometry(BOTTLE.r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), M.steel); sh.rotation.x = Math.PI / 2; sh.position.set(BOTTLE.x, BOTTLE.y, POWER.z + BOTTLE.h - 0.12); bt.add(sh);
  cyl(0.018, POWER.z + BOTTLE.h - 0.03, POWER.z + BOTTLE.h + 0.03, M.brass, BOTTLE.x, BOTTLE.y, bt);
  register(bt, "bottle");
  const tr = group(); boxZ(STOCK.x - 0.18, STOCK.y - 0.10, 0, STOCK.x + 0.18, STOCK.y + 0.10, STOCK.z, M.aluDark, tr); register(tr, "stock");
  // camera flash cone: lens -> welded part on the unload side
  { const top = V(CAMERA.x + 0.04, CAMERA.y, CAMERA.z - 0.03), bot = V(TT.x - TT.fixR, 0, ROOT_Z + 0.02), dir = bot.clone().sub(top);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.07, dir.length(), 32, 1, true), M.flash); cone.position.copy(top.clone().add(bot).multiplyScalar(0.5));
    cone.quaternion.setFromUnitVectors(V(0, -1, 0), dir.normalize()); world.add(cone); GP.flash = cone; cone.visible = false; }
  // arc: glow, light, sparks; parts with their beads
  GP.arc = new THREE.Mesh(new THREE.SphereGeometry(0.006, 16, 12), M.glow); world.add(GP.arc);
  GP.light = new THREE.PointLight(0xc9d8ff, 0, 1.2, 1.5); world.add(GP.light);
  const spg = new THREE.BufferGeometry(); spg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(90 * 3), 3));
  GP.sparks = new THREE.Points(spg, new THREE.PointsMaterial({ color: 0xffb347, size: 0.004, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); world.add(GP.sparks);
  S.parts = Array.from({ length: STOCK.n }, () => { const g = group(); boxZ(-PART.base.L / 2, -PART.base.W / 2, 0, PART.base.L / 2, PART.base.W / 2, PART.base.T, M.blank, g);
    boxZ(-PART.web.L / 2, -PART.web.T / 2, PART.base.T, PART.web.L / 2, PART.web.T / 2, PART.base.T + PART.web.H, M.blank, g); register(g, "part"); return g; });
}
function buildBeads(seams) {
  for (const b of S.beads) b.m.parent.remove(b.m);
  S.beads = seams.map((s) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 1, 10), M.weld.clone()); m.rotation.z = Math.PI / 2; m.visible = false;
    m.material.emissive = new THREE.Color(0xff7a1a); m.material.emissiveIntensity = 0; S.parts[s.part].add(m); m.userData.inst = "part"; S.pick.push(m);
    return { s, m };
  });
}

// ------------------------------------------------------------------------------------------------ lamps
function findLamps() {
  S.named.get("stack/base")?.traverse((m) => {
    if (!m.isMesh) return; const nm = m.material.name;
    const sig = /green/.test(nm) ? "H_GREEN" : /amber|orange/.test(nm) ? "H_AMBER" : /red/.test(nm) ? "H_RED" : null; if (!sig) return;
    m.material = m.material.clone(); m.material.emissive = new THREE.Color(sig === "H_GREEN" ? 0x22ff66 : sig === "H_AMBER" ? 0xffb020 : 0xff3030);
    S.lamps.push({ m, sig, k: /lamp|led/.test(nm) ? 3 : 1.2 });
  });
}

// ------------------------------------------------------------------------------------------------ tubes and cables
const nodeCentre = (name) => { const o = S.named.get(name); return o ? localBox(o).getCenter(V()) : null; };
function portPos(key) {
  if (key.startsWith("node:")) return nodeCentre(key.slice(5));
  if (key.startsWith("rb:")) { const [x, y, z] = key.slice(3).split(",").map(Number); return wpos(RB.root, V(x, y, z)); }
  if (key.startsWith("xyz:")) return V(...key.slice(4).split(",").map(Number));
  const p = S.ports[key]; return p ? V(...p.p) : null;
}
function route(a, b, { z = 0.006, mid = null, out = 0.02 } = {}) {
  if (!a || !b) return null;
  const pts = [a, V(a.x, a.y, Math.max(z, Math.min(a.z, a.z - out))), V(a.x, a.y, z)];
  if (mid) for (const m of mid) pts.push(m.length === 3 ? V(...m) : V(m[0], m[1], z));
  pts.push(V(b.x, b.y, z), V(b.x, b.y, Math.max(z, b.z - out)), b);
  return pts.filter((p, i, arr) => !i || p.distanceTo(arr[i - 1]) > 0.002);
}
function curveMesh(pts, r) { const c = new THREE.CatmullRomCurve3(pts, false, "centripetal"); return new THREE.TubeGeometry(c, Math.max(24, pts.length * 10), r, 6, false); }
function stationPort(v, port) {
  const vx = S.named.get(`${v.id}/base`) ? localBox(S.named.get(`${v.id}/base`)).getCenter(V()).x : 0;
  let best = null; for (let k = 1; k <= 8; k++) { const p = S.ports[`mv.st${k}_${port}`]; if (p && (!best || Math.abs(p.p[0] - vx) < Math.abs(best.p[0] - vx))) best = { key: `mv.st${k}_${port}`, p: p.p }; }
  return best?.key;
}
function addTube(id, pts, parent = world, r = 0.002) {
  if (!pts) return; const m = new THREE.Mesh(curveMesh(pts, r), M.pu.clone()); m.userData.base = M.pu; parent.add(m); register(m, `line:${id}`); (S.tubes[id] ||= []).push(m); return m;
}
function buildLines() {
  const P = (k) => portPos(k), lane = (i) => 0.43 - 0.0;
  void lane;
  // supply: shop air -> FRL -> dump valve -> manifold
  addTube("T00", route(V(PLATE.w / -2 + 0.01, FRL.y, 0.09), P("qp.supply") || V(FRL.x - 0.08, FRL.y, 0.09), { z: 0.09 }), world, 0.003);
  addTube("T01", route(P("frl.out"), P("mv.p"), { mid: [[FRL.x + 0.13, 0.385], [MANIFOLD[0] - 0.12, 0.385]] }), world, 0.003);
  const v = (id) => VALVES.find((x) => x.id === id);
  // turntable cylinder through the flow controls; lock pin; service station
  addTube("T02", route(P(stationPort(v("qm1"), "4")), P("fcA.tube"), { mid: [[MANIFOLD[0] + 0.07, 0.30], [DRIVE.rearX + 0.03, 0.30], [DRIVE.rearX + 0.03, DRIVE.y + 0.06]] }));
  addTube("T03", route(P(stationPort(v("qm1"), "2")), P("fcB.tube"), { mid: [[MANIFOLD[0] + 0.074, 0.295], [DRIVE.rearX + 0.32, 0.295], [DRIVE.rearX + 0.32, DRIVE.y + 0.06]] }));
  addTube("T04", route(P(stationPort(v("qm2"), "4")), P("pin.port_a"), { mid: [[MANIFOLD[0] + 0.05, 0.29], [-0.36, 0.29], [-0.36, PIN.y + 0.02]] }));
  addTube("T05", route(P(stationPort(v("qm2"), "2")), P("pin.port_b"), { mid: [[MANIFOLD[0] + 0.054, 0.285], [-0.37, 0.285], [-0.37, PIN.y + 0.01]] }));
  for (const [id, vk, port, to, dy] of [["T10", "qm5", "4", "cutter.port_a", 0], ["T11", "qm5", "2", "cutter.port_b", 0.004], ["T12", "qm6", "4", `xyz:${SERVICE.ream[0]},${SERVICE.ream[1] + 0.04},0.10`, 0.008], ["T13", "qm7", "4", `xyz:${SERVICE.spray[0]},${SERVICE.spray[1] + 0.03},0.10`, 0.012]]) {
    const a = P(stationPort(v(vk), port)); addTube(id, route(a, P(to), { mid: [[a.x, 0.38 - dy], [0.70 - dy, 0.38 - dy], [0.70 - dy, -0.36 + dy], [P(to).x, -0.36 + dy]] }));
  }
  // clamps: manifold -> rotary union under the table centre (static), union -> clamp cylinders on the table (rotating)
  for (const [i, [vk, ids]] of [["qm3", ["T06", "T07"]], ["qm4", ["T08", "T09"]]].entries()) for (const [j, id] of ids.entries()) {
    const a = P(stationPort(v(vk), j ? "2" : "4")), dd = 0.004 * (2 * i + j);
    addTube(id, route(a, V(TT.x - 0.02 + dd, TT.y + 0.10, 0.006), { mid: [[a.x, 0.26 - dd], [TT.x - 0.02 + dd, 0.26 - dd]] }));
    for (const c of [0, 1]) {
      const pk = S.ports[`cl${i}${c}cyl.port_${j ? "b" : "a"}`]; if (!pk) continue;
      const pe = V(pk.p[0] - TT.x, pk.p[1] - TT.y, pk.p[2]), u0 = V(dd - 0.006, 0, TT.top + 0.045), mid = V(pe.x * 0.5, pe.y * 0.5, TT.top + 0.06);
      addTube(id, [u0, V(u0.x, u0.y, TT.top + 0.07), mid, V(pe.x, pe.y, pe.z + 0.03), pe], GP.tt);
    }
  }
  // hose package: wire feeder -> robot pedestal -> along arm 2 -> torch (dynamic)
  const hp = new THREE.Mesh(new THREE.BufferGeometry(), M.black); world.add(hp); register(hp, "feeder"); S.dyn.push({ m: hp, kind: "hose" });
  // cables into the floor-standing cabinet (glands at the bottom): along the table edge, down, into the gland plate
  // cables into the floor-standing cabinet through its roof: along the table edge to the right end, across to the roof
  const roofZ = CABINET.z + 1.0, gl = (i) => V(CABINET.x - 0.22 + 0.04 * (i % 10), CABINET.y + 0.06, roofZ);
  const down = (x, y, i) => [[0.775, y], [0.775, CABINET.y + 0.06 - 0.004 * i, 0.006], [0.82, CABINET.y + 0.06 - 0.004 * i, roofZ + 0.10], [CABINET.x - 0.22 + 0.04 * i, CABINET.y + 0.06, roofZ + 0.08]];
  const cables = [
    ["W20", "rb:-0.17,0.0,0.05", 0, [[ROBOTS.A.x + 0.17, 0.0], ...down(0, 0.0, 0).slice(1)]], 
    ["W22", "lcTX.m12", 2, [[-0.75, -0.40], [0.775, -0.40], ...down(0, -0.40, 2).slice(1)]], ["W23", "lcRX.m12", 3, [[-0.18, -0.40], [0.775, -0.40], ...down(0, -0.40, 3).slice(1)]],
    ["W24", "door.m12", 4, [[GUARD.door[0] - 0.035, GUARD.y0 + 0.03], [0.775, GUARD.y0 + 0.03], ...down(0, GUARD.y0 + 0.03, 4).slice(1)]],
    ["W25", "node:estop/base", 5, [[-0.79, 0.05], [-0.79, -0.398], [0.775, -0.398], ...down(0, -0.398, 5).slice(1)]], ["W26", "node:buttons/base", 6, [[-0.79, 0.15], [-0.79, -0.396], [0.775, -0.396], ...down(0, -0.396, 6).slice(1)]],
    ["W29", "cam.m12", 9, [[CAMERA.post[0], CAMERA.post[1]], [CAMERA.post[0], 0.398], [0.775, 0.398], ...down(0, 0.398, 9).slice(1)]],
    ["W27", "mv.multipole", 7, [[MANIFOLD[0], 0.398], [0.775, 0.398], ...down(0, 0.398, 7).slice(1)]], ["W28", "node:dv/base", 8, [[FRL.x + 0.13, 0.398], [0.775, 0.398], ...down(0, 0.398, 8).slice(1)]],
  ];
  for (const [id, a, gi, mid] of cables) {
    const pts = route(portPos(a), gl(gi), { mid }); if (!pts) continue;
    const m = new THREE.Mesh(curveMesh(pts, 0.003), M.cable.clone()); m.userData.base = M.cable; world.add(m); register(m, `line:${id}`); (S.cables[id] ||= []).push(m);
  }
  { const pts = route(portPos("mig.rif"), portPos("rb:-0.17,0.03,0.05"), { mid: [[POWER.x + 0.02, 0.41, POWER.z + 0.05], [-0.81, 0.41, -0.10], [-0.79, 0.41, 0.006], [ROBOTS.A.x + 0.17, 0.41, 0.006], [ROBOTS.A.x + 0.17, 0.03, 0.006]] });
    const m = new THREE.Mesh(curveMesh(pts, 0.003), M.cable.clone()); m.userData.base = M.cable; world.add(m); register(m, "line:W21"); S.cables.W21 = [m]; }   // power source robot interface -> T3
  // weld cables: power source -> wire feeder (+), power source -> turntable earth brush (-); gas hose regulator -> feeder
  const wc = (id, pts, r, mm) => { const m = new THREE.Mesh(curveMesh(pts, r), mm); world.add(m); register(m, id); };
  wc("mig", [P("mig.ctrl") || V(POWER.x, POWER.y - 0.33, POWER.z + 0.1), V(POWER.x + 0.05, POWER.y - 0.36, POWER.z + 0.05), V(-0.82, 0.40, -0.2), V(-0.78, 0.405, 0.02), V(FEEDER.x - 0.1, 0.405, 0.02), V(FEEDER.x - 0.08, FEEDER.y, FEEDER.z - 0.05)], 0.007, M.black);
  wc("mig", [V(POWER.x - 0.08, POWER.y - 0.33, POWER.z + 0.1), V(POWER.x - 0.1, POWER.y - 0.36, POWER.z + 0.03), V(-0.82, -0.05, -0.3), V(-0.70, 0.015, -0.03), V(TT.x - 0.12, 0.015, 0.03), V(TT.x - 0.10, 0.015, TT.baseH - 0.03)], 0.007, M.black);
  wc("reg", [P("reg.out") || V(BOTTLE.x, BOTTLE.y, POWER.z + BOTTLE.h + 0.13), V(BOTTLE.x + 0.05, BOTTLE.y, POWER.z + BOTTLE.h + 0.2), V(-0.80, 0.41, 0.2), V(FEEDER.x - 0.1, 0.41, 0.25), V(FEEDER.x - 0.1, FEEDER.y + 0.05, FEEDER.z)], 0.004, M.green);
}
function updateLines() {
  for (const d of S.dyn) {
    if (d.kind !== "hose") continue;
    const top = (x, y, z) => wpos(RB.j2, V(x, y, z)), tl = (x, y, z) => wpos(GP.toolA, V(x, y, z));
    const pts = [V(FEEDER.x - 0.10, FEEDER.y - 0.03, FEEDER.z - 0.02), V(FEEDER.x - 0.20, FEEDER.y - 0.12, FEEDER.z + 0.10), wpos(RB.root, V(-0.10, 0, 0.36)), top(0.04, 0, 0.44), top(0.10, 0, 0.49), top(0.17, 0, 0.47), tl(-0.03, 0, 0.06), tl(-0.03, 0, -0.03), tl(0, 0, -0.10)];
    d.m.geometry.dispose(); d.m.geometry = curveMesh(pts, 0.011);
  }
}

// ------------------------------------------------------------------------------------------------ explode
function applyExplode() {
  const k = S.explode;
  if (!S.exBase) {
    S.exBase = [];
    for (const o of world.children) {
      const n = o.userData.name || "";
      if (!n || /^(leg|railX|railY|line_)/.test(n) || o.isGroup) continue;
      const b = new THREE.Box3().setFromObject(o); if (b.isEmpty()) continue;
      const c = world.worldToLocal(b.getCenter(V())); S.exBase.push({ o, p0: o.position.clone(), d: c.sub(V(0, 0, 0.1)).multiplyScalar(0.8) });
    }
  }
  for (const e of S.exBase) e.o.position.copy(e.p0).addScaledVector(e.d, k);
  for (const list of [...Object.values(S.tubes), ...Object.values(S.cables)]) for (const o of list) o.visible = k < 0.01;
}

// ------------------------------------------------------------------------------------------------ views
const keepAir = /^(mv|qm\d+|dv|frl|tt$|pin|clamp|cutter|service|line:T)/;
const keepElec = /^(cab|plc|ai$|isolator|mcb|mpcb|contactor|psu|stack|estop|buttons|con_|line:W|lc|door|mig|tb|robot|feeder|cam$)/;
function applyViewMode() {
  const on = S.air || S.elec;
  for (const m of S.ghost) { const i = m.userData.inst || ""; const keep = (S.air && keepAir.test(i)) || (S.elec && keepElec.test(i)); m.material = on && !keep ? ghostOf(m.userData.mat0) : m.userData.mat0; }
  if (S.sel) highlight(S.sel);
}
function colourLines(f, io) {
  const st = f.lines.split(","), byId = Object.fromEntries(TUBES.map((k, i) => [k, st[i]]));
  for (const [id, list] of Object.entries(S.tubes)) for (const o of list) {
    const s = byId[id] || "vent";
    if (S.air) { const c = COL[s] ?? COL.vent; o.material.color.setHex(c); o.material.emissive.setHex(s === "vent" ? 0 : c); o.material.emissiveIntensity = 0.7; }
    else { o.material.color.copy(o.userData.base.color); o.material.emissive.setHex(0); }
  }
  const sigOf = { W20: ["RA_WELD_REQ", "RA_HOME", "RA_DONE", "RA_GAS_OK"].some(io), W21: io("GAS_ON") || io("ARC_ON") || io("ARC_OK"), W22: io("LC_CLEAR"), W23: io("LC_CLEAR"), W24: io("DOOR_CLOSED"),
    W25: io("ESTOP_OK"), W26: io("START") || io("RESET"), W27: ["Y_TT_FWD", "Y_TT_REV", "Y_UNLOCK", "Y_CA_CLOSE", "Y_CA_OPEN", "Y_CB_CLOSE", "Y_CB_OPEN"].some(io), W28: io("Y_AIR"), W29: io("CAM_TRIG") || io("CAM_OK") || io("CAM_NG") };
  for (const [id, list] of Object.entries(S.cables)) {
    const c = !S.elec ? null : sigOf[id] ? COL.sig : COL.off;
    for (const o of list) { if (c !== null) { o.material.color.setHex(c); o.material.emissive.setHex(c === COL.off ? 0 : c); o.material.emissiveIntensity = 0.6; } else { o.material.color.copy(o.userData.base.color); o.material.emissive.setHex(0); } }
  }
}

// ------------------------------------------------------------------------------------------------ selection
function highlight(inst) {
  for (const m of S.pick) {
    const sel = m.userData.inst === inst;
    if (sel && !m.userData.hl) { m.userData.hl = m.material; m.material = m.material.clone(); m.material.emissive = new THREE.Color(0xb08a00); m.material.emissiveIntensity = 0.9; m.material.opacity = 1; m.material.transparent = false; m.material.depthWrite = true; }
    else if (!sel && m.userData.hl) { m.material = m.userData.hl; m.userData.hl = null; }
  }
}
function select(inst) {
  for (const m of S.pick) if (m.userData.hl) { m.material = m.userData.hl; m.userData.hl = null; }
  S.sel = inst; highlight(inst); S.iso.highlight(inst);
  if ($("tab-quiz").dataset.active === "1") { checkQuiz(inst); return; }
  showTab("part"); $("tab-part").innerHTML = partHtml(inst);
}
function partHtml(inst) {
  if (inst.startsWith("line:")) {
    const id = inst.slice(5), v = VALVES.find((x) => x.out2 === id || x.out4 === id);
    const txt = SUPPLY_INFO[id] || (v ? `${id}: ${v.tag} port ${v.out2 === id ? 2 : 4} -> ${ACTUATORS[v.act]?.tag} (${v.desc})` : `${id}: cable into the control cabinet`);
    return `<h3>${esc(id)}</h3><p>${esc(txt)}</p>`;
  }
  if (inst.startsWith("fastener:")) return `<h3>${esc(inst.slice(9))}</h3><p>Fastener (FabKit M1).</p>`;
  const v = VALVES.find((x) => x.id === inst);
  if (v) return `<h3><span class="tag">${esc(v.tag)}</span> ${esc(v.type === "C" ? "5/3 closed-centre valve" : v.type === "D" ? "5/2 bistable valve" : v.type === "F" ? "5/2 valve used as 3/2" : "5/2 valve, spring return")}</h3><p>${esc(v.desc)}</p><p class="dim">coils: ${esc(Object.values(v.coils).join(", "))}</p>`;
  const p = PARTS[inst];
  if (!p) return `<h3>${esc(inst)}</h3><p class="dim">FabKit component.</p>`;
  return `<h3>${p[0] ? `<span class="tag">${esc(p[0])}</span> ` : ""}${esc(p[1])}</h3><p>${esc(p[2])}</p><p class="dim">instance: ${esc(inst)}</p>`;
}
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(); let down = null;
canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
canvas.addEventListener("pointerup", (e) => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || e.button !== 0) return;
  const r = canvas.getBoundingClientRect(); mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const hits = ray.intersectObjects(S.pick.filter((m) => m.visible && m.isMesh && !(m.material.transparent && m.material.opacity < 0.2)), false);
  if (hits.length) select(hits[0].object.userData.inst);
});

// ------------------------------------------------------------------------------------------------ frames
async function loadRun(id) {
  S.run = RUNS.find((r) => r.id === id);
  const res = simulate(id); S.frames = res.frames; S.events = res.events; S.meta = res.meta; S.seams = res.seams;
  S.t = 0; S.playing = false; $("play").textContent = "Play";
  $("bannerLabel").textContent = S.run.label; $("bannerLabel").classList.toggle("fault", !!S.run.fault);
  $("bannerText").textContent = S.run.explain;
  buildBeads(res.seams); renderRunLog(); renderSeq(); applyFrame(0);
}
function frameAt(t) {
  const n = S.frames.length, u = Math.min(n - 1, Math.max(0, t / FRAME_DT)), i = Math.min(n - 2, Math.floor(u)), s = u - i, a = S.frames[i], b = S.frames[i + 1] || a;
  if (s <= 0) return a;
  const L = (x, y) => x + (y - x) * s, LP = (A, B) => A.map((p, k) => (Math.abs(p[0] - B[k][0]) + Math.abs(p[1] - B[k][1]) > 0.05 ? p : p.map((v, j) => L(v, B[k][j]))));
  return { ...a, qA: a.qA.map((v, k) => L(v, b.qA[k])), act: Object.fromEntries(Object.entries(a.act).map(([k, v]) => [k, L(v, b.act[k])])), PR: LP(a.PR, b.PR) };
}
const ioOf = (f) => (n) => f.io[IOI[n]] === "1";
function applyFrame(t) {
  S.t = Math.max(0, Math.min(t, S.meta.duration));
  const f = frameAt(S.t), io = ioOf(f), A = f.act;
  setRobot(f.qA);
  GP.torch.rotation.x = f.crash ? -6 * deg : 0;
  GP.tt.rotation.z = ttAngle(A.tt); GP.rack.position.x = 0.2 * A.tt; setAxis("tt/rod", 0.2 * A.tt);
  setAxis("pin/plate", 0.025 * A.pin); setAxis("cutter/plate", 0.025 * A.cutter);
  for (const C of GP.clamps) {
    const s = A[C.k ? "clampB" : "clampA"], cp = clampPose(s);
    C.pc.rotation.x = cp.pitch; C.pl.rotation.x = cp.psi; setAxis(`cl${C.k}${C.c}cyl/rod`, CLAMP.stroke * s);
  }
  GP.reamer.rotation.z = (GP.reamer.rotation.z + A.reamer * 0.9) % (2 * Math.PI); GP.mist.visible = A.spray > 0.5; GP.flash.visible = !!f.camFlash;
  GP.door.rotation.z = io("DOOR_CLOSED") ? 0 : 70 * deg;
  f.PR.forEach((p, i) => { const g = S.parts[i]; g.position.set(p[0], p[1], p[2]); g.rotation.set(0, 0, p[3]); });
  updateBeads(f);
  // arc: glow, light and sparks at the wire end
  const tc = tcpOf(f.qA, ROBOTS.A), arcOn = f.arc && S.arcFx, fi = Math.round(S.t / FRAME_DT);
  GP.arc.visible = arcOn; GP.sparks.visible = arcOn; GP.light.intensity = arcOn ? 1.2 + 0.6 * Math.sin(fi * 2.7) * Math.sin(fi * 1.3) : 0;
  if (arcOn) {
    GP.arc.position.set(tc[0], tc[1], tc[2]); GP.arc.scale.setScalar(0.8 + 0.4 * Math.abs(Math.sin(fi * 3.1))); GP.light.position.set(tc[0], tc[1], tc[2] + 0.01);
    const pos = GP.sparks.geometry.attributes.position.array;
    for (let i = 0; i < 90; i++) {
      const h = Math.sin(i * 12.9898 + 78.233) * 43758.5453, r1 = h - Math.floor(h), h2 = Math.sin(i * 39.346 + 11.135) * 24634.6345, r2 = h2 - Math.floor(h2);
      const life = ((fi * 0.07 + r1 * 3) % 1), ang = r2 * Math.PI * 2, sp = 0.15 + 0.35 * r1, tt = life * 0.12;
      pos[i * 3] = tc[0] + Math.cos(ang) * sp * tt; pos[i * 3 + 1] = tc[1] + Math.sin(ang) * sp * tt; pos[i * 3 + 2] = tc[2] + (0.6 * r2 + 0.2) * tt - 4.9 * tt * tt;
    }
    GP.sparks.geometry.attributes.position.needsUpdate = true;
  }
  for (const L of S.lamps) L.m.material.emissiveIntensity = io(L.sig) ? L.k : 0.02;
  M.led.emissiveIntensity = io("R_RUN") && !f.err ? 2 : 0;
  const door = S.named.get("cab/door"); if (door) door.visible = !S.door;
  updateLines(); colourLines(f, io);
  S.iso.update({ lines: Object.fromEntries(TUBES.map((k, i) => [k, f.lines.split(",")[i]])), spool: f.spool, io, act: A });
  updateUI(f, io);
}
function updateBeads(f) {
  const tc = tcpOf(f.qA, ROBOTS.A);
  for (const { s, m } of S.beads) {
    if (S.t < s.tStart) { m.visible = false; continue; }
    let uCur;
    if (s.tack) uCur = s.u0 + Math.min(1, (S.t - s.tStart) / 0.3) * 0.006;
    else if (s.tEnd !== null && S.t >= s.tEnd) uCur = s.uEnd;
    else { const g = S.parts[s.part], loc = g.worldToLocal(world.localToWorld(V(tc[0], tc[1], tc[2]))); uCur = Math.max(Math.min(loc.x, Math.max(s.u0, s.u1)), Math.min(s.u0, s.u1)); }
    const a = s.tack ? s.u0 - 0.003 : s.u0, b = s.tack ? uCur - 0.003 : uCur, len = Math.max(0.0005, Math.abs(b - a));
    m.visible = true; m.scale.set(1, len, 1); m.position.set((a + b) / 2, s.side * (PART.web.T / 2 + 0.0024), PART.base.T + 0.0024);
    const hot = s.tEnd === null || S.t < s.tEnd ? 1 : Math.max(0, 1 - (S.t - s.tEnd) / 4);
    m.material.emissiveIntensity = 2.2 * hot * hot;
  }
}

// ------------------------------------------------------------------------------------------------ UI
const PRESETS = {
  overview: [[-0.45, -2.35, 1.55], [0.0, 0.0, 0.05]], robot: [[-0.35, -0.55, 1.05], [0.20, 0.0, 0.30]], torch: null,
  turntable: [[-0.55, -0.95, 0.75], [-0.12, 0.0, 0.15]], fixture: [[-0.28, -0.30, 0.62], [0.04, 0.0, 0.23]], operator: [[-1.15, -0.75, 0.75], [-0.40, 0.0, 0.10]],
  service: [[0.62, 0.05, 0.72], [0.30, -0.27, 0.18]], welding: [[-1.75, -1.20, 0.55], [-1.05, 0.25, -0.35]], cabinet: [[1.05, -1.75, 0.45], [1.13, 0.0, -0.38]],
  valves: [[-0.25, -0.15, 0.55], [-0.25, 0.35, 0.05]], camera: [[-0.95, -0.55, 0.75], [-0.36, 0.0, 0.26]],
};
function setPreset(name) {
  let p = PRESETS[name];
  if (name === "torch") { const t = tcpOf(frameAt(S.t || 0).qA, ROBOTS.A); p = [[t[0] + 0.18, t[1] - 0.22, t[2] + 0.14], [t[0], t[1], t[2] + 0.02]]; }
  camera.position.copy(Z2Y(p[0])); controls.target.copy(Z2Y(p[1])); controls.update();
}
function showTab(name) {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
  document.querySelectorAll(".tab").forEach((d) => d.classList.toggle("on", d.id === `tab-${name}`));
  $("tab-quiz").dataset.active = name === "quiz" ? "1" : "0";
}
function setupUI() {
  for (const r of RUNS) $("runSel").add(new Option(r.label, r.id));
  $("runSel").onchange = () => loadRun($("runSel").value);
  const tog = (id, key) => { $(id).onclick = () => { S[key] = !S[key]; $(id).classList.toggle("on", S[key]); applyViewMode(); applyFrame(S.t); }; };
  tog("tAir", "air"); tog("tElec", "elec");
  $("tArc").onclick = () => { S.arcFx = !S.arcFx; $("tArc").classList.toggle("on", S.arcFx); applyFrame(S.t); };
  $("tDoor").onclick = () => { S.door = !S.door; $("tDoor").classList.toggle("on", S.door); $("tDoor").textContent = S.door ? "Show cabinet door" : "Hide cabinet door"; applyFrame(S.t); };
  $("tPid").onclick = () => $("pid").classList.toggle("hidden"); $("pidClose").onclick = () => $("pid").classList.add("hidden");
  $("explode").oninput = (e) => { S.explode = +e.target.value; applyExplode(); };
  for (const name of Object.keys(PRESETS)) { const b = document.createElement("button"); b.textContent = name[0].toUpperCase() + name.slice(1); b.onclick = () => setPreset(name); $("presets").append(b); }
  document.querySelectorAll("#tabs button").forEach((b) => { b.onclick = () => showTab(b.dataset.tab); });
  $("play").onclick = togglePlay;
  $("nextStep").onclick = () => { const i0 = Math.round(S.t / FRAME_DT), s0 = S.frames[Math.min(i0, S.frames.length - 1)].step; const j = S.frames.findIndex((f, i) => i > i0 && f.step !== s0); applyFrame(j < 0 ? S.meta.duration : S.frames[j].t); };
  $("speed").onchange = (e) => { S.speed = +e.target.value; };
  $("scrub").oninput = (e) => { S.playing = false; $("play").textContent = "Play"; applyFrame(+e.target.value / 1000 * S.meta.duration); };
  $("isoFit").onclick = () => S.iso.fit();
  $("isoBig").onclick = () => { $("dock").classList.toggle("big"); $("isoBig").textContent = $("dock").classList.contains("big") ? "Shrink" : "Enlarge"; };
  window.addEventListener("keydown", (e) => { if (e.code === "Space" && e.target.tagName !== "SELECT") { e.preventDefault(); togglePlay(); } });
  buildIoTab(); buildRobotTab(); renderQuiz();
  $("tab-weld").innerHTML = `<h4>Weld data: AI0 current, AI1 voltage, AI2 gas flow</h4><canvas id="weldChart" class="chart" width="640" height="380"></canvas>
    <div class="legendrow"><span><i style="background:#fbbf24"></i>current A</span><span><i style="background:#22d3ee"></i>voltage V (× 5)</span><span><i style="background:#4ade80"></i>gas l/min (× 10)</span><span><i style="background:#ff8a8a"></i>8 l/min limit</span></div>
    <div class="sub">Synergic programme: 185 A, 21.5 V, wire 7.5 m/min, travel 10 mm/s, gas 14 l/min (82 % Ar / 18 % CO2). Tacks 0.5 s; seams with 0.3 s pre-flow, 0.4 s crater fill, 0.5 s post-flow.</div>
    <h4>Welds per part</h4><div id="seamTab"></div>
    <h4>Post-weld camera (-BF1)</h4><div class="verdicts" id="camVerdicts"></div>`;
}
function togglePlay() { if (S.t >= S.meta.duration - 1e-6) S.t = 0; S.playing = !S.playing; $("play").textContent = S.playing ? "Pause" : "Play"; }
function buildIoTab() {
  const cell = (r, out) => `<div class="io ${out ? "out" : ""}" data-io="${r[0]}" title="${esc(IO_INFO[r[0]] || "")}"><span>${r[0]}</span><span class="a">${r[1]}</span></div>`;
  $("tab-io").innerHTML = `<h4>PLC -KF1 inputs</h4><div class="iogrid">${PLC_IO.filter((r) => r[1].startsWith("DI")).map((r) => cell(r)).join("")}</div>
    <h4>PLC -KF2 analog (4AI)</h4><div class="iogrid">${AI_IO.map((r) => `<div class="io" title="${esc(r[2])}"><span>${r[0]}</span><span class="a" id="ai${r[1]}">${r[1]}</span></div>`).join("")}</div>
    <h4>PLC -KF1 outputs</h4><div class="iogrid">${PLC_IO.filter((r) => r[1].startsWith("DO")).map((r) => cell(r, true)).join("")}</div>
    <h4>Robot controller (T3 standard I/O)</h4><div class="iogrid">${ROBOT_IO.map((r) => cell(r, r[1].startsWith("Out"))).join("")}</div>`;
  S.ioCells = [...document.querySelectorAll("[data-io]")];
}
function buildRobotTab() {
  $("tab-robot").innerHTML = `<div class="sub" id="rdisp"></div><h4>SPEL+ program (illustrative)</h4><div class="prog" id="prog">${PROGRAM.map(([, s], i) => `<div data-l="${i}">${esc(s)}</div>`).join("")}</div>
    <h4>Joints</h4><div class="joints" id="joints">${["J1", "J2", "J3", "J4"].map((j) => `<span>${j}</span><div class="bar"><i id="bar${j}"></i></div><span class="mono" id="val${j}"></span>`).join("")}</div>`;
  S.progLines = [...document.querySelectorAll("#prog div")];
}
function renderSeq() {
  $("tab-seq").innerHTML = `<h4>Turntable sequence (timeline)</h4><table class="seq">${STEPS.map((s) => `<tr data-s="${s.split(" ")[0]}"><td class="tag">${s.split(" ")[0]}</td><td>${esc(s.split(" ").slice(1).join(" "))}</td></tr>`).join("")}</table>
    <h4>In parallel</h4><div class="kv"><span class="k">Robot</span><span id="seqR"></span><span class="k">Table</span><span id="seqT"></span><span class="k">Fan</span><span id="seqF"></span></div>`;
  S.seqRows = [...document.querySelectorAll("#tab-seq tr")];
}
function renderRunLog() {
  const m = S.meta;
  $("tab-run").innerHTML = `<h3>${esc(m.label)}</h3><p>${esc(m.explain)}</p><div class="kv"><span class="k">Completed</span><span>${m.completed ? "yes, batch of 4" : "no"}</span>
    <span class="k">Cycle time</span><span>${m.cycleTime ? m.cycleTime.toFixed(1) + " s per part (simulated)" : "-"}</span><span class="k">Counters</span><span>GOOD ${m.good}, REJECT ${m.reject}</span>
    ${m.hold ? `<span class="k">Stop</span><span>${esc(m.hold)}</span>` : ""}</div>
    <h4>Events</h4><div class="events">${S.events.map((e) => `<div data-t="${e.t}" class="${e.kind}"><span class="t">${e.t.toFixed(2)} s</span>${esc(e.text)}</div>`).join("")}</div>`;
  $("tab-run").querySelectorAll(".events div").forEach((d) => { d.onclick = () => applyFrame(+d.dataset.t); });
}
function renderQuiz() {
  const q = QUIZ[S.quiz];
  $("tab-quiz").innerHTML = `<p class="dim">Answer by clicking in the 3D view or the ISO diagram. ${S.quizDone.size} / ${QUIZ.length} solved.</p>
    <div class="quizq ${S.quizDone.has(S.quiz) ? "ok" : ""}"><b>Q${S.quiz + 1}.</b> ${esc(q.q)}<div id="quizFb" class="dim"></div><div class="quizbtns"><button id="qHint">Hint</button><button id="qNext">Next question</button></div></div>`;
  $("qHint").onclick = () => { $("quizFb").textContent = q.hint; };
  $("qNext").onclick = () => { S.quiz = (S.quiz + 1) % QUIZ.length; renderQuiz(); showTab("quiz"); };
}
function checkQuiz(inst) {
  const q = QUIZ[S.quiz];
  if (q.answer.includes(inst)) { S.quizDone.add(S.quiz); renderQuiz(); $("quizFb").innerHTML = `<span style="color:var(--sig)">Correct.</span> ${esc(q.explain)}`; }
  else $("quizFb").textContent = `Not ${PARTS[inst]?.[0] || inst}. Try again or take a hint.`;
}
function drawWeld() {
  const c = $("weldChart"); if (!c || !$("tab-weld").classList.contains("on")) return;
  const g = c.getContext("2d"), W = c.width, H = c.height, span = 15, t1 = Math.max(span, S.t), t0 = t1 - span;
  g.clearRect(0, 0, W, H); g.font = "13px system-ui"; g.lineWidth = 1;
  const x = (t) => 40 + (t - t0) / span * (W - 50), y = (v) => H - 25 - v / 300 * (H - 40);
  g.strokeStyle = "#3a322c"; g.fillStyle = "#b3a89f";
  for (const v of [0, 100, 200, 300]) { g.beginPath(); g.moveTo(40, y(v)); g.lineTo(W - 10, y(v)); g.stroke(); g.fillText(String(v), 4, y(v) + 4); }
  g.setLineDash([6, 4]); g.strokeStyle = "#ff8a8a"; g.beginPath(); g.moveTo(40, y(80)); g.lineTo(W - 10, y(80)); g.stroke(); g.setLineDash([]);
  const i0 = Math.max(0, Math.floor(t0 / FRAME_DT)), i1 = Math.min(S.frames.length - 1, Math.round(S.t / FRAME_DT));
  for (const [k, col, sc] of [[0, "#fbbf24", 1], [1, "#22d3ee", 5], [2, "#4ade80", 10]]) {
    g.strokeStyle = col; g.lineWidth = 2; g.beginPath();
    for (let i = i0; i <= i1; i += 2) { const fr = S.frames[i], px = x(fr.t), py = y(Math.min(300, fr.ai[k] * sc)); if (i === i0) g.moveTo(px, py); else g.lineTo(px, py); }
    g.stroke();
  }
}
function renderSeams() {
  const el = $("seamTab"); if (!el || !$("tab-weld").classList.contains("on")) return;
  const parts = [...new Set(S.seams.map((s) => s.part))];
  el.innerHTML = parts.length ? `<table class="seamtab"><tr><th>part</th>${SEAMS.map((s) => `<th>${s.id}</th>`).join("")}<th></th></tr>${parts.map((p) => {
    const row = SEAMS.map((sm) => { const s = S.seams.find((x) => x.part === p && x.seam === sm.id); if (!s || S.t < s.tStart) return "<td>·</td>"; if (s.tEnd === null || S.t < s.tEnd) return `<td class="run">arc</td>`; if (!s.tack && Math.abs(s.uEnd - s.u0) < Math.abs(s.u1 - s.u0) - 0.005) return `<td class="ng">${(Math.abs(s.uEnd - s.u0) * 1000).toFixed(0)} mm</td>`; return s.ok ? `<td class="ok">OK</td>` : `<td class="ng">NG</td>`; }).join("");
    const pm = S.meta.parts[p], out = S.frames[Math.min(S.frames.length - 1, Math.round(S.t / FRAME_DT))].PR[p];
    return `<tr><td>${p + 1}</td>${row}<td>${pm.dest && out[0] < -0.4 && out[1] > 0.1 ? (pm.dest === "ok" ? "good" : "reject") : ""}</td></tr>`; }).join("")}</table>` : `<div class="dim">no weld yet</div>`;
}
function updateUI(f, io) {
  $("time").textContent = `${S.t.toFixed(2)} s`; $("scrub").value = String(Math.round(S.t / S.meta.duration * 1000));
  $("stepName").textContent = f.hold ? `${STEPS[f.step]}  ·  ${f.hold}` : STEPS[f.step]; $("stepName").style.color = f.hold ? "#ff8a8a" : "";
  for (const c of S.ioCells) c.classList.toggle("on", io(c.dataset.io));
  $("aiAI0").textContent = `${f.ai[0].toFixed(0)} A`; $("aiAI1").textContent = `${f.ai[1].toFixed(1)} V`; $("aiAI2").textContent = `${f.ai[2].toFixed(1)} l/min`;
  S.progLines.forEach((d, i) => { d.classList.toggle("cur", i === f.line && !f.err); d.classList.toggle("err", i === f.line && !!f.err); });
  const R = ROBOTS.A;
  ["J1", "J2", "J3", "J4"].forEach((j, i) => { const v = f.qA[i], fr = i === 2 ? -v / R.lim[2] : (v / R.lim[i] + 1) / 2; $(`bar${j}`).style.left = `calc(${(fr * 100).toFixed(1)}% - 1px)`; $(`val${j}`).textContent = i === 2 ? `${(v * 1000).toFixed(1)} mm` : `${(v / deg).toFixed(1)}°`; });
  $("rdisp").textContent = f.disp || ""; $("seqR").textContent = f.disp || "";
  $("seqT").textContent = `${(f.act.tt * 180).toFixed(0)}°, pin ${io("PIN_IN") ? "in" : io("PIN_OUT") ? "out" : "moving"}, fixture ${"AB"[f.inner]} inside`; $("seqF").textContent = f.fan ? (io("FAN_OK") ? "running" : "starting") : "off";
  S.seqRows.forEach((r) => r.classList.toggle("cur", r.dataset.s === f.plc.replace(/b$/, "")));
  $("hud").innerHTML = `<span class="lamp g ${io("H_GREEN") ? "on" : ""}"></span><span class="lamp a ${io("H_AMBER") ? "on" : ""}"></span><span class="lamp r ${io("H_RED") ? "on" : ""}"></span>
    &nbsp;GOOD <b>${f.good}</b> · REJECT <b>${f.reject}</b><br>${f.arc ? `<span style="color:#fbbf24">arc ${f.ai[0].toFixed(0)} A / ${f.ai[1].toFixed(1)} V</span> · ` : ""}gas ${f.ai[2].toFixed(1)} l/min · air ${(f.pSup * 6).toFixed(1)} bar${io("LC_CLEAR") ? "" : ` · <span style="color:#ff8a8a">light curtain</span>`}${io("DOOR_CLOSED") ? "" : ` · <span style="color:#ff8a8a">door open</span>`}`;
  $("tab-run").querySelectorAll(".events div").forEach((d) => d.classList.toggle("past", +d.dataset.t > S.t));
  drawWeld(); renderSeams();
  const cv = $("camVerdicts"); if (cv) cv.innerHTML = S.events.filter((e) => e.text.startsWith("camera") && e.t <= S.t).map((e) => { const ok = / OK - /.test(e.text); return `<div><span>${esc(e.text.replace(/^camera -BF1: /, ""))}</span><span class="${ok ? "okv" : "ng"}">${ok ? "OK" : "NG"}</span></div>`; }).join("") || `<div class="dim">no part checked yet</div>`;
}
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (S.playing && S.meta) { let t = S.t + dt * S.speed; if (t >= S.meta.duration) { t = S.meta.duration; S.playing = false; $("play").textContent = "Play"; } applyFrame(t); }
  controls.update(); renderer.render(scene, camera); requestAnimationFrame(loop);
}
window.__demo = { S, applyFrame, loadRun, setPreset, select, RB, GP, camera, controls, frameAt };
init().catch((e) => { console.error(e); $("loading").textContent = "Failed to load: " + e.message; });
