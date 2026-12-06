// Static content of the MIG welding cell: valves, actuators, tubes, I/O, steps, robot program, runs, part info, quiz.

// Valve types: S = 5/2 single solenoid spring return, D = 5/2 bistable, C = 5/3 closed centre, F = 5/2 used as 3/2.
export const VALVES = [
  { id: "qm1", tag: "-QM1", mf: "A", type: "C", coils: { c14: "Y_TT_FWD", c12: "Y_TT_REV" }, out4: "T02", out2: "T03", act: "tt", desc: "turntable drive, 5/3 closed centre: 14 = to 180 deg, 12 = back to 0 deg, both off = table held" },
  { id: "qm2", tag: "-QM2", mf: "A", type: "S", coils: { c14: "Y_UNLOCK" }, out4: "T04", out2: "T05", act: "pin", desc: "lock pin: spring = pin in (table locked), 14 = pin out" },
  { id: "qm3", tag: "-QM3", mf: "A", type: "D", coils: { c14: "Y_CA_CLOSE", c12: "Y_CA_OPEN" }, out4: "T06", out2: "T07", act: "clampA", desc: "fixture A clamps (bistable: they stay closed if power fails): 14 = close, 12 = open" },
  { id: "qm4", tag: "-QM4", mf: "A", type: "D", coils: { c14: "Y_CB_CLOSE", c12: "Y_CB_OPEN" }, out4: "T08", out2: "T09", act: "clampB", desc: "fixture B clamps: 14 = close, 12 = open" },
  { id: "qm5", tag: "-QM5", mf: "A", type: "S", coils: { c14: "Y_CUT" }, out4: "T10", out2: "T11", act: "cutter", desc: "wire cutter of the torch service station (robot output)" },
  { id: "qm6", tag: "-QM6", mf: "A", type: "F", coils: { c14: "Y_REAM" }, out4: "T12", act: "reamer", desc: "nozzle reamer air motor, 5/2 used as 3/2 (robot output)" },
  { id: "qm7", tag: "-QM7", mf: "A", type: "F", coils: { c14: "Y_SPRAY" }, out4: "T13", act: "spray", desc: "anti-spatter spray, 5/2 used as 3/2 (robot output)" },
];
export const ACTUATORS = {
  tt: { tag: "-MM1", title: "Turntable drive: ISO 15552 Ø63 × 200 + rack", stroke: 0.2, t: [1.4, 1.4], sensors: { ret: "TT_0", ext: "TT_180" } },
  pin: { tag: "-MM2", title: "Lock pin: guided cylinder Ø20 × 25", stroke: 0.025, t: [0.15, 0.15], extendOn: "2", sensors: { ext: "PIN_IN", ret: "PIN_OUT" } },
  clampA: { tag: "-MM3", title: "Fixture A clamps: 2 × ISO 15552 Ø32 × 50, clevis", stroke: 0.05, t: [0.35, 0.35], sensors: { ret: "CA_OPEN", part: "CA_CLOSED", over: "CA_OVER" } },
  clampB: { tag: "-MM4", title: "Fixture B clamps: 2 × ISO 15552 Ø32 × 50, clevis", stroke: 0.05, t: [0.35, 0.35], sensors: { ret: "CB_OPEN", part: "CB_CLOSED", over: "CB_OVER" } },
  cutter: { tag: "-MM5", title: "Wire cutter: guided cylinder Ø16 × 25", stroke: 0.025, t: [0.06, 0.06], sensors: { ret: "CUT_RET" } },
  reamer: { tag: "-MA1", title: "Nozzle reamer: air motor", stroke: 1, t: [0.2, 0.3], sensors: {} },
  spray: { tag: "-RN1", title: "Anti-spatter spray nozzle", stroke: 1, t: [0.03, 0.05], sensors: {} },
};
export const TUBES = ["T00", "T01", ...VALVES.flatMap((v) => [v.out4, v.out2].filter(Boolean))];
export const SUPPLY_INFO = { T00: "T00 supply: shop air (ISO 6150 coupling) -> FRL -> -QM0 soft-start / dump valve", T01: "T01 supply: -QM0 -> valve manifold" };

// ---------------------------------------------------------------- I/O
export const PLC_IO = [
  ["TT_0", "DI0"], ["TT_180", "DI1"], ["PIN_IN", "DI2"], ["PIN_OUT", "DI3"],
  ["CA_OPEN", "DI4"], ["CA_CLOSED", "DI5"], ["CA_OVER", "DI6"], ["CB_OPEN", "DI7"], ["CB_CLOSED", "DI8"], ["CB_OVER", "DI9"],
  ["DOOR_CLOSED", "DI10"], ["LC_CLEAR", "DI11"], ["ESTOP_OK", "DI12"], ["AIR_OK", "DI13"], ["START", "DI14"], ["RESET", "DI15"],
  ["TORCH_OK", "DI16"], ["FAN_OK", "DI17"], ["RA_HOME", "DI18"], ["RA_DONE", "DI19"], ["RA_NG", "DI20"], ["R_ERROR", "DI21"], ["ARC_OK", "DI22"], ["CAM_OK", "DI23"], ["CAM_NG", "DI24"],
  ["Y_TT_FWD", "DO0"], ["Y_TT_REV", "DO1"], ["Y_UNLOCK", "DO2"], ["Y_CA_CLOSE", "DO3"], ["Y_CA_OPEN", "DO4"], ["Y_CB_CLOSE", "DO5"], ["Y_CB_OPEN", "DO6"],
  ["Y_AIR", "DO7"], ["Y_FAN", "DO8"], ["H_GREEN", "DO9"], ["H_AMBER", "DO10"], ["H_RED", "DO11"], ["R_RUN", "DO12"], ["RA_WELD_REQ", "DO13"], ["RA_GAS_OK", "DO14"], ["CAM_TRIG", "DO15"],
];
export const AI_IO = [["I_WELD", "AI0", "weld current 0-400 A"], ["U_ARC", "AI1", "arc voltage 0-50 V"], ["Q_GAS", "AI2", "gas flow 0-30 l/min (-BF3)"]];
export const ROBOT_IO = [
  ["WELD_REQ", "In 0"], ["GAS_OK", "In 1"], ["ARC_OK_R", "In 2"], ["TORCH_OK_R", "In 3"],
  ["HOME", "Out 0"], ["WELD_DONE", "Out 1"], ["WELD_NG", "Out 2"], ["GAS_ON", "Out 3"], ["ARC_ON", "Out 4"], ["Y_CUT", "Out 8"], ["Y_REAM", "Out 9"], ["Y_SPRAY", "Out 10"],
];
export const IO_NAMES = [...PLC_IO.map((r) => r[0]), ...ROBOT_IO.map((r) => r[0])];
export const IO_INFO = {
  TT_0: "-BG1 turntable at 0 deg (fixture A inside)", TT_180: "-BG2 turntable at 180 deg (fixture B inside)", PIN_IN: "-BG3 lock pin in: table locked",
  CA_CLOSED: "-BG5 fixture A clamped on a part", CA_OVER: "-BG6 fixture A clamp over-travel: no part", CB_CLOSED: "-BG8 fixture B clamped on a part", CB_OVER: "-BG9 fixture B clamp over-travel: no part",
  DOOR_CLOSED: "-BG10 maintenance door closed (interlock switch ISO 14119)", LC_CLEAR: "-BF2 light curtain at the load side clear", TORCH_OK: "-BG11 torch breakaway closed",
  FAN_OK: "-QA1 contactor aux: extraction fan running", ARC_OK: "-TB1 power source: arc established", RA_WELD_REQ: "robot In 0: part clamped inside, table locked: weld it",
  RA_GAS_OK: "robot In 1: gas flow (AI2) at least 8 l/min", CAM_OK: "-BF1 camera: every weld present and long enough", CAM_NG: "-BF1 camera: weld missing or too short",
};

// ---------------------------------------------------------------- steps (turntable sequence = the timeline)
export const STEPS = [
  "T0 init: air on, start the robot program",
  "T1 operator unloads / loads the outer fixture, presses START",
  "T2 close the outer clamps",
  "T3 check: clamped on a part, not over-travel",
  "T4 wait: robot done and at home",
  "T5 light curtain clear, pull the lock pin",
  "T6 turn the table 180 deg",
  "T7 lock pin in",
  "TC camera checks the welded part on the unload side",
  "T8 robot welds the inner part; open the outer clamps",
  "T9 batch complete",
];
export const STEP_INDEX = Object.fromEntries(STEPS.map((s, i) => [s.split(" ")[0], i]));
export const PLC_SEQ = [
  ["T0", "set Y_AIR H_AMBER", "AIR_OK & START", "then R_RUN"],
  ["T1", "operator at the outer fixture", "START", "unload welded part, load a blank"],
  ["T2", "set Y_Cx_CLOSE (outer fixture)", "Cx_CLOSED or Cx_OVER", "timeout 1.5 s"],
  ["T3", "Cx_OVER -> red, hold (part missing)", "Cx_CLOSED", ""],
  ["T4", "", "RA_HOME & (RA_DONE or inner empty)", "robot outside the table"],
  ["T5", "set Y_UNLOCK", "LC_CLEAR & PIN_OUT", ""],
  ["T6", "Y_TT_FWD or Y_TT_REV (alternating)", "TT_180 / TT_0", "LC broken -> both coils off: table held"],
  ["T7", "reset Y_UNLOCK", "PIN_IN", ""],
  ["TC", "pulse CAM_TRIG (welded part outside)", "CAM_OK or CAM_NG", "NG -> reject bin, amber"],
  ["T8", "set RA_WELD_REQ · Y_Cx_OPEN (outer)", "Cx_OPEN", "robot welds in parallel"],
  ["safety", "door, E-stop, torch breakaway -> safety relay -> arc enable of -TB1", "", "hard-wired, not through the PLC"],
  ["fan", "Y_FAN on with GAS_ON, off 20 s after the last arc", "FAN_OK", "-QA1 contactor, -QA0 MPCB"],
  ["gas", "RA_GAS_OK = AI2 >= 8 l/min", "", "checked by the robot after pre-flow"],
];

// ---------------------------------------------------------------- robot program (SPEL+, illustrative)
export const PROGRAM = [
  ["fn", "Function main                ' robot A: MIG welding"],
  ["motor", "  Motor On : Power High : Speed 50 : Accel 50, 50"],
  ["do", "  Do"],
  ["wreq", "    On HOME : Wait Sw(WELD_REQ) : Off HOME"],
  ["for", "    For s = 1 To 4               ' tack 1, tack 2, seam 1, seam 2"],
  ["jump", "      Jump P_app(s) LimZ Z_SAFE"],
  ["move", "      Move P_start(s)             ' linear, torch 45 deg to the web"],
  ["gas", "      On GAS_ON : Wait 0.3          ' pre-flow"],
  ["gaschk", "      Wait Sw(GAS_OK), 2 : If TW Then Error 9101   ' gas flow low"],
  ["arc", "      On ARC_ON : Wait Sw(ARC_OK_R), 0.5 : If TW Then Error 9102"],
  ["weld", "      If Tack(s) Then Wait 0.5 Else Move P_end(s) SpeedS 10   ' 10 mm/s"],
  ["crater", "      Wait 0.4 : Off ARC_ON : Wait 0.1        ' crater fill, burnback"],
  ["post", "      Wait 0.5 : Off GAS_ON                    ' post-flow"],
  ["retract", "      Move Here +TLZ(25)"],
  ["next", "    Next s"],
  ["home", "    Jump P_home LimZ Z_SAFE : On HOME : On WELD_DONE"],
  ["wrel", "    Wait Sw(WELD_REQ) = Off : Off WELD_DONE, WELD_NG"],
  ["svc", "    If parts Mod 4 = 0 Then Call TorchService     ' ream, spray, cut wire"],
  ["loop", "  Loop"],
  ["fend", "Fend"],
  ["ts", "Function TorchService"],
  ["tream", "  Jump P_ream : On Y_REAM : Wait 1.2 : Off Y_REAM"],
  ["tspray", "  Jump P_spray : On Y_SPRAY : Wait 0.3 : Off Y_SPRAY"],
  ["tcut", "  Jump P_cut : On Y_CUT : Wait 0.15 : Off Y_CUT"],
  ["tend", "Fend"],
];
export const LN = Object.fromEntries(PROGRAM.map(([k], i) => [k, i]));

// ---------------------------------------------------------------- runs
export const RUNS = [
  { id: "normal", label: "Normal run", fault: null,
    explain: "Normal run: 4 T brackets. The operator loads a blank into the outer fixture and presses START, the clamps close, the table turns 180 deg and locks, then the robot tacks and welds the part while the operator unloads the finished part and loads the next blank. A torch service (ream, spray, cut wire) follows the 4th part." },
  { id: "gas", label: "Gas bottle running empty", fault: { gasLow: 2 },
    explain: "From part 2 on the bottle cannot hold the flow: after the 0.3 s pre-flow the flow sensor reads about 5 l/min, below the 8 l/min limit. The robot does not strike the arc, waits 2 s for GAS_OK and stops with error 9101; the PLC switches the amber lamp on (change the bottle)." },
  { id: "missing", label: "Blank missing in the fixture", fault: { missing: 3 },
    explain: "For the 3rd part the operator presses START without a blank in the fixture. The clamps run into over-travel (Cx_OVER), the PLC does not turn the table and holds with the red lamp. The part inside is finished normally." },
  { id: "door", label: "Maintenance door opened", fault: { door: 2 },
    explain: "While seam 1 of part 2 is welded someone opens the maintenance door. The interlock switch opens the safety relay: the arc goes off at once and the robot makes a protective stop. After the door is closed and RESET pressed, the robot aborts the part (seam incomplete, WELD_NG) and the PLC sends it to the reject bin. GOOD 3 / REJECT 1." },
  { id: "crash", label: "Part placed crooked: torch crash", fault: { crash: 3 },
    explain: "Part 3 lies 8 deg crooked in the fixture. On the way to the first tack the gas nozzle hits the web, the torch breakaway deflects and opens its switch: TORCH_OK off, robot emergency stop (error 9103), arc disabled, red lamp. The cell needs an operator." },
  { id: "short", label: "Seam taught too short: camera NG", fault: { shortSeam: { part: 2, seam: "seam2", frac: 0.75 } },
    explain: "The end point of seam 2 was taught 25 mm short. The robot welds as programmed and reports the part done, but the post-weld camera on the unload side measures 75 mm instead of 100 mm: CAM_NG, amber lamp, and the operator puts part 2 into the reject bin. GOOD 3 / REJECT 1." },
  { id: "curtain", label: "Light curtain broken while turning", fault: { curtain: 2 },
    explain: "During the 2nd turn the operator reaches into the load area. LC_CLEAR drops, the PLC switches both coils of the 5/3 valve off and the table stops where it is (closed centre). When the hand is out and RESET is pressed the table finishes its turn." },
];

// ---------------------------------------------------------------- component info (Part tab)
export const PARTS = {
  robotA: ["-MR1", "Epson T3-401S, welding robot", "Welds horizontal fillet seams: the torch is tilted 45 deg and J4 turns it so it always points at the web. Linear moves (Move) for the seams, Jump for the rest."],
  riserA: ["", "Robot pedestal, 380 mm", ""],
  torch: ["-WT1", "MIG torch, 45 deg swan neck", "Procedural model. Wire 1.0 mm, 12 mm stick-out; TCP = wire end."], tb: ["-BG11", "Torch breakaway mount ISO 9409-1-50", "Crash protection between flange and torch; its switch TORCH_OK is in the safety circuit."],
  mig: ["-TB1", "MIG/MAG power source 350 A", "Synergic programme 185 A / 21.5 V / 7.5 m/min. Robot interface: ARC_ON, GAS_ON in, ARC_OK out; analog current and voltage to the PLC."],
  feeder: ["-WF1", "Wire feeder (procedural)", "4-roll drive, gas valve and wire spool; hose package to the torch."], bottle: ["-WG1", "Shielding gas bottle, 82 % Ar / 18 % CO2", ""],
  reg: ["-RN2", "Gas regulator with flowmeter FM30", "Set to 14 l/min; a flow sensor -BF3 behind it reports the real flow to AI2."],
  tt: ["-MM1", "Turntable drive, ISO 15552 Ø63 × 200", "Pushes a rack on a pinion of 63.7 mm radius: 200 mm = 180 deg. 5/3 closed-centre valve with meter-out flow control."],
  turntable: ["", "180 deg turntable with divider", "Procedural. The divider keeps the operator side out of the arc light and spatter."],
  rack: ["", "Rack and pinion", "Procedural"], pin: ["-MM2", "Lock pin, guided cylinder Ø20 × 25", "Spring position = pin in: the table cannot move without air."],
  clampA: ["-MM3", "Toggle clamp, ISO 15552 Ø32 × 50 on a rear pivot", "The cylinder swings about its rear pivot; the ISO 8140 rod clevis drives the bell crank."], clampB: ["-MM4", "Toggle clamp, ISO 15552 Ø32 × 50", "Fixture B."],
  fixA: ["", "Welding fixture A", "Locates the base plate and the web; the clamps press the plate ends."], fixB: ["", "Welding fixture B", ""],
  cutter: ["-MM5", "Wire cutter, guided cylinder Ø16 × 25", ""], service: ["-WS1", "Torch service station", "Nozzle reamer (air motor -MA1), anti-spatter spray, wire cutter."],
  fume: ["-EF1", "Fume extraction nozzle", "Fan motor -MA2 switched by contactor -QA1, protected by MPCB -QA0."],
  cam: ["-BF1", "Smart camera VC1, post-weld check", "On the unload side, outside the divider's sweep. Checks that both tacks and both seams are there and long enough (seams at least 95 mm); only parts it passes go into the good box."], camBr: ["", "Adjustable camera bracket", ""], camPost: ["", "Camera post, slot-8 40 × 40", ""],
  door: ["-BG10", "Maintenance door with safety interlock switch ISO 14119", "Opening it switches the arc off and stops the robot (safety relay)."],
  guard: ["", "Welding screens on a slot-8 frame", "Procedural panels."], lcTX: ["-BF2", "Safety light curtain type 4, emitter", "Guards the load side while the table turns."], lcRX: ["-BF2", "Safety light curtain type 4, receiver", ""],
  mv: ["-QM0A", "Valve manifold ISO 15407-1, 8 stations", "7 valves + blanking plate."], frl: ["-AZ1", "Air service unit G1/4 with ISO 6150 coupling", ""], dv: ["-QM0", "Soft-start / dump valve (FabKit M1)", ""],
  cab: ["+UC1", "Floor-standing cabinet 600 × 1000 × 350", "Main isolator -QB1, MCB 3P -FC1, MPCB -QA0, contactor -QA1, PSU -TB2, PLC -KF1 with 4AI -KF2."],
  plc: ["-KF1", "Compact PLC 16 DI / 16 DO + 8 DI", ""], ai: ["-KF2", "Analog input module 4AI", "AI0 weld current, AI1 arc voltage, AI2 gas flow."], isolator: ["-QB1", "Main switch 3P 25 A", ""], mcb: ["-FC1", "MCB 3P C16", ""],
  mpcb: ["-QA0", "Motor protection breaker 1-1.6 A", "Fan motor."], contactor: ["-QA1", "Contactor 9 A, 24 V DC coil", "Switches the fan; aux contact FAN_OK."], psu: ["-TB2", "24 V DC power supply, 3-phase, 10 A", ""],
  stack: ["-PF1", "Stack light (FabKit M1)", ""], estop: ["-SF1", "E-stop (FabKit M1)", ""], buttons: ["-SF2", "START / RESET (FabKit M1)", ""],
  tote: ["-WB1", "Good parts box (FabKit M1 tote)", ""], bin_r: ["-WB2", "Reject bin (FabKit M1)", ""], stock: ["", "Blank stock for the operator", ""],
  part: ["", "T bracket, S235: base 170 × 80 × 6, web 100 × 50 × 6", "Two tack welds, two 100 mm fillet seams a4."],
};

// ---------------------------------------------------------------- quiz
export const QUIZ = [
  { q: "Which device switches the arc off when the maintenance door opens?", answer: ["door"], hint: "Yellow, ISO 14119.", explain: "The interlock switch -BG10 opens the safety relay, which removes the arc enable of the power source: no PLC or robot program involved." },
  { q: "Which actuator turns the table?", answer: ["tt"], hint: "The biggest cylinder in the cell.", explain: "-MM1, ISO 15552 Ø63 × 200, through a rack on a pinion: 200 mm stroke = 180 deg." },
  { q: "Which valve holds the table when the light curtain is broken?", answer: ["qm1"], hint: "Three positions.", explain: "-QM1, 5/3 closed centre: with both coils off both cylinder chambers are shut." },
  { q: "What protects the torch if it hits the part?", answer: ["tb"], hint: "Between the robot and the torch.", explain: "The breakaway mount deflects and opens TORCH_OK: emergency stop." },
  { q: "Which component tells the robot there is enough shielding gas?", answer: ["ai"], hint: "Analog.", explain: "The flow sensor signal goes to AI2 of the 4AI module -KF2; the PLC sets RA_GAS_OK at 8 l/min or more." },
  { q: "Which device decides that a welded part may go into the good box?", answer: ["cam"], hint: "It looks at the part after the table has turned.", explain: "The smart camera -BF1 on the unload side checks every weld for presence and length; NG parts go into the reject bin." },
  { q: "Which cylinder swings about its own rear pivot?", answer: ["clampA", "clampB"], hint: "It has a rod clevis.", explain: "The toggle clamps: Ø32 × 50 on a rear pivot, ISO 8140 clevis on a bell crank." },
];
