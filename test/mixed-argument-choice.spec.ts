import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([
  ["Pour 2 mL into the palm, wash the hands and wash the face or apply to the wound, use in the morning", true],
  ["Pour 2 mL into the palm wash the hands or wash the face and apply to the wound use in the morning", false]
] as const)("keeps the selected Sites and their alternative in %s", (source, firstPair) => {
  const parsed = parseSig(source, { locale: "en" });
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(s => s.administrations);
    const [pour, hands, face, wound, use] = rows;
    expect(rows.map(r => r.target?.text)).toEqual([undefined, "hands", "face", "wound", undefined]);
    expect(pour.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(pour.choice).toBeUndefined();
    expect(use.choice).toBeUndefined();
    expect(hands.choice).toBeDefined();
    expect(face.choice?.groupId).toBe(hands.choice?.groupId);
    expect(wound.choice?.groupId).toBe(hands.choice?.groupId);
    expect(wound.choice?.branchId).not.toBe(hands.choice?.branchId);
    expect(face.choice?.branchId).toBe((firstPair ? hands : wound).choice?.branchId);
  }
  expect(parsed.fhir[4].timing?.repeat?.when).toEqual(["MORN"]);
});
