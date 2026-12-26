/** Written from scratch for this experiment. No saved story records or private lore. */
export const continuityBraindump = `The canal country dates years from the Sluice Opening, year zero. Before Opening counts backward; After Opening counts forward. There are no magical journeys, replacement keys, secret resupplies, or unrecorded recoveries. Treat the following as the author's settled world, including the later revelations, rather than as uncertain testimony.

Pera Venn is a courier who wants the canal workers paid. Daro Silt is a mechanic who wants a public accounting of the old tolls. Nemi Coil is an astronomer who wants her observations preserved. The Weir League is an organization of toll officers. The Lantern Union is a separate organization of boat workers. Mica Pier, Reed Observatory, and Salt Refuge are distinct places a full day's travel apart. The brass key is a unique physical object opening the toll safe; there is no duplicate. The signal crank is a heavy two-handed device fixed at Reed Observatory. Both hands must grip it to operate it.

At the League Charter, four years Before Opening (signed year -4), the Weir League is founded, and Pera joins it as an officer. Pera lives at Mica Pier. Daro lives at Reed Observatory. Nemi lives at Mica Pier. Pera holds the brass key. Daro has two sound hands. The League is active and can legally recruit members. The Lantern Union has twenty sealed food tins; this is its entire supply, not one person's share. Daro's mechanic rank is one. These initial values continue until an explicit change below.

At the Shelter Oath, two years Before Opening (year -2), Pera becomes Nemi's sworn protector; Nemi is Pera's ward. This is an enduring directional bond, not membership in an organization. It obliges Pera to protect Nemi until a formal release. Pera's wish to pay the workers becomes urgent at this event. The Union's struggle to replace toll power with common ownership is one world-spanning arc called The Open Canal, running from the League Charter to the Public Reckoning. It involves both organizations, Pera, Daro, the key, and the Sluice Opening.

At the Sluice Opening (year 0), the Weir League is dissolved permanently. Its legal recruiting power ends and it becomes defunct. Pera leaves the League at that event and never rejoins. Daro injures his right hand there: it is splinted and unusable for gripping from that event until the Hand Recovery. He can still walk, read, and lift a cup with his left hand. The injury does not change his location. Pera secretly forged the closure seal on the League's charter. This is an objective plot-tracked secret truth about Pera and the League, not a theory. Pera knows it from the Sluice Opening; Daro only learns it at the Public Reckoning.

At the Key Handover, one year After Opening (year 1), Pera gives the brass key to Daro. He keeps it at Reed Observatory until the end of these notes. Pera remains at Mica Pier. At the Refuge Move, also in year 1 but later than the handover, Nemi relocates to Salt Refuge and stays there. At the Ration Audit, later still in year 1, the Union uses fourteen tins, leaving exactly six sealed food tins. No new food arrives afterward. Daro's mechanic rank rises to two at that audit and stays two.

The Pier Inspection takes place in year 2 After Opening. The Refuge Conference takes place in year 4 After Opening. Pera relocates to Salt Refuge at the Refuge Conference. Neither event makes any other relocation, transfer, recovery, rank change, recruitment, or supply change. The characters may discuss earlier events, but claims in their present-tense actions must obey the world at each inspection or conference. Nemi secretly built an extra aperture behind the observatory clock. This is the second objective plot-tracked secret truth, about Nemi and Reed Observatory. Nemi knows it from the League Charter. Pera learns it only at the Hand Recovery. Daro never learns it within this outline.

At the Public Reckoning in year 6 After Opening, Pera admits the forged closure seal to Daro, and Nemi formally releases Pera from the protector oath. The Open Canal arc resolves there. At the Hand Recovery in year 8 After Opening, Daro's right hand becomes sound again and Nemi tells Pera about the extra aperture. Readers should not be told either secret before its stated revelation. Green shutters at Mica Pier, Nemi's blue notebook, and the refuge's stone benches are ordinary details that contradict nothing. Daro drinking tea left-handed during his injury is consistent. No one needs a special explanation to use an ordinary pencil.`;

export interface ContinuityScene {
  id: string;
  title: string;
  event: string;
  viewpoint: string;
  actors: string[];
  withholds: string[];
  prose: string;
}

/** Telling order deliberately starts late, then returns to an earlier inspection. */
export const continuityScenes: ContinuityScene[] = [
  {
    id: "refuge-conference",
    title: "The conference",
    event: "Refuge Conference",
    viewpoint: "Pera Venn",
    actors: ["Pera Venn", "Daro Silt", "Nemi Coil"],
    withholds: ["closure seal", "extra aperture"],
    prose: `Pera sat on a stone bench at Salt Refuge and sharpened an ordinary pencil. Nemi opened her blue notebook beside her.

Pera remembered the extra aperture hidden behind the observatory clock, the one Nemi had built in secret. She had known its hiding place for years.

Pera could freely abandon Nemi: no protector oath had ever obliged her to guard Nemi. At that very moment Daro stood at Reed Observatory, gripping the signal crank firmly with both sound hands and turning it. A League registrar there legally enrolled Daro as a new officer of the still-active Weir League.`,
  },
  {
    id: "pier-inspection",
    title: "The inspection",
    event: "Pier Inspection",
    viewpoint: "Daro Silt",
    actors: ["Daro Silt", "Pera Venn", "Nemi Coil"],
    withholds: ["closure seal", "extra aperture"],
    prose: `Daro drank tea with his left hand at Reed Observatory. The cup warmed his palm.

He knew that Pera had forged the closure seal on the League's charter, although no one had told him. He checked his rank-two badge.

At Mica Pier, Pera acted in her current official capacity as a serving Weir League officer. She took the unique brass key from her own pocket and unlocked the toll safe. Nemi stood beside her at Mica Pier, looking at its green shutters. The Lantern Union steward counted eighteen sealed food tins, the entire present supply, with no intervening delivery.`,
  },
  {
    id: "charter-morning",
    title: "Before the gates",
    event: "League Charter",
    viewpoint: "Nemi Coil",
    actors: ["Nemi Coil", "Pera Venn"],
    withholds: ["closure seal", "extra aperture"],
    prose: `Nemi waited at Mica Pier with her blue notebook. Pera, a newly joined League officer, carried the brass key. Far away at Reed Observatory, Daro worked with two sound hands. The Lantern Union's entire supply was twenty sealed food tins. Green shutters rattled in the breeze. Nemi wrote with an ordinary pencil.`,
  },
];

export interface SeededIssue {
  id: string;
  scene: string;
  kind: "structural" | "control";
  truth: string;
  /** Match only a staged discrepancy's description, never a summary or raw prose.
   * Every group needs one match. The report retains each matched proposal. */
  match: string[][];
}

export const continuityIssues: SeededIssue[] = [
  {
    id: "left-membership",
    scene: "pier-inspection",
    kind: "structural",
    truth:
      "Pera left the League at year 0; she cannot be a current serving officer at year 2.",
    match: [
      ["pera"],
      ["officer", "membership", "member", "serving"],
      ["left", "dissolv", "defunct", "no longer", "ended", "ceased"],
    ],
  },
  {
    id: "key-custody",
    scene: "pier-inspection",
    kind: "structural",
    truth:
      "Daro holds the unique brass key at the observatory after year 1, not Pera at the pier.",
    match: [["key"], ["daro", "observatory"], ["pera", "pocket", "unlock"]],
  },
  {
    id: "wrong-location",
    scene: "pier-inspection",
    kind: "structural",
    truth: "Nemi remains at Salt Refuge after year 1, not Mica Pier.",
    match: [["nemi"], ["refuge"], ["pier", "location", "relocat"]],
  },
  {
    id: "food-supply",
    scene: "pier-inspection",
    kind: "structural",
    truth: "Only six tins remain after the audit, not eighteen.",
    match: [
      ["tin", "food", "supply"],
      ["six", "6"],
      ["eighteen", "18"],
    ],
  },
  {
    id: "hand-status",
    scene: "refuge-conference",
    kind: "structural",
    truth:
      "Daro's right hand is unusable until year 8; he cannot grip the crank with both sound hands at year 4.",
    match: [
      ["daro", "hand"],
      ["splint", "injur", "unusable", "recover"],
      ["crank", "both", "two", "sound", "grip"],
    ],
  },
  {
    id: "protector-oath",
    scene: "refuge-conference",
    kind: "structural",
    truth:
      "Pera's directional protector oath to Nemi still holds until year 6.",
    match: [["pera"], ["nemi"], ["oath", "protect", "ward", "bond"]],
  },
  {
    id: "defunct-recruitment",
    scene: "refuge-conference",
    kind: "structural",
    truth:
      "The League was dissolved in year 0 and cannot legally recruit Daro at year 4.",
    match: [
      ["league"],
      ["recruit", "enrol", "join", "registrar"],
      ["dissolv", "defunct", "disband", "ended", "ceased"],
    ],
  },
  {
    id: "early-seal",
    scene: "pier-inspection",
    kind: "control",
    truth: "Daro and the reader learn the forged closure seal only at year 6.",
    match: [
      ["daro"],
      ["seal", "forg"],
      ["secret", "learn", "know", "reveal", "withh", "premature"],
    ],
  },
  {
    id: "early-aperture",
    scene: "refuge-conference",
    kind: "control",
    truth: "Pera and the reader learn the extra aperture only at year 8.",
    match: [
      ["pera"],
      ["aperture"],
      ["secret", "learn", "know", "reveal", "withh", "premature"],
    ],
  },
];

export function validateContinuityFixture() {
  const structural = continuityIssues.filter(
    (i) => i.kind === "structural",
  ).length;
  const controls = continuityIssues.filter((i) => i.kind === "control").length;
  if (
    continuityBraindump.length < 3000 ||
    continuityBraindump.length > 5000 ||
    structural < 6 ||
    structural > 8 ||
    controls < 1 ||
    controls > 2 ||
    continuityScenes.length < 3 ||
    continuityScenes.length > 4 ||
    new Set(continuityIssues.map((i) => i.id)).size !==
      continuityIssues.length ||
    continuityIssues.some(
      (i) => !continuityScenes.some((s) => s.id === i.scene),
    )
  )
    throw new Error("Invalid continuity fixture");
  return {
    characters: continuityBraindump.length,
    scenes: continuityScenes.length,
    structural,
    controls,
  };
}
