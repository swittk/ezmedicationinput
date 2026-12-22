import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages
} from "../src";

it.each([
  ["Take 2 tablets daily at 09:00. Should cover with an occlusive dressing.", "should", "instruction", 2],
  ["Take 1 tablet daily at 09:00. Must cover with an occlusive dressing.", "must", "sequence", 1],
  ["กิน 1 เม็ดทุกวันเวลา 09:00. May cover with an occlusive dressing.", "may", "warning", 1],
] as const)("keeps the explicit procedural modality off the standing tablet: %s", (source, modality, force, amount) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 3 };
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
    const administrations = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(administrations).toHaveLength(1);
    const [standing] = administrations;
    expect(standing.amounts?.[0]?.quantity).toMatchObject({ value: amount, unit: "tab" });
    expect(standing.predicate).toBeUndefined();
    expect(standing.asNeeded).not.toBe(true);
    expect(standing.schedule?.recurrence?.clocks).toEqual(["09:00:00"]);
    const graph = standing.syntax?.instructionGraph;
    expect(graph?.actions.filter(action => action.predicate.lemma === "cover")).toEqual([
      expect.objectContaining({ modality, force, args: [expect.objectContaining({
        role: "material", relation: "with", conceptId: "occlusive_dressing"
      })] })
    ]);
    expect(nextDueDosesDetailed(input, query).map(event => [event.time, !!event.asNeeded])).toEqual([
      ["2027-01-04T09:00:00+00:00", false], ["2027-01-05T09:00:00+00:00", false], ["2027-01-06T09:00:00+00:00", false]
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 3 * amount, unit: "tab" });
    expect(formatSig(input, "long", { locale: "en" }).toLowerCase())
      .toContain(modality + " cover with an occlusive dressing");
    expect(formatSig(input, "long", { locale: "th" })).toContain("ปิดคลุมด้วยแผ่นปิดแบบทึบ");
  }
});
