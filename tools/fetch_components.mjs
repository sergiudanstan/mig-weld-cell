// Downloads the FabKit catalogue parts this cell uses (GLB + JSON spec) into assets/components/.
// FabKit parts are CC BY 4.0 (attribution: FabKit, https://fabkit.dev); the licence of every file is
// copied from the catalogue into assets/components/SOURCES.json.
// Usage: node tools/fetch_components.mjs
import { mkdirSync, writeFileSync, existsSync } from "node:fs";

const BASE = "https://fabkit.dev/";
export const PARTS = [
  ["mig_power_source_v2", "350A"],          // MIG/MAG power source -TB1
  ["torch_breakaway_v2", "ISO50"],          // torch crash mount on the T3 shaft, crash switch -BG11
  ["gas_regulator_v2", "FM30"],             // shielding gas regulator + flowmeter on the bottle
  ["cylinder_iso15552", "63_S200"],         // turntable drive (rack) -MM1
  ["cylinder_iso15552", "32_S50"],          // toggle clamps, 2 per fixture -MM3..-MM6
  ["rod_clevis_iso8140_v2", "M10x1.25"],    // clamp cylinder rod ends
  ["floating_joint_v2", "M16x1.5"],         // turntable cylinder -> rack
  ["guided_cylinder_v2", "20_S25"],         // turntable lock pin -MM2
  ["guided_cylinder_v2", "16_S25"],         // wire cutter -MM7
  ["valve_52_iso15407_v2", "18-S"],
  ["valve_52_iso15407_v2", "18-D"],
  ["valve_52_iso15407_v2", "18-53C"],
  ["valve_manifold_iso15407_v2", "18_S8"],
  ["valve_blank_plate_v2", "18"],
  ["flow_control_elbow_v2", "G1-8-6"],      // meter-out on the turntable cylinder
  ["silencer_v2", "G1-8"],
  ["frl_unit_v2", "G1-4"],
  ["quick_plug_iso6150_v2", "G1-4"],        // shop-air coupling on the FRL
  ["interlock_switch_v2", "T2-M12"],        // maintenance door -BG10
  ["smart_camera", "VC1"],                  // post-weld check at the unload side -BF1
  ["camera_bracket_v2", "S"],
  ["safety_light_curtain_v2", "TX-450"],
  ["safety_light_curtain_v2", "RX-450"],
  ["dress_pack_clamp_v2", "4"],             // hose package on the robot pedestal
  ["profile_slot8_v2", "40x40_L1000"],      // table frame, guard posts
  ["control_cabinet_v2", "600x1000x350"],   // floor-standing cabinet +UC1
  ["main_isolator_v2", "3P-25A"],
  ["mcb_3p_v2", "C16"],
  ["mpcb_v2", "1-1.6A"],                    // extraction fan motor
  ["contactor_v2", "9A-24VDC"],
  ["psu_24v_3ph_v2", "10A"],
  ["plc_compact_v2", "16DI-16DO-8DI"],
  ["plc_ai_module_v2", "4AI"],              // weld current, arc voltage, gas flow
];

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = new URL("../assets/components/", import.meta.url);
  mkdirSync(out, { recursive: true });
  const cat = await (await fetch(BASE + "data/components.json")).json();
  const sources = [];
  for (const [id, v] of PARTS) {
    const fam = cat.families.find((f) => f.id === id);
    const variant = fam?.variants.find((x) => x.id === v);
    if (!variant) throw new Error(`not in the FabKit catalogue: ${id} ${v}`);
    const name = `${id}_${v}`;
    for (const [kind, ext] of [["glb", "glb"], ["json", "json"]]) {
      const file = new URL(`${name}.${ext}`, out);
      if (existsSync(file)) continue;
      const r = await fetch(BASE + variant.files[kind].href);
      if (!r.ok) throw new Error(`${r.status} ${variant.files[kind].href}`);
      writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    }
    sources.push({ file: `${name}.glb`, title: fam.title, variant: v, standard: fam.standard_short, licence: fam.licence,
      url: `${BASE}component.html?id=${id}&v=${encodeURIComponent(v)}` });
    console.log("ok", name);
  }
  writeFileSync(new URL("SOURCES.json", out), JSON.stringify(sources, null, 2) + "\n");
}
