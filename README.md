# MIG welding cell — Epson T3, 180° turntable and FabKit pneumatics

[![CI](https://github.com/sergiudanstan/mig-weld-cell/actions/workflows/ci.yml/badge.svg)](https://github.com/sergiudanstan/mig-weld-cell/actions/workflows/ci.yml)
[![CodeQL](https://github.com/sergiudanstan/mig-weld-cell/actions/workflows/codeql.yml/badge.svg)](https://github.com/sergiudanstan/mig-weld-cell/actions/workflows/codeql.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/sergiudanstan/mig-weld-cell/badge)](https://scorecard.dev/viewer/?uri=github.com/sergiudanstan/mig-weld-cell)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)


Interactive browser demo of a robotic MIG/MAG welding cell on a 1.6 × 0.8 m table: an **Epson T3-401S** carries a MIG torch on a
**torch breakaway mount** and welds T brackets (two tacks and two 100 mm fillet seams) on a **180° turntable** with a divider, while the
operator unloads and loads the other side. The table is turned by an ISO 15552 Ø63 × 200 cylinder through a rack and pinion and
locked by a pin; each fixture has two **toggle clamps** (ISO 15552 Ø32 × 50 on a rear pivot with an ISO 8140 rod clevis). Air and
electrical views, live ISO 1219 diagram, P&ID, PLC / analog / robot I/O, SPEL+ listing, weld chart (current, voltage, gas flow), post-weld
camera check, quiz, run log and seven runs with faults.

**[Launch the weld-cell demo](https://sergiudanstan.github.io/mig-weld-cell/)** · [Releases](https://github.com/sergiudanstan/mig-weld-cell/releases)

> Educational browser simulation. The virtual weld process, inspection, current/voltage charts, PLC and robot examples, pneumatic and electrical drawings, guards and interlocks are not validated manufacturing instructions, welding qualification or safety-rated controls. Real welding and machine commissioning require separate qualified engineering validation.

## Process overview

```mermaid
flowchart LR
  A[Load fixture] --> B[Simulated turntable]
  B --> C[Virtual weld cycle]
  C --> D[Simulated post-weld inspection]
  D -->|Pass| E[Good parts]
  D -->|Fail| F[Rejects]
```

## Quick start

Locally: open `Open demo.command` (macOS), or run `python3 -m http.server 8798 --bind 127.0.0.1` in this folder and visit
http://127.0.0.1:8798/. Tests: `npm ci --ignore-scripts && npm test && npm run test:smoke` (see CONTRIBUTING.md).

## The cell

1. **Turntable**: 180° indexing between the operator side and the robot side, divider screen against arc light and spatter,
   5/3 closed-centre valve (the table stops where it is if the light curtain is broken), lock pin whose spring position is "in".
2. **Fixtures**: locators for the base plate and the web, two toggle clamps each. The clamp sensors tell "clamped on a part" from
   "over-travel" (blank missing): the table does not turn without a part.
3. **Robot and torch**: the torch is tilted 45° on the J4 axis; J4 turns it so it always points at the web root. Seams are linear
   moves at 10 mm/s with gas pre-flow, arc start check, crater fill, burnback and post-flow. Paths are planned offline
   (`tools/plan_paths.mjs`).
4. **Welding set**: FabKit 350 A MIG power source (robot interface ARC_ON / GAS_ON / ARC_OK), gas bottle with the FabKit FM30
   regulator; weld current, arc voltage and gas flow go to a 4AI module; the PLC releases GAS_OK at 8 l/min or more.
5. **Torch service** every 4 parts (nozzle reamer, anti-spatter spray, wire cutter on a guided Ø16 × 25), fume extraction with the fan
   switched by a contactor and protected by an MPCB in a floor-standing cabinet.
6. **Post-weld camera** (FabKit VC1 on a post at the unload side, outside the divider's sweep): after every turn it checks the part
   that came out, both tacks and both seams for presence and length (at least 95 mm). Only parts it passes go into the good box.
7. **Safety**: welding screens, maintenance door with an ISO 14119 interlock switch and the torch breakaway in a safety relay that
   removes the arc enable; light curtain at the load side; E-stop; dump valve.

Simulated cycle about 38 s per part.

## Runs

Normal (batch of 4) · gas bottle running empty: no arc, error 9101, amber · blank missing: clamp over-travel, the table does not turn ·
maintenance door opened during a seam: arc off, robot stop, part rejected after RESET · part placed crooked: the nozzle hits the web,
breakaway open, emergency stop · seam 2 taught 25 mm short: the robot reports the part done, the camera measures 75 mm and rejects it ·
light curtain broken while turning: table held, resumes after RESET.

## Files

- `js/sim.js` — simulator: turntable sequence of the PLC with the operator, the T3 welding program (SPEL+ semantics, linear moves),
  power source and gas model, generic valve and cylinder model, parts and welds. `js/data.js` — valves, actuators, I/O, steps, program, runs, part info, quiz.
- `js/kin.js`, `js/layout.js`, `js/routes.js` (generated) — T3 kinematics, cell layout incl. the clamp four-bar, planned paths.
- `js/clearance.js` — coarse clearance model of the robot and the tilted torch. `js/iso.js` — ISO 1219 diagram and P&ID.
- `tools/fetch_components.mjs` downloads the FabKit catalogue parts; `tools/build_station.mjs` builds `assets/station.glb` and
  `assets/ports.json` from them and from `FabKit_M1_machine.glb`; `tools/plan_paths.mjs` writes `js/routes.js`.
- `tests/run.mjs` — 77 checks (reach, joint limits, clearance ≥ 10 mm, arc and turntable interlocks, fail-safe sorting incl. the camera
  verdict, every fault run); `--perturb` bypasses the door interlock, the gas check and the camera verdict and must fail. `tests/smoke.mjs` — headless Chrome page test.

## FabKit catalogue parts used

| Part | Size | Standard | Source |
|---|---|---|---|
| MIG/MAG welding power source | 350A | IEC 60974-1 | [catalogue](https://fabkit.dev/component.html?id=mig_power_source_v2&v=350A) |
| Torch breakaway mount | ISO50 | ISO 9409-1 | [catalogue](https://fabkit.dev/component.html?id=torch_breakaway_v2&v=ISO50) |
| Gas regulator with flowmeter | FM30 | ISO 2503 | [catalogue](https://fabkit.dev/component.html?id=gas_regulator_v2&v=FM30) |
| ISO 15552 cylinder | 63_S200 | ISO 15552 | [catalogue](https://fabkit.dev/component.html?id=cylinder_iso15552&v=63_S200) |
| ISO 15552 cylinder | 32_S50 | ISO 15552 | [catalogue](https://fabkit.dev/component.html?id=cylinder_iso15552&v=32_S50) |
| Rod clevis ISO 8140 | M10x1.25 | ISO 8140 | [catalogue](https://fabkit.dev/component.html?id=rod_clevis_iso8140_v2&v=M10x1.25) |
| Floating joint | M16x1.5 | ISO 15552 KK | [catalogue](https://fabkit.dev/component.html?id=floating_joint_v2&v=M16x1.5) |
| Guided cylinder | 20_S25 | Catalogue pattern | [catalogue](https://fabkit.dev/component.html?id=guided_cylinder_v2&v=20_S25) |
| Guided cylinder | 16_S25 | Catalogue pattern | [catalogue](https://fabkit.dev/component.html?id=guided_cylinder_v2&v=16_S25) |
| ISO 15407 5/2 valve | 18-S | ISO 15407-1 | [catalogue](https://fabkit.dev/component.html?id=valve_52_iso15407_v2&v=18-S) |
| ISO 15407 5/2 valve | 18-D | ISO 15407-1 | [catalogue](https://fabkit.dev/component.html?id=valve_52_iso15407_v2&v=18-D) |
| ISO 15407 5/2 valve | 18-53C | ISO 15407-1 | [catalogue](https://fabkit.dev/component.html?id=valve_52_iso15407_v2&v=18-53C) |
| ISO 15407 valve manifold | 18_S8 | ISO 15407-1 | [catalogue](https://fabkit.dev/component.html?id=valve_manifold_iso15407_v2&v=18_S8) |
| ISO 15407 blanking plate | 18 | ISO 15407-1 | [catalogue](https://fabkit.dev/component.html?id=valve_blank_plate_v2&v=18) |
| Flow control valve, elbow | G1-8-6 | ISO 228-1 | [catalogue](https://fabkit.dev/component.html?id=flow_control_elbow_v2&v=G1-8-6) |
| Exhaust silencer | G1-8 | ISO 228-1 | [catalogue](https://fabkit.dev/component.html?id=silencer_v2&v=G1-8) |
| FRL unit | G1-4 | ISO 228-1 | [catalogue](https://fabkit.dev/component.html?id=frl_unit_v2&v=G1-4) |
| Quick-coupling plug ISO 6150 B | G1-4 | ISO 6150 B | [catalogue](https://fabkit.dev/component.html?id=quick_plug_iso6150_v2&v=G1-4) |
| Safety interlock switch | T2-M12 | ISO 14119 | [catalogue](https://fabkit.dev/component.html?id=interlock_switch_v2&v=T2-M12) |
| Smart camera | VC1 | IEC 61131-2 I/O | [catalogue](https://fabkit.dev/component.html?id=smart_camera&v=VC1) |
| Adjustable camera bracket | S | Catalogue (generic) | [catalogue](https://fabkit.dev/component.html?id=camera_bracket_v2&v=S) |
| Safety light curtain Type 4 | TX-450 | IEC 61496 | [catalogue](https://fabkit.dev/component.html?id=safety_light_curtain_v2&v=TX-450) |
| Safety light curtain Type 4 | RX-450 | IEC 61496 | [catalogue](https://fabkit.dev/component.html?id=safety_light_curtain_v2&v=RX-450) |
| Dress-pack clamp | 4 | Catalogue (generic) | [catalogue](https://fabkit.dev/component.html?id=dress_pack_clamp_v2&v=4) |
| Slot-8 aluminium profile | 40x40_L1000 | Slot 8 series (industry) | [catalogue](https://fabkit.dev/component.html?id=profile_slot8_v2&v=40x40_L1000) |
| Floor-standing control cabinet | 600x1000x350 | IEC 62208 | [catalogue](https://fabkit.dev/component.html?id=control_cabinet_v2&v=600x1000x350) |
| Main switch-disconnector 3P 25 A | 3P-25A | IEC 60947-3 | [catalogue](https://fabkit.dev/component.html?id=main_isolator_v2&v=3P-25A) |
| Miniature circuit breaker 3P | C16 | IEC 60898-1 | [catalogue](https://fabkit.dev/component.html?id=mcb_3p_v2&v=C16) |
| Motor protection circuit breaker | 1-1.6A | IEC 60947-2 | [catalogue](https://fabkit.dev/component.html?id=mpcb_v2&v=1-1.6A) |
| Motor contactor | 9A-24VDC | IEC 60947-4-1 | [catalogue](https://fabkit.dev/component.html?id=contactor_v2&v=9A-24VDC) |
| 24 V DC power supply, 3-phase | 10A | IEC 61204-7 | [catalogue](https://fabkit.dev/component.html?id=psu_24v_3ph_v2&v=10A) |
| Compact PLC | 16DI-16DO-8DI | IEC 61131-2 | [catalogue](https://fabkit.dev/component.html?id=plc_compact_v2&v=16DI-16DO-8DI) |
| PLC analog input module | 4AI | IEC 61131-2 | [catalogue](https://fabkit.dev/component.html?id=plc_ai_module_v2&v=4AI) |

From the FabKit M1 machine model: stack light, E-stop, START / RESET box, dump valve, good parts box and reject bin.
Procedural (drawn in code): turntable, rack and pinion, fixtures and bell cranks, torch, wire feeder, gas bottle, fume nozzle,
torch service station, welding screens and door, T brackets and weld beads.

## Credits and limits

FabKit M1 machine model and the catalogue parts above: © FabKit, https://fabkit.dev, CC BY 4.0, modified and assembled as described
(see THIRD_PARTY_NOTICES.md). Robot model: Epson T3-401S CAD, Seiko Epson retains all rights. Three.js (MIT). Code: MIT.
This is a teaching model, not a validated machine design: weld parameters, cycle time, clearances (coarse envelopes), the safety
concept and the SCARA welding layout (horizontal seams only) need checking on real equipment, with a welding engineer and in Epson RC+.
