# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0] - 2026-12-24

### Added
- Post-weld camera check: a FabKit smart camera VC1 on a post at the unload side checks every weld of the part that came out (presence, seam length at least 95 mm) after each turn; only parts it passes go into the good box. New PLC step TC and I/O CAM_TRIG / CAM_OK / CAM_NG.
- Run "Seam taught too short": the robot reports the part done, the camera measures 75 mm and the part goes into the reject bin.
- Camera verdicts in the Weld tab, short seams marked in the weld table, a Camera preset, the camera cable in the electrical view; 77 checks, the perturbed run also ignores the camera verdict.

- Reviewed Playwright Core 1.66.0 update and expanded the README with scope, process overview and simulation boundaries.

## [0.1.0] - 2026-12-06

First release: a MIG welding cell with an Epson T3-401S, a MIG torch on a breakaway mount, a 180° pneumatic turntable with a divider, two fixtures with toggle clamps on rod clevises, a 350 A power source with gas monitoring, a torch service station, fume extraction, an interlocked door and a light curtain on a 1.6 × 0.8 m table. Published at https://sergiudanstan.github.io/mig-weld-cell/.

### Added
- Simulator of the turntable sequence with the operator, the welding program with linear moves, the power source and shielding gas, 7 valves and their actuators, and the parts with their welds; six runs (normal, gas running out, blank missing, door opened, torch crash, light curtain).
- 3D replay with air and electrical views, weld beads, sparks and arc light, ISO 1219 diagram and P&ID generated from the valve list, PLC / analog / robot I/O, SPEL+ listing, weld chart, quiz and run log.
- Tools that fetch the FabKit parts, build the station model and plan the robot paths; 68 checks, a perturbed run that must fail and a headless page test; CI, CodeQL, OpenSSF Scorecard, a tag-triggered release with build provenance and Dependabot.

[Unreleased]: https://github.com/sergiudanstan/mig-weld-cell/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/sergiudanstan/mig-weld-cell/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/sergiudanstan/mig-weld-cell/releases/tag/v0.1.0
